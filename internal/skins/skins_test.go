package skins

import (
	"io/fs"
	"testing"
	"testing/fstest"

	builtin "github.com/Twinkle661/Chessign/skins"
)

func TestBuiltinSkinsAreValid(t *testing.T) {
	src, _ := fs.Sub(builtin.Builtin, "builtin")
	dirs, _ := fs.ReadDir(src, ".")
	for _, d := range dirs {
		if _, err := load(src, d.Name()); err != nil {
			t.Errorf("%s: %v", d.Name(), err)
		}
	}
}

func TestExternalSkins(t *testing.T) {
	src, _ := fs.Sub(builtin.Builtin, "builtin")
	palette, err := fs.ReadFile(src, "swiss/palettes/paper.json")
	if err != nil {
		t.Fatal(err)
	}
	ext := fstest.MapFS{
		"mine/skin.json":           {Data: []byte(`{"label":"Mine","default":{"light":"a","dark":"a"}}`)},
		"mine/skin.css":            {Data: []byte("")},
		"mine/palettes/a.json":     {Data: palette},
		"broken/skin.json":         {Data: []byte("{")},
		"nocolour/skin.json":       {Data: []byte(`{"default":{"light":"a","dark":"a"}}`)},
		"nocolour/skin.css":        {Data: []byte("")},
		"nocolour/palettes/a.json": {Data: []byte(`{"scheme":"light","colors":{"bg":"red"}}`)},
	}
	s, err := Load(src, ext)
	if err != nil {
		t.Fatal(err)
	}
	if s.by["mine"] == nil || s.by["broken"] != nil || s.by["nocolour"] != nil {
		t.Fatalf("loaded %v", s.by)
	}
}
