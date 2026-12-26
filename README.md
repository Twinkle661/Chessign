# Chessign

A self-hosted chess board for playing and studying, on every screen you own, with or without a connection.

**[Try it in your browser](https://twinkle661.github.io/Chessign/)**: a demo without a server, so games are gone when you close the tab.

![Chessign on a desktop screen, in the Swiss skin](docs/desktop.png)

![Chessign on a desktop screen, in the Suprematism skin](docs/desktop-suprematism.png)

![Chessign on a desktop screen, in the Glassmorphism skin](docs/desktop-glassmorphism.png)

On a phone, in the Neumorphism, Swiss, Suprematism and Glassmorphism skins:

![Chessign on a phone, in four skins](docs/skins.png)

- **Works offline.** Stockfish runs in the browser. Install the page as an app and it plays without a server.
- **Follows you.** The current game and three save slots sync between devices. If two devices changed the same game, you see both boards and choose.
- **Honest ratings.** The opponent plays at the level you set (0 to 20). A second engine at full strength rates every move at a fixed depth.
- **Skins with palettes.** Neumorphism, Swiss, Suprematism and Glassmorphism are built in; [add your own](docs/SKINS.md) without touching the code. In Swiss and Glassmorphism you can pick your own colour; it syncs.
- **Copy** puts the position, engine lines and flagged moves on the clipboard, ready for a chat assistant.
- **MCP** endpoint with two read-only tools (a prototype).

## Run it

```sh
curl -O https://raw.githubusercontent.com/Twinkle661/Chessign/main/compose.yaml
docker compose up -d
```

Then open port 8080 through **HTTPS** (a tunnel or reverse proxy). Browsers allow offline use and copying only on HTTPS or `localhost`.

**There is no login.** Anyone who can reach the service can read and change your games, so keep it on a private network or behind an access proxy such as Cloudflare Access. When such a login expires you can keep playing; the status at the top shows *Sign in again*, and waiting moves upload afterwards.

| Variable | Default in the image | |
| --- | --- | --- |
| `PORT` | `8080` | |
| `DATA_DIR` | `/data` | games in `state.json`; name, picture and own colours in `profile.json` |
| `SKINS_DIR` | `/skins` | your own skins |
| `STOCKFISH_PATH` | `/usr/games/stockfish` | used by MCP only |

## Good to know

- On iPhone and iPad, use Share → Add to Home Screen, open it once online, and always play from that icon. Safari and the icon keep separate data.
- iOS does not sync in the background. After playing offline, open the app once while connected.
- *Autosave* is on by default and controls the save slots only. The current game always syncs. Loading and choosing slots are in Settings.
- If the app reloads by itself on a phone, turn on *Low memory mode* in Settings.
- Finished games are not archived. Starting a new game replaces the current one.

## MCP

Streamable HTTP at `/mcp`:

- `get_game`: the current game or a save slot, with the time it was last uploaded.
- `analyse`: evaluation and best lines for any position, using the server's own Stockfish.

An access proxy in front also blocks MCP clients that cannot log in there.

## A copy without a server

`chessign export DIR [URL]` writes the app as static files for any web host, in any folder. It plays, analyses and works offline, but has no sync and no MCP, and forgets the games when the tab is closed. The demo is made this way by `.github/workflows/demo.yml` on every push to `main`.

## Development

```sh
go run .                                      # http://localhost:8080
go test ./...
go build -o /tmp/chessign . && python3 tests/e2e.py /tmp/chessign
python3 tests/demo.py /tmp/chessign           # the static demo
```

## License

[MIT](LICENSE) for the code. Stockfish is GPL-3.0; see [THIRD_PARTY.md](THIRD_PARTY.md) for this and other parts.
