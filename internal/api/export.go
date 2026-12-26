package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/Twinkle661/Chessign/internal/skins"
)

const (
	htmlTag = `<html lang="en">`
	charset = `<meta charset="utf-8">`
)

// Export writes the app to dir as static files. The page is marked as a demo, which turns syncing off in the browser.
// All paths in the app are relative, so it works in any folder of a site. url is where it will be published;
// link previews need it, and with it a preview.png next to index.html.
func Export(dir, url string, sk *skins.Set, web, builtin fs.FS) error {
	if err := os.CopyFS(dir, web); err != nil { // refuses to overwrite files
		return err
	}
	index, err := fs.ReadFile(web, "index.html")
	if err != nil {
		return err
	}
	page := string(index)
	if !strings.Contains(page, htmlTag) || !strings.Contains(page, charset) {
		return errors.New("index.html has changed; cannot mark it as a demo")
	}
	// A static host sends no headers of ours, so the policy goes into the page.
	head := fmt.Sprintf("%s\n<meta http-equiv=\"Content-Security-Policy\" content=\"%s\">", charset, csp)
	if url != "" {
		url = html.EscapeString(strings.TrimSuffix(url, "/") + "/")
		head += fmt.Sprintf(`
<meta name="description" content="A chess board with Stockfish in your browser. No account, works offline.">
<meta property="og:title" content="Chessign">
<meta property="og:description" content="A chess board with Stockfish in your browser. No account, works offline.">
<meta property="og:url" content="%[1]s">
<meta property="og:image" content="%[1]spreview.png">
<meta name="twitter:card" content="summary_large_image">`, url)
	}
	page = strings.Replace(page, htmlTag, `<html lang="en" data-demo>`, 1)
	page = strings.Replace(page, charset, head, 1)
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte(page), 0o644); err != nil {
		return err
	}

	list, err := json.Marshal(sk.List)
	if err != nil {
		return err
	}
	if err := os.Mkdir(filepath.Join(dir, "api"), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "api", "skins"), list, 0o644); err != nil {
		return err
	}

	// After api/skins, so that the list is kept offline too.
	sw, err := serviceWorker(os.DirFS(dir), builtin)
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "sw.js"), sw, 0o644); err != nil {
		return err
	}
	return os.CopyFS(filepath.Join(dir, "skins"), builtin)
}
