FROM --platform=$BUILDPLATFORM golang:1.27-trixie AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /chessign .

FROM debian:trixie-slim
# Native Stockfish, used by the MCP tools only. The last command makes the build fail if it cannot run a search.
RUN apt-get update \
 && apt-get install -y --no-install-recommends stockfish \
 && rm -rf /var/lib/apt/lists/* \
 && (echo "go depth 5"; sleep 5) | /usr/games/stockfish | grep -q bestmove
COPY --from=build /chessign /usr/local/bin/chessign
COPY LICENSE THIRD_PARTY.md /usr/share/doc/chessign/
COPY web/static/engine/Copying.txt /usr/share/doc/chessign/GPL-3.0.txt
ENV PORT=8080 DATA_DIR=/data SKINS_DIR=/skins STOCKFISH_PATH=/usr/games/stockfish
VOLUME /data
EXPOSE 8080
CMD ["chessign"]
