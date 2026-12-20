package publish

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestNormalizeURL(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"http://10.0.2.2:8099", "http://10.0.2.2:8099"},
		{"Http://host:8083", "http://host:8083"},
		{"HTTPS://Host.Example/", "https://Host.Example"},
		{"  https://host:8083/  ", "https://host:8083"},
		{"", ""},
	}
	for _, tc := range tests {
		if got := normalizeURL(tc.in); got != tc.want {
			t.Errorf("normalizeURL(%q) = %q, ожидалось %q", tc.in, got, tc.want)
		}
	}
}

func TestFlushDropsRejectedPayloadAndKeepsRetriable(t *testing.T) {
	box, err := NewOutbox(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for i, typ := range []string{TypeUsage, TypeActivity, TypeUsage} {
		payload, _ := MarshalType(typ, "id", "dev", time.Unix(int64(i), 0), map[string]int{"n": i})
		if err := box.Enqueue(int64(i+1), "id", payload); err != nil {
			t.Fatal(err)
		}
	}
	calls := 0
	var got []Delivery
	sent, err := box.Flush(func(p []byte) error {
		calls++
		switch calls {
		case 1:
			return &HTTPError{Status: http.StatusBadRequest, Text: "400 Bad Request"}
		case 2:
			return nil
		default:
			return &HTTPError{Status: http.StatusServiceUnavailable, Text: "503"}
		}
	}, func(d Delivery) { got = append(got, d) })
	if sent != 1 || err == nil {
		t.Fatalf("sent=%d err=%v", sent, err)
	}
	if box.Size() != 1 {
		t.Fatalf("queue %d, want the retriable payload left", box.Size())
	}
	if len(got) != 3 || !got[0].Dropped || got[0].Type != TypeUsage || got[1].Type != TypeActivity || got[1].Err != nil || got[2].Dropped {
		t.Fatalf("deliveries %+v", got)
	}
}

func TestSenderReportsStatus(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"bad_event"}`))
	}))
	defer srv.Close()
	err := NewSender(srv.URL, "tok").Send([]byte("{}"))
	if !Permanent(err) || !strings.Contains(err.Error(), "bad_event") {
		t.Fatalf("err = %v", err)
	}
	err = NewSender(srv.URL, "wrong").Send([]byte("{}"))
	if err == nil || Permanent(err) {
		t.Fatalf("401 must be kept for retry, err = %v", err)
	}
}

func TestTheQueueAnswersWhileItIsBeingSent(t *testing.T) {
	box, err := NewOutbox(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		payload, _ := MarshalType(TypeActivity, "id", "dev", time.Unix(int64(i), 0), map[string]int{"n": i})
		if err := box.Enqueue(int64(i+1), "id", payload); err != nil {
			t.Fatal(err)
		}
	}
	sending := make(chan struct{})
	release := make(chan struct{})
	open := sync.OnceFunc(func() { close(release) })
	defer open()
	done := make(chan int, 1)
	go func() {
		first := true
		sent, _ := box.Flush(func([]byte) error {
			if first {
				first = false
				close(sending)
				<-release
			}
			return nil
		}, func(Delivery) { _ = box.Size() })
		done <- sent
	}()
	<-sending
	answered := make(chan int, 1)
	go func() {
		payload, _ := MarshalType(TypeUsage, "late", "dev", time.Unix(9, 0), map[string]int{"n": 9})
		_ = box.Enqueue(9, "late", payload)
		answered <- box.Size()
	}()
	select {
	case n := <-answered:
		if n != 3 {
			t.Fatalf("size %d while sending, want 3", n)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the queue does not answer while a payload is on its way")
	}
	open()
	select {
	case sent := <-done:
		if sent < 2 {
			t.Fatalf("sent %d", sent)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("a report that looks at the queue locks the send")
	}
}
