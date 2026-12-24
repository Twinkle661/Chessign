package store

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestRevisionsAndReload(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	c := Content{Device: "a", Game: &Game{ID: "g", Moves: []string{"e2e4"}}}
	if rec, ok, err := s.Put("current", 0, c); err != nil || !ok || rec.Rev != 1 {
		t.Fatalf("first put: %+v %v %v", rec, ok, err)
	}
	stale := Content{Device: "b"}
	if rec, ok, err := s.Put("current", 0, stale); err != nil || ok || rec.Rev != 1 || rec.Device != "a" {
		t.Fatalf("stale put must return the stored record: %+v %v %v", rec, ok, err)
	}
	if _, _, err := s.Put("4", 0, c); err != ErrUnknownRecord {
		t.Fatalf("err = %v", err)
	}
	again, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if rec, _ := again.Get("current"); rec.Rev != 1 || rec.Game.Moves[0] != "e2e4" {
		t.Fatalf("reloaded %+v", rec)
	}
}

func TestDamagedFileIsKept(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	os.WriteFile(path, []byte("{oops"), 0o600)
	if _, err := Open(path); err == nil {
		t.Fatal("damaged file was accepted")
	}
	if data, _ := os.ReadFile(path); string(data) != "{oops" {
		t.Fatal("damaged file was changed")
	}
}

func TestNewestProfileWins(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	s.PutProfile(Profile{Name: "new", UpdatedAt: now})
	if p, _ := s.PutProfile(Profile{Name: "old", UpdatedAt: now.Add(-time.Minute)}); p.Name != "new" {
		t.Fatalf("profile = %+v", p)
	}
	if again, _ := Open(path); again.Profile().Name != "new" {
		t.Fatal("profile was not saved")
	}
}
