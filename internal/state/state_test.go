package state

import (
	"os"
	"path/filepath"
	"reflect"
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
	want.MarkDelivered("phone.usage.snapshot", 1000)
	want.MarkCollected("sleep", 900)
	want.MarkFailed("сервер ответил 502", 1100)
	if err := Save(path, want); err != nil {
		t.Fatalf("сохранение: %v", err)
	}
	got, err := Load(path)
	if err != nil {
		t.Fatalf("чтение: %v", err)
	}
	if !reflect.DeepEqual(got, want) {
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

func TestMarkDeliveredClearsError(t *testing.T) {
	var s State
	s.MarkFailed("отправка: timeout", 5)
	s.MarkDelivered("phone.activity.events", 6)
	if s.LastError != "" || s.LastErrorAt != 0 || s.Delivered["phone.activity.events"] != 6 {
		t.Fatalf("%+v", s)
	}
}
