package worklog

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAppendRotatesAndTailReadsBothFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "work.log")
	l := New(path, 400)
	base := time.Date(2026, 12, 12, 10, 0, 0, 0, time.UTC)
	for i := 0; i < 20; i++ {
		level := LevelInfo
		if i%5 == 0 {
			level = LevelError
		}
		if err := l.Append(Entry{T: base.Add(time.Duration(i) * time.Minute), Level: level, Area: "send", Msg: strings.Repeat("x", 20)}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat(path + ".1"); err != nil {
		t.Fatalf("no rotated file: %v", err)
	}
	if info, _ := os.Stat(path); info.Size() > 400 {
		t.Fatalf("current file is %d bytes, limit 400", info.Size())
	}
	all, err := l.Tail(0, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(all) == 0 || len(all) >= 20 {
		t.Fatalf("expected only the two newest files' entries, got %d", len(all))
	}
	if !all[len(all)-1].T.Equal(base.Add(19 * time.Minute)) {
		t.Fatalf("last entry %v", all[len(all)-1].T)
	}
	for i := 1; i < len(all); i++ {
		if all[i].T.Before(all[i-1].T) {
			t.Fatal("entries are not oldest first")
		}
	}
	last3, _ := l.Tail(3, "")
	if len(last3) != 3 || !last3[2].T.Equal(all[len(all)-1].T) {
		t.Fatalf("tail 3 = %+v", last3)
	}
	errs, _ := l.Tail(0, "warn")
	for _, e := range errs {
		if e.Level != LevelError {
			t.Fatalf("warn filter kept %s", e.Level)
		}
	}
}

func TestLevelsAndText(t *testing.T) {
	l := New(filepath.Join(t.TempDir(), "w.log"), 0)
	_ = l.Append(Entry{Level: "WARNING", Area: "perm", Msg: " lost usage "})
	got, _ := l.Tail(10, "")
	if len(got) != 1 || got[0].Level != LevelWarn || got[0].Msg != "lost usage" {
		t.Fatalf("got %+v", got)
	}
	if txt := Text(got, time.UTC); !strings.Contains(txt, "warn") || !strings.Contains(txt, "lost usage") {
		t.Fatalf("text %q", txt)
	}
	var missing *Log
	if err := missing.Append(Entry{}); err == nil {
		t.Fatal("nil log accepted an entry")
	}
}
