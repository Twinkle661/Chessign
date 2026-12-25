// Package skins loads skins (materials, type, pieces) and their palettes (colours only).
package skins

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"path"
	"regexp"
	"sort"
	"strings"
)

// commonColors must be present in every palette. A skin can require more in skin.json.
var commonColors = []string{
	"bg", "text", "sub", "accent", "onAccent",
	"boardLight", "boardDark", "hlLight", "hlDark", "coordLight", "coordDark",
	"pieceWhite", "pieceBlack",
	"best", "good", "inaccuracy", "mistake", "blunder",
}

var (
	validName  = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)
	validColor = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9]*$`)
	hexColor   = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
)

type Palette struct {
	Name   string            `json:"name"`
	Label  string            `json:"label"`
	Scheme string            `json:"scheme"` // "light" or "dark"
	Colors map[string]string `json:"colors"`
}

type Skin struct {
	Name     string    `json:"name"`
	Label    string    `json:"label"`
	Order    int       `json:"order"`
	Required []string  `json:"required,omitempty"`
	Default  Defaults  `json:"default"`
	Custom   *Custom   `json:"custom,omitempty"`
	Pieces   string    `json:"pieces"` // "" for the default set, "shapes" for pieces.json, "images" for pieces/*.svg
	Palettes []Palette `json:"palettes"`

	files fs.FS
}

// Defaults are the palettes used when the browser follows the system's light or dark setting.
type Defaults struct {
	Light string `json:"light"`
	Dark  string `json:"dark"`
}

// Custom says how the browser works out a palette from one colour of the player's choice.
type Custom struct {
	Light Recipe `json:"light"`
	Dark  Recipe `json:"dark"`
}

// Recipe starts from a palette and replaces some of its colours. The rules are read in order by web/static/js/color.js.
type Recipe struct {
	From   string          `json:"from"` // palette
	Seed   string          `json:"seed"` // the colour in it that the player's own replaces
	Colors json.RawMessage `json:"colors"`
}

type Set struct {
	List []*Skin
	by   map[string]*Skin
}

// Load reads every folder of each source in turn. A bad skin, or one whose name is taken, is logged and skipped.
func Load(sources ...fs.FS) (*Set, error) {
	s := &Set{by: map[string]*Skin{}}
	for _, src := range sources {
		dirs, err := fs.ReadDir(src, ".")
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		for _, d := range dirs {
			if strings.HasPrefix(d.Name(), ".") {
				continue
			}
			// Stat follows links, so a linked skin folder works too.
			if info, err := fs.Stat(src, d.Name()); err != nil || !info.IsDir() {
				continue
			}
			sk, err := load(src, d.Name())
			if err != nil {
				slog.Warn("skin skipped", "skin", d.Name(), "reason", err)
				continue
			}
			if s.by[sk.Name] != nil {
				slog.Warn("skin skipped", "skin", d.Name(), "reason", "the name is already in use")
				continue
			}
			s.by[sk.Name] = sk
		}
	}
	if len(s.by) == 0 {
		return nil, errors.New("no usable skin found")
	}
	for _, sk := range s.by {
		s.List = append(s.List, sk)
	}
	sort.Slice(s.List, func(i, j int) bool {
		a, b := s.List[i], s.List[j]
		if a.Order != b.Order {
			return a.Order < b.Order
		}
		return a.Name < b.Name
	})
	return s, nil
}

func load(src fs.FS, name string) (*Skin, error) {
	if !validName.MatchString(name) {
		return nil, errors.New("folder names may use only a-z, 0-9 and -")
	}
	dir, err := fs.Sub(src, name)
	if err != nil {
		return nil, err
	}
	sk := &Skin{Order: 1000}
	if err := readJSON(dir, "skin.json", sk); err != nil {
		return nil, err
	}
	sk.Name, sk.files = name, dir
	if sk.Label == "" {
		sk.Label = name
	}
	if _, err := fs.Stat(dir, "skin.css"); err != nil {
		return nil, err
	}
	if sk.Pieces, err = ownPieces(dir); err != nil {
		return nil, err
	}

	files, err := fs.Glob(dir, "palettes/*.json")
	if err != nil {
		return nil, err
	}
	schemes := map[string]string{}
	for _, f := range files {
		p := Palette{}
		if err := readJSON(dir, f, &p); err != nil {
			return nil, err
		}
		p.Name = strings.TrimSuffix(path.Base(f), ".json")
		if p.Label == "" {
			p.Label = p.Name
		}
		if p.Scheme != "light" && p.Scheme != "dark" {
			return nil, fmt.Errorf(`%s: scheme must be "light" or "dark"`, f)
		}
		for _, c := range append(append([]string{}, commonColors...), sk.Required...) {
			if p.Colors[c] == "" {
				return nil, fmt.Errorf("%s: colour %q is missing", f, c)
			}
		}
		for c := range p.Colors {
			if !validColor.MatchString(c) {
				return nil, fmt.Errorf("%s: bad colour name %q", f, c)
			}
		}
		schemes[p.Name] = p.Scheme
		sk.Palettes = append(sk.Palettes, p)
	}
	if len(sk.Palettes) == 0 {
		return nil, errors.New("no palettes")
	}
	for _, d := range []string{sk.Default.Light, sk.Default.Dark} {
		if _, ok := schemes[d]; !ok {
			return nil, fmt.Errorf("default palette %q does not exist", d)
		}
	}
	if sk.Custom != nil {
		for scheme, r := range map[string]Recipe{"light": sk.Custom.Light, "dark": sk.Custom.Dark} {
			if err := checkRecipe(sk, scheme, r); err != nil {
				return nil, fmt.Errorf("custom.%s: %w", scheme, err)
			}
		}
	}
	return sk, nil
}

func checkRecipe(sk *Skin, scheme string, r Recipe) error {
	for _, p := range sk.Palettes {
		if p.Name != r.From {
			continue
		}
		if p.Scheme != scheme {
			return fmt.Errorf("palette %q is not %s", r.From, scheme)
		}
		if !hexColor.MatchString(p.Colors[r.Seed]) {
			return fmt.Errorf("seed %q must be a colour like #RRGGBB in palette %q", r.Seed, r.From)
		}
		var rules map[string]map[string]any
		if err := json.Unmarshal(r.Colors, &rules); err != nil {
			return fmt.Errorf("colors: %w", err)
		}
		for c := range rules {
			if !validColor.MatchString(c) {
				return fmt.Errorf("bad colour name %q", c)
			}
		}
		return nil
	}
	return fmt.Errorf("palette %q does not exist", r.From)
}

// ownPieces finds a skin's own set. Shapes take their colours from the palette; images keep their own.
func ownPieces(dir fs.FS) (string, error) {
	if _, err := fs.Stat(dir, "pieces.json"); err == nil {
		var set map[string]struct{ VB, D string }
		if err := readJSON(dir, "pieces.json", &set); err != nil {
			return "", err
		}
		for _, t := range "kqrbnp" {
			if p := set[string(t)]; p.VB == "" || p.D == "" {
				return "", fmt.Errorf("pieces.json: piece %q needs vb and d", string(t))
			}
		}
		return "shapes", nil
	}
	if _, err := fs.Stat(dir, "pieces"); err != nil {
		return "", nil
	}
	for _, c := range "wb" {
		for _, t := range "KQRBNP" {
			f := fmt.Sprintf("pieces/%c%c.svg", c, t)
			if _, err := fs.Stat(dir, f); err != nil {
				return "", fmt.Errorf("%s is missing", f)
			}
		}
	}
	return "images", nil
}

func readJSON(dir fs.FS, name string, v any) error {
	data, err := fs.ReadFile(dir, name)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, v); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}

// ServeHTTP serves /{skin}/{file}.
func (s *Set) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	name, file, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/"), "/")
	sk := s.by[name]
	if sk == nil || !fs.ValidPath(file) {
		http.NotFound(w, r)
		return
	}
	if info, err := fs.Stat(sk.files, file); err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	http.ServeFileFS(w, r, sk.files, file)
}
