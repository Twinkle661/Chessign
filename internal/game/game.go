// Package game replays and describes chess games. It is the only server package that knows the rules.
package game

import (
	"errors"
	"fmt"
	"strings"

	"github.com/corentings/chess/v2"
)

// Position is a replayed line of moves.
type Position struct {
	g    *chess.Game
	base string // starting FEN, "" for the normal start
	uci  []string
	san  []string
}

// Replay plays moves (UCI, or SAN when UCI does not parse) from fen, or from the normal start when fen is empty.
func Replay(fen string, moves []string) (*Position, error) {
	p := &Position{}
	if fen = strings.TrimSpace(fen); fen == "" {
		p.g = chess.NewGame()
	} else {
		opt, err := chess.FEN(fen)
		if err != nil {
			return nil, fmt.Errorf("invalid FEN: %w", err)
		}
		p.g = chess.NewGame(opt)
		p.base = p.g.FEN()
		if err := checkSetup(p.base); err != nil {
			return nil, err
		}
	}
	for i, text := range moves {
		m, err := decode(p.g, text)
		if err != nil {
			return nil, fmt.Errorf("move %d (%q): %w", i+1, text, err)
		}
		pos := p.g.Position()
		uci := chess.UCINotation{}.Encode(pos, m)
		san := chess.AlgebraicNotation{}.Encode(pos, m)
		if err := p.g.Move(m, nil); err != nil {
			return nil, fmt.Errorf("move %d (%q): %w", i+1, text, err)
		}
		p.uci = append(p.uci, uci)
		p.san = append(p.san, san)
	}
	return p, nil
}

func decode(g *chess.Game, text string) (*chess.Move, error) {
	pos := g.Position()
	want := strings.ToLower(text)
	for _, m := range g.ValidMoves() {
		if (chess.UCINotation{}).Encode(pos, &m) == want {
			return &m, nil
		}
	}
	m, err := chess.AlgebraicNotation{}.Decode(pos, text)
	if err != nil {
		return nil, errors.New("not a legal move here")
	}
	return m, nil
}

// checkSetup rejects positions that would crash a chess engine.
func checkSetup(fen string) error {
	board := strings.Fields(fen)[0]
	if strings.Count(board, "K") != 1 || strings.Count(board, "k") != 1 {
		return errors.New("invalid FEN: each side needs exactly one king")
	}
	ranks := strings.Split(board, "/")
	if strings.ContainsAny(ranks[0]+ranks[len(ranks)-1], "Pp") {
		return errors.New("invalid FEN: pawns cannot stand on the first or last rank")
	}
	return nil
}

func (p *Position) FEN() string   { return p.g.FEN() }
func (p *Position) Over() bool    { return len(p.g.ValidMoves()) == 0 }
func (p *Position) UCI() []string { return p.uci }

// Turn is "white" or "black".
func (p *Position) Turn() string {
	if p.g.Position().Turn() == chess.White {
		return "white"
	}
	return "black"
}

// EngineCommand is the UCI "position" command. It is built from parsed data only, never from caller text.
func (p *Position) EngineCommand() string {
	cmd := "position startpos"
	if p.base != "" {
		cmd = "position fen " + p.base
	}
	if len(p.uci) > 0 {
		cmd += " moves " + strings.Join(p.uci, " ")
	}
	return cmd
}

// Movetext is the numbered SAN of the replayed moves.
func (p *Position) Movetext() string {
	number, black := 1, false
	if p.base != "" {
		f := strings.Fields(p.base)
		fmt.Sscan(f[len(f)-1], &number)
		black = f[1] == "b"
	}
	var out []string
	for i, san := range p.san {
		switch {
		case !black:
			out = append(out, fmt.Sprintf("%d. %s", number, san))
		case i == 0:
			out = append(out, fmt.Sprintf("%d... %s", number, san))
		default:
			out = append(out, san)
		}
		if black {
			number++
		}
		black = !black
	}
	return strings.Join(out, " ")
}

// Line continues from p with UCI moves and returns their movetext; it stops at the first move it cannot play.
func (p *Position) Line(uci []string) string {
	for n := len(uci); n > 0; n-- {
		if q, err := Replay(p.FEN(), uci[:n]); err == nil {
			return q.Movetext()
		}
	}
	return ""
}
