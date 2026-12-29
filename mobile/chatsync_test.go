package focus

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func TestChatSyncReportsWhatTheChatCouldRead(t *testing.T) {
	var mu sync.Mutex
	var got []map[string]any
	var auth string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var env map[string]any
		_ = json.NewDecoder(r.Body).Decode(&env)
		mu.Lock()
		defer mu.Unlock()
		got, auth = append(got, env), r.Header.Get("Authorization")
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	if err := Configure(server.URL, "secret", "PKX110", 7, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	if err := ChatSync("1.0.3", "ok", "ask", "", at.UnixMilli()); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(got) != 1 || got[0]["type"] != "phone.chat.sync" || got[0]["subject"] != "PKX110" || auth != "Bearer secret" {
		t.Fatalf("sent %v with %q", got, auth)
	}
	data := got[0]["data"].(map[string]any)
	if data["chat_id"] != float64(7) || data["health"] != "ok" || data["usage"] != "ask" || data["app_version"] != "1.0.3" || data["sent_at"] != "2026-12-28T10:00:00Z" {
		t.Fatalf("data %v", data)
	}
}
