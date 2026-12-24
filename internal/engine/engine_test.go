package engine

import (
	"strings"
	"testing"
)

func TestRead(t *testing.T) {
	out := `info depth 5 multipv 1 score cp 30 nodes 1 pv e7e5 g1f3
info depth 5 multipv 2 score mate -2 nodes 1 pv c7c5
info depth 6 multipv 1 score cp 99 lowerbound nodes 1 pv a7a6
bestmove e7e5`
	r, err := read(strings.NewReader(out), false, 3)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Lines) != 2 || *r.Lines[0].CP != -30 || *r.Lines[1].Mate != 2 || r.Depth != 5 {
		t.Fatalf("%+v", r)
	}
	if _, err := read(strings.NewReader("info depth 1"), true, 1); err == nil {
		t.Fatal("a crash must be an error")
	}
}
