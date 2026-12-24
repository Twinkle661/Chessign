// Package web holds the browser app. It is embedded so the binary is self-contained.
package web

import "embed"

//go:embed all:static
var Static embed.FS
