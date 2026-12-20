package publish

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"sync"
)

const maxOutboxFiles = 2000

type Outbox struct {
	dir     string
	mu      sync.Mutex
	sending sync.Mutex
}

func NewOutbox(dir string) (*Outbox, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("создание каталога очереди: %w", err)
	}
	return &Outbox{dir: dir}, nil
}

func (o *Outbox) Enqueue(seq int64, id string, payload []byte) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	name := fmt.Sprintf("%020d-%s.json", seq, id)
	if err := os.WriteFile(filepath.Join(o.dir, name), payload, 0o644); err != nil {
		return fmt.Errorf("запись в очередь: %w", err)
	}
	o.trim()
	return nil
}

func (o *Outbox) Size() int {
	o.mu.Lock()
	defer o.mu.Unlock()
	return len(o.files())
}

// Delivery is the outcome of one queued payload in Flush.
type Delivery struct {
	Type    string
	Bytes   int
	Err     error
	Dropped bool
}

// Flush sends the queue oldest first. It stops at the first error the bot may get over (network,
// token, 5xx) and keeps that payload; a payload the bot rejected for good is dropped and the rest
// still go. report, when set, gets every attempt.
func (o *Outbox) Flush(send func([]byte) error, report func(Delivery)) (int, error) {
	o.sending.Lock()
	defer o.sending.Unlock()
	sent := 0
	for _, name := range o.queued() {
		path := filepath.Join(o.dir, name)
		payload, err := os.ReadFile(path)
		if err != nil {
			_ = os.Remove(path)
			continue
		}
		d := Delivery{Type: PayloadType(payload), Bytes: len(payload)}
		if err := send(payload); err != nil {
			d.Err = err
			if Permanent(err) {
				_ = os.Remove(path)
				d.Dropped = true
				if report != nil {
					report(d)
				}
				continue
			}
			if report != nil {
				report(d)
			}
			return sent, err
		}
		_ = os.Remove(path)
		sent++
		if report != nil {
			report(d)
		}
	}
	return sent, nil
}

// PayloadType reads the CloudEvent type of a queued payload.
func PayloadType(payload []byte) string {
	var head struct {
		Type string `json:"type"`
	}
	_ = json.Unmarshal(payload, &head)
	return head.Type
}

func (o *Outbox) queued() []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.files()
}

func (o *Outbox) files() []string {
	entries, err := os.ReadDir(o.dir)
	if err != nil {
		return nil
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if !e.IsDir() && filepath.Ext(e.Name()) == ".json" {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	return names
}

func (o *Outbox) trim() {
	names := o.files()
	if len(names) <= maxOutboxFiles {
		return
	}
	for _, name := range names[:len(names)-maxOutboxFiles] {
		_ = os.Remove(filepath.Join(o.dir, name))
	}
}
