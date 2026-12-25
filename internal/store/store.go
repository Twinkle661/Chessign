// Package store keeps the four game records in one JSON file, each with its own revision number,
// and the player's profile in another.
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

// Profile is the player's name, picture and own colours. The latest edit wins; there is nothing to merge.
type Profile struct {
	Name      string            `json:"name"`
	Avatar    string            `json:"avatar"`           // small image as a data: URL, or ""
	Colors    map[string]string `json:"colors,omitempty"` // "{skin}.{light or dark}" to "#RRGGBB"
	UpdatedAt time.Time         `json:"updatedAt"`
}

type Store struct {
	path        string
	profilePath string
	mu          sync.Mutex
	recs        map[string]Record
	profile     Profile
}

// Open reads path, or starts empty when it does not exist. A damaged file is an error, never silently replaced.
func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	s := &Store{path: path, profilePath: filepath.Join(filepath.Dir(path), "profile.json"), recs: map[string]Record{}}
	if err := readFile(s.path, &s.recs); err != nil {
		return nil, err
	}
	if err := readFile(s.profilePath, &s.profile); err != nil {
		return nil, err
	}
	// Written back at once so that an unwritable data folder fails at startup, not on the first move.
	if err := writeFile(s.path, s.recs); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) Profile() Profile {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.profile
}

// PutProfile stores p if it is newer than what is there, and returns what is stored now.
func (s *Store) PutProfile(p Profile) (Profile, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if p.UpdatedAt.After(s.profile.UpdatedAt) {
		if err := writeFile(s.profilePath, p); err != nil {
			return Profile{}, err
		}
		s.profile = p
	}
	return s.profile, nil
}

// readFile leaves v alone when the file does not exist.
func readFile(path string, v any) error {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, v); err != nil {
		return fmt.Errorf("%s is damaged: %w", path, err)
	}
	return nil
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
	if err := writeFile(s.path, next); err != nil {
		return Record{}, false, err
	}
	s.recs = next
	return rec, true, nil
}

// writeFile replaces the file atomically: temp file, fsync, rename.
func writeFile(path string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".state-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name()) // no effect after a successful rename
	_, err = f.Write(data)
	err = errors.Join(err, f.Sync(), f.Close())
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
