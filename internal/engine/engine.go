// Package engine runs a native Stockfish for the MCP tools. The browser app never uses it.
package engine

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

type Line struct {
	CP   *int // centipawns, from White's view
	Mate *int // moves to mate, from White's view
	PV   []string
}

type Result struct {
	Depth int
	Lines []Line
}

type Engine struct {
	path  string
	limit time.Duration
	busy  chan struct{}
}

func New(path string, limit time.Duration) *Engine {
	return &Engine{path: path, limit: limit, busy: make(chan struct{}, 1)}
}

// Analyse runs one search. Searches queue up, and each uses a fresh process, so a crash affects only that call.
// When the time limit is reached, the depth found so far is returned.
func (e *Engine) Analyse(ctx context.Context, position string, whiteToMove bool, depth, lines int) (*Result, error) {
	select {
	case e.busy <- struct{}{}:
		defer func() { <-e.busy }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	ctx, cancel := context.WithTimeout(ctx, e.limit+10*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, e.path)
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("cannot start Stockfish: %w", err)
	}
	defer func() { cancel(); in.Close(); cmd.Wait() }()

	fmt.Fprintf(in, "uci\nsetoption name MultiPV value %d\nsetoption name Hash value 64\n%s\ngo depth %d movetime %d\n",
		lines, position, depth, e.limit.Milliseconds())
	return read(out, whiteToMove, lines)
}

func read(out io.Reader, whiteToMove bool, lines int) (*Result, error) {
	res := &Result{Lines: make([]Line, lines)}
	sc := bufio.NewScanner(out)
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		f := strings.Fields(sc.Text())
		if len(f) == 0 {
			continue
		}
		if f[0] == "bestmove" {
			n := 0
			for n < len(res.Lines) && len(res.Lines[n].PV) > 0 {
				n++
			}
			res.Lines = res.Lines[:n]
			if n == 0 {
				return nil, errors.New("Stockfish found no move")
			}
			return res, nil
		}
		if f[0] == "info" {
			parseInfo(f, whiteToMove, res)
		}
	}
	return nil, errors.New("Stockfish stopped unexpectedly")
}

func parseInfo(f []string, whiteToMove bool, res *Result) {
	k, depth, line := 0, 0, Line{}
	num := func(i int) int {
		if i >= len(f) {
			return 0
		}
		n, _ := strconv.Atoi(f[i])
		return n
	}
	for i := 1; i < len(f); i++ {
		switch f[i] {
		case "depth":
			depth = num(i + 1)
		case "multipv":
			k = num(i+1) - 1
		case "lowerbound", "upperbound":
			return // not a settled score
		case "score":
			v := num(i + 2)
			if !whiteToMove {
				v = -v
			}
			if i+1 < len(f) && f[i+1] == "mate" {
				line.Mate = &v
			} else {
				line.CP = &v
			}
		case "pv":
			line.PV = f[i+1:]
			i = len(f)
		}
	}
	if len(line.PV) > 0 && k >= 0 && k < len(res.Lines) {
		res.Lines[k] = line
		if k == 0 {
			res.Depth = depth
		}
	}
}
