package state

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

type State struct {
	Seq            int64  `json:"seq"`
	LastSignature  string `json:"last_signature"`
	ActivityCursor int64  `json:"activity_cursor"`
	// Delivered is when the bot last accepted a payload of each CloudEvent type (unix ms).
	Delivered map[string]int64 `json:"delivered,omitempty"`
	// Collected is when the app last queued data of each kind: events, media, sleep, workout,
	// usage (unix ms).
	Collected map[string]int64 `json:"collected,omitempty"`
	// LastError is the last failed delivery, kept until a later delivery succeeds.
	LastError   string `json:"last_error,omitempty"`
	LastErrorAt int64  `json:"last_error_at,omitempty"`
	// LastHeartbeatAt is when the bot last accepted the app's heartbeat.
	LastHeartbeatAt    int64  `json:"last_heartbeat_at,omitempty"`
	LastHeartbeatError string `json:"last_heartbeat_error,omitempty"`
}

// MarkDelivered notes a successful delivery of the type and clears the stored error.
func (s *State) MarkDelivered(eventType string, ms int64) {
	if s.Delivered == nil {
		s.Delivered = map[string]int64{}
	}
	s.Delivered[eventType] = ms
	s.LastError = ""
	s.LastErrorAt = 0
}

// MarkCollected notes that data of the kind was queued.
func (s *State) MarkCollected(kind string, ms int64) {
	if s.Collected == nil {
		s.Collected = map[string]int64{}
	}
	s.Collected[kind] = ms
}

func (s *State) MarkFailed(err string, ms int64) {
	s.LastError = err
	s.LastErrorAt = ms
}

func Load(path string) (State, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return State{}, nil
	}
	if err != nil {
		return State{}, fmt.Errorf("прочитать состояние: %w", err)
	}
	var s State
	if err := json.Unmarshal(raw, &s); err != nil {
		return State{}, nil
	}
	return s, nil
}

func Save(path string, s State) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("создать каталог состояния: %w", err)
	}
	raw, err := json.Marshal(s)
	if err != nil {
		return fmt.Errorf("сериализовать состояние: %w", err)
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return fmt.Errorf("записать состояние: %w", err)
	}
	if err := os.Rename(tmp, path); err != nil {
		return fmt.Errorf("заменить состояние: %w", err)
	}
	return nil
}
