package publish

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

var (
	maxOutboxFiles = 6000
	flushBudget    = 3 * time.Minute
)

var (
	ErrBusy = errors.New("очередь уже отправляется")
	ErrMore = errors.New("в очереди ещё есть пакеты")
)

type Outbox struct {
	dir     string
	mu      sync.Mutex
	sending sync.Mutex
}

func NewOutbox(dir string) (*Outbox, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("создание каталога очереди: %w", err)
	}
	unfinished, _ := filepath.Glob(filepath.Join(dir, "*.tmp"))
	for _, path := range unfinished {
		_ = os.Remove(path)
	}
	return &Outbox{dir: dir}, nil
}

func (o *Outbox) Enqueue(seq int64, id string, payload []byte) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	name := fmt.Sprintf("%020d-%s.json", seq, id)
	path := filepath.Join(o.dir, name)
	if err := os.WriteFile(path+".tmp", payload, 0o644); err != nil {
		return fmt.Errorf("запись в очередь: %w", err)
	}
	if err := os.Rename(path+".tmp", path); err != nil {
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

func (o *Outbox) Flush(send func([]byte) error, report func(Delivery)) (int, error) {
	if !o.sending.TryLock() {
		return 0, ErrBusy
	}
	defer o.sending.Unlock()
	sent := 0
	started := time.Now()
	for _, name := range o.queued() {
		if time.Since(started) > flushBudget {
			return sent, ErrMore
		}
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
	excess := len(names) - maxOutboxFiles
	var events []string
	for _, name := range names {
		if excess <= 0 {
			return
		}
		path := filepath.Join(o.dir, name)
		if payload, err := os.ReadFile(path); err == nil && PayloadType(payload) != TypeUsage {
			events = append(events, name)
			continue
		}
		_ = os.Remove(path)
		excess--
	}
	for _, name := range events[:max(excess, 0)] {
		_ = os.Remove(filepath.Join(o.dir, name))
	}
}
