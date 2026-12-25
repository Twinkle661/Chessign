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
		"mine/pieces.json":         {Data: []byte(`{"k":{"vb":"0 0 1 1","d":"M0 0"},"q":{"vb":"0 0 1 1","d":"M0 0"},"r":{"vb":"0 0 1 1","d":"M0 0"},"b":{"vb":"0 0 1 1","d":"M0 0"},"n":{"vb":"0 0 1 1","d":"M0 0"},"p":{"vb":"0 0 1 1","d":"M0 0"}}`)},
		"badset/skin.json":         {Data: []byte(`{"default":{"light":"a","dark":"a"}}`)},
		"badset/skin.css":          {Data: []byte("")},
		"badset/palettes/a.json":   {Data: palette},
		"badset/pieces.json":       {Data: []byte(`{"k":{"vb":"0 0 1 1","d":"M0 0"}}`)},
		"broken/skin.json":         {Data: []byte("{")},
		"badseed/skin.json":        {Data: []byte(`{"default":{"light":"a","dark":"a"},"custom":{"light":{"from":"a","seed":"nope","colors":{}},"dark":{"from":"a","seed":"accent","colors":{}}}}`)},
		"badseed/skin.css":         {Data: []byte("")},
		"badseed/palettes/a.json":  {Data: palette},
		"nocolour/skin.json":       {Data: []byte(`{"default":{"light":"a","dark":"a"}}`)},
		"nocolour/skin.css":        {Data: []byte("")},
		"nocolour/palettes/a.json": {Data: []byte(`{"scheme":"light","colors":{"bg":"red"}}`)},
	}
	s, err := Load(src, ext)
	if err != nil {
		t.Fatal(err)
	}
	if s.by["mine"] == nil || s.by["mine"].Pieces != "shapes" || s.by["badset"] != nil || s.by["broken"] != nil || s.by["badseed"] != nil || s.by["nocolour"] != nil {
		t.Fatalf("loaded %v", s.by)
	}
}
