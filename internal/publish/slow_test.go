package publish

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func queueOf(t *testing.T, types ...string) *Outbox {
	t.Helper()
	box, err := NewOutbox(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for i, typ := range types {
		payload, _ := MarshalType(typ, "id"+string(rune('a'+i)), "dev", time.Unix(int64(i), 0), map[string]int{"n": i})
		if err := box.Enqueue(int64(i+1), "id", payload); err != nil {
			t.Fatal(err)
		}
	}
	return box
}

func TestAnAnswerSlowerThanTwentySecondsIsWaitedFor(t *testing.T) {
	if testing.Short() {
		t.Skip("ждёт 22 секунды")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(22 * time.Second)
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()
	if err := NewSender(srv.URL, "").Send([]byte("{}")); err != nil {
		t.Fatal(err)
	}
}

func TestDefaultLimits(t *testing.T) {
	if answerTimeout != 60*time.Second || requestTimeout != 2*time.Minute {
		t.Fatalf("answer %s request %s", answerTimeout, requestTimeout)
	}
}

func TestAnAnswerThatNeverComesKeepsThePayloadAndResendsTheSameOne(t *testing.T) {
	was := answerTimeout
	answerTimeout = 200 * time.Millisecond
	defer func() { answerTimeout = was }()
	var mu sync.Mutex
	var got [][]byte
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		got = append(got, body)
		first := len(got) == 1
		mu.Unlock()
		if first {
			time.Sleep(600 * time.Millisecond)
		}
		w.WriteHeader(http.StatusAccepted)
	}))
	defer srv.Close()
	box := queueOf(t, TypeActivity)
	sender := NewSender(srv.URL, "")
	if sent, err := box.Flush(sender.Send, nil); err == nil || sent != 0 || box.Size() != 1 {
		t.Fatalf("sent=%d err=%v left=%d", sent, err, box.Size())
	}
	if sent, err := box.Flush(sender.Send, nil); err != nil || sent != 1 || box.Size() != 0 {
		t.Fatalf("sent=%d err=%v left=%d", sent, err, box.Size())
	}
	mu.Lock()
	defer mu.Unlock()
	if len(got) != 2 || !bytes.Equal(got[0], got[1]) {
		t.Fatalf("the resend must be byte for byte the same event: %d requests", len(got))
	}
}

func TestASecondSenderDoesNotWait(t *testing.T) {
	box := queueOf(t, TypeActivity)
	started := make(chan struct{})
	release := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = box.Flush(func([]byte) error {
			close(started)
			<-release
			return nil
		}, nil)
	}()
	<-started
	if _, err := box.Flush(func([]byte) error { t.Error("sent twice"); return nil }, nil); !errors.Is(err, ErrBusy) {
		t.Fatalf("err = %v", err)
	}
	close(release)
	<-done
	if box.Size() != 0 {
		t.Fatalf("left %d", box.Size())
	}
}

func TestALongQueueIsLeftForTheNextGo(t *testing.T) {
	was := flushBudget
	flushBudget = 50 * time.Millisecond
	defer func() { flushBudget = was }()
	box := queueOf(t, TypeActivity, TypeActivity, TypeActivity, TypeActivity)
	sent, err := box.Flush(func([]byte) error { time.Sleep(40 * time.Millisecond); return nil }, nil)
	if !errors.Is(err, ErrMore) || sent == 0 || sent+box.Size() != 4 {
		t.Fatalf("sent=%d err=%v left=%d", sent, err, box.Size())
	}
}

func TestAFullQueueLosesSnapshotsBeforeEvents(t *testing.T) {
	was := maxOutboxFiles
	maxOutboxFiles = 3
	defer func() { maxOutboxFiles = was }()
	box := queueOf(t, TypeActivity, TypeUsage, TypeActivity, TypeUsage, TypeActivity)
	var types []string
	_, err := box.Flush(func(p []byte) error { types = append(types, PayloadType(p)); return nil }, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(types) != 3 {
		t.Fatalf("types %v", types)
	}
	for _, typ := range types {
		if typ != TypeActivity {
			t.Fatalf("an event batch was dropped while a snapshot stayed: %v", types)
		}
	}
}

func TestAHalfWrittenPayloadIsRemovedAtStart(t *testing.T) {
	dir := t.TempDir()
	stale := filepath.Join(dir, "00000000000000000001-a.json.tmp")
	if err := os.WriteFile(stale, []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	box, err := NewOutbox(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(stale); !errors.Is(err, os.ErrNotExist) || box.Size() != 0 {
		t.Fatalf("stale file left: %v, size %d", err, box.Size())
	}
}
