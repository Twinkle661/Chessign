package mcpserver

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/Twinkle661/Chessign/internal/engine"
	"github.com/Twinkle661/Chessign/internal/store"
)

func TestGetGame(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	if out, err := getGame(st, getGameIn{}); err != nil || !out.Empty {
		t.Fatalf("%+v %v", out, err)
	}
	g := &store.Game{ID: "g", Moves: []string{"e2e4", "c7c5"}, Side: "b", Opponent: store.Opponent{Type: "stockfish", Level: 3}, Result: "*"}
	st.Put("2", 0, store.Content{Game: g})
	out, err := getGame(st, getGameIn{Record: "2"})
	if err != nil || out.Moves != "1. e4 c5" || out.PlayerSide != "black" || out.Turn != "white" {
		t.Fatalf("%+v %v", out, err)
	}
}

func TestAnalyse(t *testing.T) {
	eng := engine.New("/does/not/exist", time.Second)
	if _, err := analyse(context.Background(), eng, analyseIn{}); err == nil {
		t.Fatal("a missing engine must be reported")
	}
	mate := []string{"f3", "e5", "g4", "Qh4#"}
	if _, err := analyse(context.Background(), eng, analyseIn{Moves: mate}); err == nil || err.Error() != "the game is over in this position" {
		t.Fatalf("err = %v", err)
	}

	path := os.Getenv("STOCKFISH_PATH")
	if path == "" {
		t.Skip("STOCKFISH_PATH is not set")
	}
	out, err := analyse(context.Background(), engine.New(path, 20*time.Second), analyseIn{Moves: mate[:3], Depth: 8})
	if err != nil || out.Best != "2... Qh4#" || out.Lines[0].Eval != "#-1" {
		t.Fatalf("%+v %v", out, err)
	}
}
