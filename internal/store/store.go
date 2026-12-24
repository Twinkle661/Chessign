// Package store keeps the four game records in one JSON file, each with its own revision number.
package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// Names are the records that exist. There are always exactly four.
var Names = []string{"current", "1", "2", "3"}

var ErrUnknownRecord = errors.New("unknown record")

type Opponent struct {
	Type  string `json:"type"` // "stockfish" or "none"
	Level int    `json:"level"`
}

type Game struct {
	ID        string          `json:"id"`
	CreatedAt time.Time       `json:"createdAt"`
	Moves     []string        `json:"moves"` // UCI
	Side      string          `json:"side"`  // "w" or "b"
	Opponent  Opponent        `json:"opponent"`
	Result    string          `json:"result"`
	Analysis  json.RawMessage `json:"analysis,omitempty"` // cache owned by the browser
}

// Content is the part of a record that clients write.
type Content struct {
	UpdatedAt time.Time `json:"updatedAt"` // when the device made the change
	Device    string    `json:"device"`
	Game      *Game     `json:"game"`
	Autosave  bool      `json:"autosave"`  // only meaningful for "current"
	BoundSlot string    `json:"boundSlot"` // only meaningful for "current"; "" when unbound
}

type Record struct {
	Rev      int       `json:"rev"`
	SyncedAt time.Time `json:"syncedAt"`
	Content
}

type Store struct {
	path string
	mu   sync.Mutex
	recs map[string]Record
}

// Open reads path, or starts empty when it does not exist. A damaged file is an error, never silently replaced.
func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	s := &Store{path: path, recs: map[string]Record{}}
	data, err := os.ReadFile(path)
	switch {
	case errors.Is(err, os.ErrNotExist):
	case err != nil:
		return nil, err
	default:
		if err := json.Unmarshal(data, &s.recs); err != nil {
			return nil, fmt.Errorf("%s is damaged: %w", path, err)
		}
	}
	// Written back at once so that an unwritable data folder fails at startup, not on the first move.
	if err := s.write(s.recs); err != nil {
		return nil, err
	}
	return s, nil
}

func known(name string) bool {
	for _, n := range Names {
		if n == name {
			return true
		}
	}
	return false
}

func (s *Store) All() map[string]Record {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string]Record, len(Names))
	for _, n := range Names {
		out[n] = s.recs[n]
	}
	return out
}

func (s *Store) Get(name string) (Record, error) {
	if !known(name) {
		return Record{}, ErrUnknownRecord
	}
	return s.All()[name], nil
}

// Put replaces a record if baseRev is still its revision. Otherwise ok is false and the stored record is returned.
func (s *Store) Put(name string, baseRev int, c Content) (rec Record, ok bool, err error) {
	if !known(name) {
		return Record{}, false, ErrUnknownRecord
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	cur := s.recs[name]
	if cur.Rev != baseRev {
		return cur, false, nil
	}
	next := make(map[string]Record, len(Names))
	for k, v := range s.recs {
		next[k] = v
	}
	rec = Record{Rev: cur.Rev + 1, SyncedAt: time.Now().UTC(), Content: c}
	next[name] = rec
	if err := s.write(next); err != nil {
		return Record{}, false, err
	}
	s.recs = next
	return rec, true, nil
}

// write replaces the file atomically: temp file, fsync, rename.
func (s *Store) write(recs map[string]Record) error {
	data, err := json.Marshal(recs)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(s.path), ".state-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name()) // no effect after a successful rename
	_, err = f.Write(data)
	err = errors.Join(err, f.Sync(), f.Close())
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), s.path)
}
