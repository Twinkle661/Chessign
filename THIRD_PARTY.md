# Third-party parts

Chessign's own code is under the [MIT license](LICENSE). It ships with these parts, under their own licenses:

| Part | License | Source |
| --- | --- | --- |
| Stockfish.js 19.0.2, lite build (`web/static/engine/`, unmodified) | [GPL-3.0](web/static/engine/Copying.txt) | https://github.com/nmrugg/stockfish.js (tag v19.0.2) |
| Stockfish, Debian package (Docker image only) | GPL-3.0 | https://packages.debian.org/source/trixie/stockfish |
| chess.js 1.4.0 (`web/static/vendor/`) | [BSD-2-Clause](web/static/vendor/chess.js.LICENSE) | https://github.com/jhlywa/chess.js |
| Piece icons, Font Awesome Free 6 (`web/static/js/pieces.json`) | CC BY 4.0 | https://fontawesome.com/license/free |
| Inter (`web/static/fonts/`) | [OFL-1.1](web/static/fonts/inter.LICENSE) | https://github.com/rsms/inter |
| Hanken Grotesk (`skins/builtin/swiss/`) | [OFL-1.1](skins/builtin/swiss/font.LICENSE) | https://github.com/marcologous/hanken-grotesk |
| Inter Tight (`skins/builtin/glassmorphism/`) | [OFL-1.1](skins/builtin/glassmorphism/font.LICENSE) | https://github.com/rsms/inter-tight |
| JetBrains Mono (`web/static/fonts/`) | [OFL-1.1](web/static/fonts/jetbrains-mono.LICENSE) | https://github.com/JetBrains/JetBrainsMono |

Both Stockfish builds run as separate programs: a Web Worker in the browser, a child process on the server.
The Go modules in `go.mod` keep their own licenses.
