// Package mcpserver is the MCP prototype: two read-only tools.
package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/Twinkle661/Chessign/internal/engine"
	"github.com/Twinkle661/Chessign/internal/game"
	"github.com/Twinkle661/Chessign/internal/store"
)

const (
	defaultDepth = 18
	maxDepth     = 22
	lineCount    = 3
	linePlies    = 10
)

type getGameIn struct {
	Record string `json:"record,omitempty" jsonschema:"which game: current (default), or save slot 1, 2 or 3"`
}

type getGameOut struct {
	Record     string    `json:"record"`
	Empty      bool      `json:"empty,omitempty"`
	Moves      string    `json:"moves,omitempty" jsonschema:"the game so far in SAN"`
	FEN        string    `json:"fen,omitempty"`
	Turn       string    `json:"turn,omitempty"`
	PlayerSide string    `json:"player_side,omitempty"`
	Opponent   string    `json:"opponent,omitempty"`
	Result     string    `json:"result,omitempty" jsonschema:"* means unfinished"`
	SyncedAt   time.Time `json:"synced_at,omitzero" jsonschema:"when a device last uploaded this game"`
	Device     string    `json:"device,omitempty"`
}

type analyseIn struct {
	FEN   string   `json:"fen,omitempty" jsonschema:"position to start from; leave out for the normal starting position"`
	Moves []string `json:"moves,omitempty" jsonschema:"moves to play first, in SAN or UCI, one per item, without move numbers"`
	Depth int      `json:"depth,omitempty" jsonschema:"search depth, default 18, at most 22"`
}

type analyseLine struct {
	Eval  string `json:"eval" jsonschema:"pawns from White's view, or #n for mate"`
	Moves string `json:"moves"`
}

type analyseOut struct {
	FEN   string        `json:"fen"`
	Turn  string        `json:"turn"`
	Depth int           `json:"depth" jsonschema:"depth reached; lower than asked if time ran out"`
	Best  string        `json:"best"`
	Lines []analyseLine `json:"lines"`
}

func New(st *store.Store, eng *engine.Engine) http.Handler {
	readOnly := &mcp.ToolAnnotations{ReadOnlyHint: true}
	srv := mcp.NewServer(&mcp.Implementation{Name: "chessign", Version: "1"}, nil)

	mcp.AddTool(srv, &mcp.Tool{
		Name:        "get_game",
		Description: "Read the current chess game or a save slot. Games are played on the user's devices and uploaded when online, so this can be behind; check synced_at.",
		Annotations: readOnly,
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in getGameIn) (*mcp.CallToolResult, getGameOut, error) {
		out, err := getGame(st, in)
		return nil, out, err
	})

	mcp.AddTool(srv, &mcp.Tool{
		Name:        "analyse",
		Description: "Analyse a chess position with Stockfish: evaluation, best move and up to three lines. Use fen and moves to try variations. Numbers can differ slightly from the app, which runs its own engine.",
		Annotations: readOnly,
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in analyseIn) (*mcp.CallToolResult, analyseOut, error) {
		out, err := analyse(ctx, eng, in)
		return nil, out, err
	})

	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return srv }, &mcp.StreamableHTTPOptions{
		Stateless:    true,
		JSONResponse: true,
		// A tunnel often reaches the service through localhost under its public host name.
		DisableLocalhostProtection: true,
	})
}

func getGame(st *store.Store, in getGameIn) (getGameOut, error) {
	if in.Record == "" {
		in.Record = "current"
	}
	rec, err := st.Get(in.Record)
	if err != nil {
		return getGameOut{}, err
	}
	out := getGameOut{Record: in.Record, SyncedAt: rec.SyncedAt, Device: rec.Device}
	g := rec.Game
	if g == nil {
		out.Empty = true
		return out, nil
	}
	pos, err := game.Replay("", g.Moves)
	if err != nil {
		return getGameOut{}, err
	}
	out.Moves, out.FEN, out.Turn, out.Result = pos.Movetext(), pos.FEN(), pos.Turn(), g.Result
	out.PlayerSide = map[string]string{"w": "white", "b": "black"}[g.Side]
	out.Opponent = "none (the user plays both sides)"
	if g.Opponent.Type == "stockfish" {
		out.Opponent = fmt.Sprintf("Stockfish level %d of 20", g.Opponent.Level)
	}
	return out, nil
}

func analyse(ctx context.Context, eng *engine.Engine, in analyseIn) (analyseOut, error) {
	pos, err := game.Replay(in.FEN, in.Moves)
	if err != nil {
		return analyseOut{}, err
	}
	if pos.Over() {
		return analyseOut{}, errors.New("the game is over in this position")
	}
	if in.Depth <= 0 {
		in.Depth = defaultDepth
	}
	res, err := eng.Analyse(ctx, pos.EngineCommand(), pos.Turn() == "white", min(in.Depth, maxDepth), lineCount)
	if err != nil {
		return analyseOut{}, err
	}
	out := analyseOut{FEN: pos.FEN(), Turn: pos.Turn(), Depth: res.Depth, Best: pos.Line(res.Lines[0].PV[:1])}
	for _, l := range res.Lines {
		out.Lines = append(out.Lines, analyseLine{Eval: eval(l), Moves: pos.Line(l.PV[:min(len(l.PV), linePlies)])})
	}
	return out, nil
}

func eval(l engine.Line) string {
	if l.Mate != nil {
		if *l.Mate < 0 {
			return fmt.Sprintf("#-%d", -*l.Mate)
		}
		return fmt.Sprintf("#%d", *l.Mate)
	}
	if l.CP == nil {
		return "?"
	}
	return fmt.Sprintf("%+.2f", float64(*l.CP)/100)
}
