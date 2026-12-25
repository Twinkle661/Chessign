// Chessign serves the chess app, keeps its games in sync and offers a small MCP endpoint.
package main

import (
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/Twinkle661/Chessign/internal/api"
	"github.com/Twinkle661/Chessign/internal/engine"
	"github.com/Twinkle661/Chessign/internal/mcpserver"
	"github.com/Twinkle661/Chessign/internal/skins"
	"github.com/Twinkle661/Chessign/internal/store"
	builtin "github.com/Twinkle661/Chessign/skins"
	"github.com/Twinkle661/Chessign/web"
)

func main() {
	start := run
	if len(os.Args) > 1 {
		start = export
	}
	if err := start(); err != nil {
		slog.Error("stopped", "err", err)
		os.Exit(1)
	}
}

func run() error {
	st, err := store.Open(filepath.Join(env("DATA_DIR", "data"), "state.json"))
	if err != nil {
		return err
	}
	static, err := fs.Sub(web.Static, "static")
	if err != nil {
		return err
	}
	shipped, err := fs.Sub(builtin.Builtin, "builtin")
	if err != nil {
		return err
	}
	sk, err := skins.Load(shipped, os.DirFS(env("SKINS_DIR", "custom-skins")))
	if err != nil {
		return err
	}
	eng := engine.New(env("STOCKFISH_PATH", "stockfish"), 30*time.Second)
	handler, err := api.New(st, sk, static, shipped, mcpserver.New(st, eng))
	if err != nil {
		return err
	}
	srv := &http.Server{
		Addr:              ":" + env("PORT", "8080"),
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	slog.Info("listening", "addr", srv.Addr, "skins", len(sk.List))
	return srv.ListenAndServe()
}

// export writes the app as static files, for a host that runs no programs: chessign export DIR [URL].
func export() error {
	if len(os.Args) < 3 || os.Args[1] != "export" {
		return errors.New("usage: chessign, or chessign export DIR [URL]")
	}
	static, err := fs.Sub(web.Static, "static")
	if err != nil {
		return err
	}
	shipped, err := fs.Sub(builtin.Builtin, "builtin")
	if err != nil {
		return err
	}
	sk, err := skins.Load(shipped)
	if err != nil {
		return err
	}
	url := ""
	if len(os.Args) > 3 {
		url = os.Args[3]
	}
	return api.Export(os.Args[2], url, sk, static, shipped)
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
