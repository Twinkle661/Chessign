// Package api is the HTTP side: the browser app, record sync and skins.
package api

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"mime"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/Twinkle661/Chessign/internal/game"
	"github.com/Twinkle661/Chessign/internal/skins"
	"github.com/Twinkle661/Chessign/internal/store"
)

const (
	maxBody   = 1 << 20
	maxAvatar = 200 << 10
	maxName   = 40
	maxColors = 200
)

var (
	colorKey = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}\.(light|dark)$`)
	hexColor = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
)

var avatarURL = regexp.MustCompile(`^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$`)

// Scripts come only from this server. 'wasm-unsafe-eval' lets Stockfish's WebAssembly run.
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"

type server struct {
	store *store.Store
	skins *skins.Set
}

// New builds the handler. builtin is the skin source shipped with the program, which works offline from the start.
func New(st *store.Store, sk *skins.Set, web, builtin fs.FS, mcp http.Handler) (http.Handler, error) {
	s := &server{st, sk}
	sw, err := serviceWorker(web, builtin)
	if err != nil {
		return nil, err
	}
	etags, err := hashes(web)
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/records", s.records)
	mux.HandleFunc("PUT /api/records/{name}", s.putRecord)
	mux.HandleFunc("GET /api/profile", func(w http.ResponseWriter, r *http.Request) { reply(w, http.StatusOK, s.store.Profile()) })
	mux.HandleFunc("PUT /api/profile", s.putProfile)
	mux.HandleFunc("GET /api/skins", func(w http.ResponseWriter, r *http.Request) { reply(w, http.StatusOK, s.skins.List) })
	mux.Handle("GET /skins/", http.StripPrefix("/skins", sk))
	mux.Handle("/mcp", mcp)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok\n")) })
	// The app opens this path to renew an expired login at the proxy in front; the proxy sends the browser back here.
	mux.HandleFunc("GET /reauth", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/", http.StatusFound)
	})
	mux.HandleFunc("GET /sw.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Write(sw)
	})
	files := http.FileServerFS(web)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "" {
			name = "index.html"
		}
		if tag := etags[name]; tag != "" {
			w.Header().Set("ETag", `"`+tag+`"`)
		}
		files.ServeHTTP(w, r)
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", csp)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Cache-Control", "no-cache") // always revalidate; offline copies are the service worker's job
		mux.ServeHTTP(w, r)
	}), nil
}

func (s *server) records(w http.ResponseWriter, r *http.Request) {
	reply(w, http.StatusOK, s.store.All())
}

// decode reads a JSON body into v, or answers with an error and returns false.
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	// Requiring JSON forces a CORS preflight, which is never granted, so other websites cannot write here.
	if ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); ct != "application/json" {
		fail(w, http.StatusUnsupportedMediaType, "send application/json")
		return false
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody)).Decode(v); err != nil {
		fail(w, http.StatusBadRequest, "bad JSON: "+err.Error())
		return false
	}
	return true
}

func (s *server) putProfile(w http.ResponseWriter, r *http.Request) {
	var p store.Profile
	if !decode(w, r, &p) {
		return
	}
	if utf8.RuneCountInString(p.Name) > maxName {
		fail(w, http.StatusBadRequest, "the name is too long")
		return
	}
	if p.Avatar != "" && (len(p.Avatar) > maxAvatar || !avatarURL.MatchString(p.Avatar)) {
		fail(w, http.StatusBadRequest, "the picture must be a small PNG, JPEG or WebP")
		return
	}
	if len(p.Colors) > maxColors {
		fail(w, http.StatusBadRequest, "too many colours")
		return
	}
	for k, v := range p.Colors {
		if !colorKey.MatchString(k) || !hexColor.MatchString(v) {
			fail(w, http.StatusBadRequest, "colours must look like \"swiss.light\": \"#E3141E\"")
			return
		}
	}
	p, err := s.store.PutProfile(p)
	if err != nil {
		slog.Error("cannot save", "record", "profile", "err", err)
		fail(w, http.StatusInternalServerError, "cannot save")
		return
	}
	reply(w, http.StatusOK, p)
}

func (s *server) putRecord(w http.ResponseWriter, r *http.Request) {
	var body struct {
		BaseRev *int `json:"baseRev"`
		store.Content
	}
	if !decode(w, r, &body) {
		return
	}
	name := r.PathValue("name")
	if body.BaseRev == nil {
		fail(w, http.StatusBadRequest, "baseRev is required")
		return
	}
	if err := validate(name, body.Content); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	rec, ok, err := s.store.Put(name, *body.BaseRev, body.Content)
	switch {
	case errors.Is(err, store.ErrUnknownRecord):
		fail(w, http.StatusNotFound, err.Error())
	case err != nil:
		slog.Error("cannot save", "record", name, "err", err)
		fail(w, http.StatusInternalServerError, "cannot save")
	case !ok:
		reply(w, http.StatusConflict, rec)
	default:
		reply(w, http.StatusOK, map[string]any{"rev": rec.Rev, "syncedAt": rec.SyncedAt})
	}
}

func validate(name string, c store.Content) error {
	switch c.BoundSlot {
	case "", "1", "2", "3":
	default:
		return errors.New("boundSlot must be 1, 2, 3 or empty")
	}
	if name != "current" && (c.Autosave || c.BoundSlot != "") {
		return errors.New("autosave and boundSlot belong to the current game only")
	}
	g := c.Game
	if g == nil {
		return nil
	}
	if g.ID == "" || (g.Side != "w" && g.Side != "b") {
		return errors.New("game needs an id and a side")
	}
	if (g.Opponent.Type != "stockfish" && g.Opponent.Type != "none") || g.Opponent.Level < 0 || g.Opponent.Level > 20 {
		return errors.New("bad opponent")
	}
	switch g.Result {
	case "*", "1-0", "0-1", "1/2-1/2":
	default:
		return errors.New("bad result")
	}
	_, err := game.Replay("", g.Moves)
	return err
}

func reply(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, msg string) {
	reply(w, code, map[string]string{"error": msg})
}

func hashes(files fs.FS) (map[string]string, error) {
	out := map[string]string{}
	err := fs.WalkDir(files, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := fs.ReadFile(files, p)
		sum := sha256.Sum256(data)
		out[p] = hex.EncodeToString(sum[:8])
		return err
	})
	return out, err
}

// serviceWorker fills in the list of files to keep offline and a version that changes whenever any of them does.
func serviceWorker(web, builtin fs.FS) ([]byte, error) {
	src, err := fs.ReadFile(web, "sw.js")
	if err != nil {
		return nil, err
	}
	var urls []string
	version := sha256.New()
	for prefix, files := range map[string]fs.FS{"/": web, "/skins/": builtin} {
		sums, err := hashes(files)
		if err != nil {
			return nil, err
		}
		for p, sum := range sums {
			switch {
			case p == "sw.js", strings.HasSuffix(p, "LICENSE"), strings.HasSuffix(p, ".txt"), prefix == "/skins/" && strings.HasSuffix(p, ".json") && !strings.HasSuffix(p, "/pieces.json"):
				continue
			case p == "index.html":
				p = ""
			}
			urls = append(urls, prefix+p+"#"+sum)
		}
	}
	sort.Strings(urls)
	version.Write(src)
	for i, u := range urls {
		version.Write([]byte(u))
		urls[i], _, _ = strings.Cut(u, "#")
	}
	list, err := json.Marshal(urls)
	if err != nil {
		return nil, err
	}
	out := strings.Replace(string(src), "__VERSION__", hex.EncodeToString(version.Sum(nil)[:6]), 1)
	return []byte(strings.Replace(out, "__FILES__", string(list), 1)), nil
}
