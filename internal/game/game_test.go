package game

import (
	"strings"
	"testing"
)

func TestReplay(t *testing.T) {
	p, err := Replay("", []string{"e2e4", "e5", "Nf3", "b8c6", "f1b5", "a6", "e1g1"})
	if err == nil {
		if got := p.Movetext(); got != "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. O-O" {
			t.Fatalf("movetext = %q", got)
		}
		if p.Turn() != "black" || p.UCI()[6] != "e1g1" {
			t.Fatalf("turn %s, uci %v", p.Turn(), p.UCI())
		}
	} else {
		t.Fatal(err)
	}
}

func TestReplayRejectsIllegal(t *testing.T) {
	for _, moves := range [][]string{{"e2e5"}, {"e2e4", "e2e4"}, {"quit"}, {"e2e4\nquit"}, {""}} {
		if _, err := Replay("", moves); err == nil {
			t.Errorf("%q was accepted", moves)
		}
	}
}

func TestFEN(t *testing.T) {
	for _, fen := range []string{"nonsense", "8/8/8/8/8/8/8/8 w - - 0 1", "P3k3/8/8/8/8/8/8/4K3 w - - 0 1"} {
		if _, err := Replay(fen, nil); err == nil {
			t.Errorf("%q was accepted", fen)
		}
	}
	p, err := Replay("4k3/P7/8/8/8/8/8/4K3 w - - 0 30", []string{"a7a8n"})
	if err != nil {
		t.Fatal(err)
	}
	if p.Movetext() != "30. a8=N" || strings.Contains(p.EngineCommand(), "\n") {
		t.Fatalf("%q / %q", p.Movetext(), p.EngineCommand())
	}
	if got := p.Line([]string{"e8e7", "a8b6", "zzzz"}); got != "30... Ke7 31. Nb6" {
		t.Fatalf("line = %q", got)
	}
}
