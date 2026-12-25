package api

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/Twinkle661/Chessign/internal/skins"
	"github.com/Twinkle661/Chessign/internal/store"
	builtin "github.com/Twinkle661/Chessign/skins"
	"github.com/Twinkle661/Chessign/web"
)

func newHandler(t *testing.T) http.Handler {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	static, _ := fs.Sub(web.Static, "static")
	shipped, _ := fs.Sub(builtin.Builtin, "builtin")
	sk, err := skins.Load(shipped)
	if err != nil {
		t.Fatal(err)
	}
	h, err := New(st, sk, static, shipped, http.NotFoundHandler())
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func do(h http.Handler, method, path, ctype, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", ctype)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestPutRecord(t *testing.T) {
	h := newHandler(t)
	game := func(moves string) string {
		return `{"baseRev":0,"device":"x","game":{"id":"g","moves":[` + moves + `],"side":"w","opponent":{"type":"none","level":0},"result":"*"}}`
	}
	const js = "application/json"
	for _, c := range []struct {
		name, path, ctype, body string
		want                    int
	}{
		{"form post", "current", "text/plain", game(`"e2e4"`), 415},
		{"illegal move", "current", js, game(`"e2e5"`), 400},
		{"no baseRev", "current", js, `{"game":null}`, 400},
		{"unknown record", "9", js, game(`"e2e4"`), 404},
		{"too large", "current", js, `{"device":"` + strings.Repeat("x", maxBody) + `"}`, 400},
		{"slot with autosave", "1", js, `{"baseRev":0,"autosave":true}`, 400},
		{"valid", "current", js, game(`"e2e4"`), 200},
		{"stale", "current", js, game(`"d2d4"`), 409},
	} {
		if w := do(h, "PUT", "/api/records/"+c.path, c.ctype, c.body); w.Code != c.want {
			t.Errorf("%s: %d %s, want %d", c.name, w.Code, w.Body, c.want)
		}
	}
	var recs map[string]store.Record
	json.Unmarshal(do(h, "GET", "/api/records", "", "").Body.Bytes(), &recs)
	if len(recs) != 4 || recs["current"].Game.Moves[0] != "e2e4" {
		t.Fatalf("records = %+v", recs)
	}
}

func TestEveryOfflineFileIsServed(t *testing.T) {
	h := newHandler(t)
	sw := do(h, "GET", "/sw.js", "", "").Body.String()
	if strings.Contains(sw, "__VERSION__") || strings.Contains(sw, "__FILES__") {
		t.Fatal("service worker template was not filled in")
	}
	_, rest, _ := strings.Cut(sw, "const FILES = ")
	list, _, _ := strings.Cut(rest, ";")
	var urls []string
	if err := json.Unmarshal([]byte(list), &urls); err != nil || len(urls) < 15 {
		t.Fatalf("%v: %s", err, list)
	}
	for _, u := range urls {
		if w := do(h, "GET", "/"+strings.TrimPrefix(u, "./"), "", ""); w.Code != 200 {
			t.Errorf("%s: %d", u, w.Code)
		}
	}
}

func TestPutProfile(t *testing.T) {
	h := newHandler(t)
	for body, want := range map[string]int{
		`{"name":"Ann","avatar":"data:image/png;base64,AAAA","updatedAt":"2026-01-01T00:00:00Z"}`: 200,
		`{"name":"Ann","avatar":"https://example.com/a.png"}`:                                     400,
		`{"name":"Ann","avatar":"data:image/svg+xml;base64,AAAA"}`:                                400,
		`{"name":"` + strings.Repeat("n", maxName+1) + `"}`:                                       400,
		`{"name":"Ann","colors":{"swiss.light":"#1B6EF3"},"updatedAt":"2026-01-01T00:00:00Z"}`:    200,
		`{"name":"Ann","colors":{"swiss.light":"red;}"}}`:                                         400,
		`{"name":"Ann","colors":{"swiss":"#1B6EF3"}}`:                                             400,
	} {
		if w := do(h, "PUT", "/api/profile", "application/json", body); w.Code != want {
			t.Errorf("%.60s: %d %s, want %d", body, w.Code, w.Body, want)
		}
	}
	if got := do(h, "GET", "/api/profile", "", "").Body.String(); !strings.Contains(got, `"name":"Ann"`) {
		t.Fatal(got)
	}
}

func TestExport(t *testing.T) {
	static, _ := fs.Sub(web.Static, "static")
	shipped, _ := fs.Sub(builtin.Builtin, "builtin")
	sk, err := skins.Load(shipped)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := Export(dir, "https://example.com/chess", sk, static, shipped); err != nil {
		t.Fatal(err)
	}
	files := os.DirFS(dir)
	read := func(name string) string {
		data, err := fs.ReadFile(files, name)
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	if page := read("index.html"); !strings.Contains(page, "data-demo") || !strings.Contains(page, "Content-Security-Policy") || !strings.Contains(page, "https://example.com/chess/preview.png") {
		t.Fatal(page)
	}
	var urls []string
	_, rest, _ := strings.Cut(read("sw.js"), "const FILES = ")
	if err := json.NewDecoder(strings.NewReader(rest)).Decode(&urls); err != nil || len(urls) < 20 {
		t.Fatal(err, urls)
	}
	for _, u := range append(urls, "api/skins") {
		if u == "./" {
			u = "index.html"
		}
		if _, err := fs.Stat(files, u); err != nil {
			t.Error(err)
		}
	}
	// A path from the root of the site would miss the folder the demo lives in.
	rooted := regexp.MustCompile("[\"'`(]/(api|css|engine|fonts|icons|js|skins|vendor|sw\\.js|manifest)")
	fs.WalkDir(files, ".", func(p string, d fs.DirEntry, err error) error {
		if d.IsDir() || !regexp.MustCompile(`\.(js|css|html|webmanifest)$`).MatchString(p) || strings.HasPrefix(p, "engine/") {
			return nil
		}
		if m := rooted.FindString(read(p)); m != "" {
			t.Errorf("%s has a path from the root: %s", p, m)
		}
		return nil
	})
}
