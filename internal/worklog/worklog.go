// Package worklog keeps the app's own work log on the phone: one JSON line per entry in a file
// that rotates once it grows past a size limit, so the log stays readable after weeks of work.
package worklog

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	LevelInfo  = "info"
	LevelWarn  = "warn"
	LevelError = "error"

	DefaultMaxBytes = 512 * 1024
)

type Entry struct {
	T     time.Time `json:"t"`
	Level string    `json:"level"`
	Area  string    `json:"area"`
	Msg   string    `json:"msg"`
}

// Log appends entries to path and moves the file to path+".1" when it passes maxBytes, so at most
// two files (about 2×maxBytes) are kept.
type Log struct {
	mu       sync.Mutex
	path     string
	maxBytes int64
}

func New(path string, maxBytes int64) *Log {
	if maxBytes <= 0 {
		maxBytes = DefaultMaxBytes
	}
	return &Log{path: path, maxBytes: maxBytes}
}

func normalizeLevel(level string) string {
	switch strings.ToLower(strings.TrimSpace(level)) {
	case LevelWarn, "warning":
		return LevelWarn
	case LevelError, "err":
		return LevelError
	default:
		return LevelInfo
	}
}

func (l *Log) Append(e Entry) error {
	if l == nil || l.path == "" {
		return fmt.Errorf("журнал не настроен")
	}
	if e.T.IsZero() {
		e.T = time.Now()
	}
	e.T = e.T.UTC()
	e.Level = normalizeLevel(e.Level)
	e.Area = strings.TrimSpace(e.Area)
	e.Msg = strings.TrimSpace(e.Msg)
	if len(e.Msg) > 2000 {
		e.Msg = e.Msg[:2000] + "…"
	}
	line, err := json.Marshal(e)
	if err != nil {
		return err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if info, err := os.Stat(l.path); err == nil && info.Size()+int64(len(line))+1 > l.maxBytes {
		if err := os.Rename(l.path, l.path+".1"); err != nil {
			return fmt.Errorf("ротация журнала: %w", err)
		}
	}
	f, err := os.OpenFile(l.path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return fmt.Errorf("журнал работы: %w", err)
	}
	defer f.Close()
	_, err = f.Write(append(line, '\n'))
	return err
}

// Tail returns the last limit entries, oldest first, reading the rotated file too when needed.
// minLevel filters out entries below it ("" or "info" keeps all, "warn" keeps warnings and errors).
func (l *Log) Tail(limit int, minLevel string) ([]Entry, error) {
	if l == nil || l.path == "" {
		return nil, nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	min := rank(normalizeLevel(minLevel))
	var all []Entry
	for _, p := range []string{l.path + ".1", l.path} {
		entries, err := readFile(p)
		if err != nil {
			return nil, err
		}
		for _, e := range entries {
			if rank(e.Level) >= min {
				all = append(all, e)
			}
		}
	}
	if limit > 0 && len(all) > limit {
		all = all[len(all)-limit:]
	}
	return all, nil
}

// Text renders entries as plain lines in the given location, for sharing the log.
func Text(entries []Entry, loc *time.Location) string {
	if loc == nil {
		loc = time.Local
	}
	var b strings.Builder
	for _, e := range entries {
		fmt.Fprintf(&b, "%s %-5s %-8s %s\n", e.T.In(loc).Format("2006-01-02 15:04:05"), e.Level, e.Area, e.Msg)
	}
	return b.String()
}

func rank(level string) int {
	switch level {
	case LevelError:
		return 2
	case LevelWarn:
		return 1
	default:
		return 0
	}
}

func readFile(path string) ([]Entry, error) {
	f, err := os.Open(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("чтение журнала: %w", err)
	}
	defer f.Close()
	var out []Entry
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		var e Entry
		if json.Unmarshal(sc.Bytes(), &e) == nil && !e.T.IsZero() {
			out = append(out, e)
		}
	}
	return out, sc.Err()
}
