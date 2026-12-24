// Package skins holds the built-in skins. See docs/SKINS.md for the format.
package skins

import "embed"

//go:embed all:builtin
var Builtin embed.FS
