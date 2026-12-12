package publish

import (
	"net/http"
	"net/http/httptest"
	"strings"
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
