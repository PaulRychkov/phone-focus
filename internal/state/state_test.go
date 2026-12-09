package state

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLoadMissingFileGivesZeroState(t *testing.T) {
	s, err := Load(filepath.Join(t.TempDir(), "нет-такого.json"))
	if err != nil {
		t.Fatalf("первый запуск не должен падать: %v", err)
	}
	if s.Seq != 0 || s.LastSignature != "" {
		t.Fatalf("ожидалось пустое состояние, получено %+v", s)
	}
}

func TestSaveThenLoadRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "state.json")
	want := State{Seq: 42, LastSignature: "abc123"}
	if err := Save(path, want); err != nil {
		t.Fatalf("сохранение: %v", err)
	}
	got, err := Load(path)
	if err != nil {
		t.Fatalf("чтение: %v", err)
	}
	if got != want {
		t.Fatalf("состояние не пережило запись: got %+v want %+v", got, want)
	}
}

func TestLoadBrokenFileDoesNotBreakStartup(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	if err := os.WriteFile(path, []byte("{это не json"), 0o644); err != nil {
		t.Fatal(err)
	}
	s, err := Load(path)
	if err != nil {
		t.Fatalf("битый файл не должен мешать запуску: %v", err)
	}
	if s.Seq != 0 {
		t.Fatalf("ожидалось пустое состояние, получено %+v", s)
	}
}

func TestSaveIsAtomic(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state.json")
	if err := Save(path, State{Seq: 1}); err != nil {
		t.Fatal(err)
	}
	if err := Save(path, State{Seq: 2}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path + ".tmp"); !os.IsNotExist(err) {
		t.Fatalf("временный файл остался после сохранения")
	}
	got, _ := Load(path)
	if got.Seq != 2 {
		t.Fatalf("перезапись не применилась: %+v", got)
	}
}
