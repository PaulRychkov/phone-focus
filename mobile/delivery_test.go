package focus

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type bot struct {
	mu     sync.Mutex
	fail   int
	ids    []string
	events []string
	seen   map[string]bool
}

func (b *bot) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var env struct {
		ID   string `json:"id"`
		Type string `json:"type"`
		Data struct {
			Events []struct {
				T       string `json:"t"`
				Kind    string `json:"kind"`
				Package string `json:"package"`
			} `json:"events"`
		} `json:"data"`
	}
	_ = json.NewDecoder(r.Body).Decode(&env)
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.fail > 0 {
		b.fail--
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	if b.seen == nil {
		b.seen = map[string]bool{}
	}
	if !b.seen[env.ID] {
		b.seen[env.ID] = true
		b.ids = append(b.ids, env.ID)
		for _, e := range env.Data.Events {
			b.events = append(b.events, e.T+" "+e.Kind+" "+e.Package)
		}
	}
	w.WriteHeader(http.StatusAccepted)
}

func (b *bot) taken() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return append([]string(nil), b.events...)
}

func hurry(t *testing.T) {
	was := retryPauses
	retryPauses = []time.Duration{20 * time.Millisecond, 40 * time.Millisecond, 80 * time.Millisecond}
	t.Cleanup(func() {
		stopRetry()
		retryPauses = was
	})
}

func journal(from time.Time, every time.Duration, until time.Time) (string, int) {
	var raw strings.Builder
	n := 0
	for at := from; at.Before(until); at = at.Add(every) {
		kind := 1 + n%2
		fmt.Fprintf(&raw, "%d\t%d\tcom.example.app%d\tMain\n", at.UnixMilli(), kind, (n/2)%3)
		n++
	}
	return raw.String(), n
}

func settled(t *testing.T) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for Pending() > 0 {
		if time.Now().After(deadline) {
			t.Fatalf("queue still holds %d after the retries", Pending())
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestAFailedSendIsRepeatedByItselfAndArrivesOnce(t *testing.T) {
	hurry(t)
	server := &bot{fail: 3}
	srv := httptest.NewServer(server)
	defer srv.Close()
	if err := Configure(srv.URL, "tok", "PKX110", 7, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	start := time.UnixMilli(1_800_000_000_000)
	raw, n := journal(start, time.Second, start.Add(20*time.Minute))
	if _, err := Collect(raw, "", "Asia/Qyzylorda", start.Add(time.Hour).UnixMilli()); err != nil {
		t.Fatal(err)
	}
	if err := Flush(); err == nil {
		t.Fatal("the first send must fail")
	}
	settled(t)
	if got := server.taken(); len(got) != n {
		t.Fatalf("bot has %d events, journal has %d", len(got), n)
	}
	server.mu.Lock()
	defer server.mu.Unlock()
	if len(server.ids) != 3 {
		t.Fatalf("%d batches for %d events", len(server.ids), n)
	}
}

func TestEverythingDuringAStopArrivesOnTheNextStart(t *testing.T) {
	for _, gap := range []time.Duration{6 * time.Hour, 48 * time.Hour, 6*24*time.Hour + 23*time.Hour} {
		t.Run(gap.String(), func(t *testing.T) {
			hurry(t)
			server := &bot{}
			srv := httptest.NewServer(server)
			defer srv.Close()
			dir := t.TempDir()
			if err := Configure(srv.URL, "", "PKX110", 7, dir); err != nil {
				t.Fatal(err)
			}
			stopped := time.UnixMilli(1_800_000_000_000)
			before, seen := journal(stopped.Add(-10*time.Minute), time.Minute, stopped)
			if _, err := Collect(before, "", "Asia/Qyzylorda", stopped.UnixMilli()); err != nil {
				t.Fatal(err)
			}
			if err := Flush(); err != nil {
				t.Fatal(err)
			}
			back := stopped.Add(gap)
			since := EventsSince(back.UnixMilli())
			if since != ActivityCursor() {
				t.Fatalf("reading starts at %d, the last sent event is %d", since, ActivityCursor())
			}
			during, missed := journal(stopped, 30*time.Second, back)
			if _, err := Collect(during, "", "Asia/Qyzylorda", back.UnixMilli()); err != nil {
				t.Fatal(err)
			}
			if err := Flush(); err != nil {
				t.Fatal(err)
			}
			settled(t)
			got := server.taken()
			if len(got) != seen+missed {
				t.Fatalf("bot has %d events, %d happened before the stop and %d during it", len(got), seen, missed)
			}
			unique := map[string]bool{}
			for _, e := range got {
				unique[e] = true
			}
			if len(unique) != len(got) {
				t.Fatalf("%d duplicates", len(got)-len(unique))
			}
		})
	}
}

func TestAStopLongerThanAWeekReadsAWeek(t *testing.T) {
	if err := Configure("", "", "PKX110", 7, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	now := int64(1_800_000_000_000)
	if since := EventsSince(now); since != now-7*24*3600*1000 {
		t.Fatalf("since = %d", since)
	}
}

func TestExitMeaningForTheApp(t *testing.T) {
	if got := ExitMeaning("o-kill(40)"); got != `{"kind":"o-kill","code":40,"text":"смахнули из недавних"}` {
		t.Fatalf("got %s", got)
	}
	if got := ExitMeaning("remove task"); got != "" {
		t.Fatalf("got %s", got)
	}
}

func TestQueueDoesNotSendByItself(t *testing.T) {
	server := &bot{}
	srv := httptest.NewServer(server)
	defer srv.Close()
	if err := Configure(srv.URL, "", "PKX110", 7, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if err := Queue("1000\t1\tcom.x\tA\n", "", 600, 3000); err != nil {
		t.Fatal(err)
	}
	if Pending() != 1 || len(server.ids) != 0 {
		t.Fatalf("pending %d, requests %d", Pending(), len(server.ids))
	}
	if err := SendQueued(); err != nil {
		t.Fatal(err)
	}
	if Pending() != 0 || len(server.ids) != 1 {
		t.Fatalf("pending %d, requests %d", Pending(), len(server.ids))
	}
}
