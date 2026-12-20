package focus

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestCollectQueuesUsageAndMediaOnce(t *testing.T) {
	dir := t.TempDir()
	if err := Configure("", "", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	if err := RecordMedia(`{"t_ms":1500,"package":"com.google.android.youtube","state":"playing","title":"Talk"}`); err != nil {
		t.Fatal(err)
	}
	raw := "1000\t1\tcom.google.android.youtube\tWatch\n2000\t2\tcom.google.android.youtube\tWatch\n"
	info := `{"com.google.android.youtube":{"label":"YouTube","category":"video"}}`

	n, err := Collect(raw, info, "Asia/Qyzylorda", 3000)
	if err != nil {
		t.Fatal(err)
	}
	if n != 3 {
		t.Fatalf("collected %d events, want 3", n)
	}
	if ActivityCursor() != 2000 {
		t.Fatalf("cursor = %d, want 2000", ActivityCursor())
	}
	files, _ := filepath.Glob(filepath.Join(dir, "outbox", "*.json"))
	if len(files) != 1 {
		t.Fatalf("outbox has %d files, want 1", len(files))
	}
	payload, _ := os.ReadFile(files[0])
	var env struct {
		Type string `json:"type"`
		Data struct {
			ChatID   int64 `json:"chat_id"`
			Timezone string
			Events   []struct {
				Kind  string `json:"kind"`
				Label string `json:"label"`
				Title string `json:"title"`
			} `json:"events"`
		} `json:"data"`
	}
	if err := json.Unmarshal(payload, &env); err != nil {
		t.Fatal(err)
	}
	if env.Type != "phone.activity.events" || env.Data.ChatID != 7 || env.Data.Timezone != "Asia/Qyzylorda" {
		t.Fatalf("unexpected envelope %+v", env)
	}
	kinds := []string{}
	for _, e := range env.Data.Events {
		kinds = append(kinds, e.Kind+":"+e.Label+":"+e.Title)
	}
	if got := strings.Join(kinds, ","); got != "app_resumed:YouTube:,media:YouTube:Talk,app_paused:YouTube:" {
		t.Fatalf("events = %s", got)
	}

	n, err = Collect(raw, info, "Asia/Qyzylorda", 4000)
	if err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatalf("second collect queued %d events, want 0", n)
	}
	if err := Configure("", "", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	if ActivityCursor() != 2000 {
		t.Fatalf("cursor lost after restart: %d", ActivityCursor())
	}
}

func TestSnapshotCarriesHealthStatus(t *testing.T) {
	dir := t.TempDir()
	if err := Configure("", "", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	if err := SetHealthStatus("{not json"); err == nil {
		t.Fatal("a broken status is rejected")
	}
	if err := SetHealthStatus(`{"state":"available","sleep":true,"exercise":false,"background":false,"sleep_read":0}`); err != nil {
		t.Fatal(err)
	}
	raw := "1000\t1\tcom.google.android.youtube\tWatch\n2000\t2\tcom.google.android.youtube\tWatch\n"
	if err := Push(raw, "", 600, 3000); err != nil {
		t.Fatal(err)
	}
	var snap struct {
		Health struct {
			State      string `json:"state"`
			Sleep      bool   `json:"sleep"`
			Background bool   `json:"background"`
		} `json:"health"`
	}
	if err := json.Unmarshal([]byte(LastSnapshot()), &snap); err != nil {
		t.Fatal(err)
	}
	if snap.Health.State != "available" || !snap.Health.Sleep || snap.Health.Background {
		t.Fatalf("health status in the snapshot = %+v", snap.Health)
	}
	files, _ := filepath.Glob(filepath.Join(dir, "outbox", "*.json"))
	if len(files) != 1 {
		t.Fatalf("outbox has %d files, want 1", len(files))
	}
	payload, _ := os.ReadFile(files[0])
	if !strings.Contains(string(payload), `"health":{"state":"available"`) {
		t.Fatalf("the sent snapshot carries the health status: %s", payload)
	}
}

func TestCollectQueuesHealthRecordsOnce(t *testing.T) {
	dir := t.TempDir()
	if err := Configure("", "", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	if err := RecordHealth(`{"kind":"workout","id":"w-1","start_ms":1765346400000,"end_ms":1765350600000,"modified_ms":1765351000000,"package":"com.mi.health","label":"Mi Fitness","exercise":"strength_training"}`); err != nil {
		t.Fatal(err)
	}
	if err := RecordHealth(`{"kind":"workout","id":"","start_ms":1,"end_ms":2}`); err == nil {
		t.Fatal("a record without id was accepted")
	}
	n, err := Collect("", `{}`, "Asia/Qyzylorda", 1765352000000)
	if err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("collected %d events, want 1", n)
	}
	if ActivityCursor() != 0 {
		t.Fatalf("a workout moved the usage cursor to %d", ActivityCursor())
	}
	files, _ := filepath.Glob(filepath.Join(dir, "outbox", "*.json"))
	if len(files) != 1 {
		t.Fatalf("outbox has %d files, want 1", len(files))
	}
	payload, _ := os.ReadFile(files[0])
	for _, want := range []string{`"kind":"workout"`, `"record_id":"w-1"`, `"exercise":"strength_training"`, `"end":"2025-12-10T07:10:00.000Z"`, `"label":"Mi Fitness"`} {
		if !strings.Contains(string(payload), want) {
			t.Fatalf("payload misses %s: %s", want, payload)
		}
	}
	if n, err := Collect("", `{}`, "Asia/Qyzylorda", 1765352600000); err != nil || n != 0 {
		t.Fatalf("second collect sent %d events again (err %v)", n, err)
	}
}

func TestFlushAndHeartbeatReachBotAndLog(t *testing.T) {
	var types []string
	var beat map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var env struct {
			Type string          `json:"type"`
			Data json.RawMessage `json:"data"`
		}
		_ = json.NewDecoder(r.Body).Decode(&env)
		types = append(types, env.Type)
		if env.Type == "phone.app.heartbeat" {
			_ = json.Unmarshal(env.Data, &beat)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	dir := t.TempDir()
	if err := Configure(srv.URL, "tok", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	raw := "1000\t1\tcom.google.android.youtube\tWatch\n2000\t2\tcom.google.android.youtube\tWatch\n"
	if _, err := Collect(raw, "", "Asia/Qyzylorda", 3000); err != nil {
		t.Fatal(err)
	}
	if err := Push(raw, "", 600, 3000); err != nil {
		t.Fatal(err)
	}
	if Pending() != 0 {
		t.Fatalf("queue left %d", Pending())
	}
	if err := Heartbeat(`{"app_version":"1.0.12","trigger":"alarm","checks":[{"id":"usage","state":"ok"}]}`, 4000); err != nil {
		t.Fatal(err)
	}
	if strings.Join(types, ",") != "phone.activity.events,phone.usage.snapshot,phone.app.heartbeat" {
		t.Fatalf("types %v", types)
	}
	if beat["app_version"] != "1.0.12" || beat["chat_id"] != float64(7) || beat["pending"] != float64(0) {
		t.Fatalf("heartbeat %v", beat)
	}
	delivered, _ := beat["delivered"].(map[string]any)
	collected, _ := beat["collected"].(map[string]any)
	if delivered["phone.activity.events"] == nil || delivered["phone.usage.snapshot"] == nil || collected["events"] == nil {
		t.Fatalf("delivered %v collected %v", delivered, collected)
	}
	var status map[string]any
	_ = json.Unmarshal([]byte(DeliveryStatus()), &status)
	if status["last_heartbeat_at"] != float64(4000) || status["configured"] != true {
		t.Fatalf("status %v", status)
	}
	Log("warn", "perm", "потерян доступ к истории использования")
	var entries []struct {
		Level, Area, Msg string
	}
	if err := json.Unmarshal([]byte(LogTail(50, "")), &entries); err != nil {
		t.Fatal(err)
	}
	joined := ""
	for _, e := range entries {
		joined += e.Area + ":" + e.Msg + "\n"
	}
	for _, want := range []string{"collect:лента: событий 2", "send:отправлено 2", "perm:потерян доступ"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("log misses %q:\n%s", want, joined)
		}
	}
	if warn := LogTail(50, "warn"); strings.Contains(warn, "отправлено") {
		t.Fatalf("warn filter kept info: %s", warn)
	}
	if !strings.Contains(LogText(), "потерян доступ") {
		t.Fatal("log text misses the entry")
	}
}

func TestRejectedPayloadIsDroppedAndLogged(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":{"code":"bad_event"}}`))
	}))
	defer srv.Close()
	dir := t.TempDir()
	if err := Configure(srv.URL, "", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	raw := "1000\t1\tcom.google.android.youtube\tWatch\n"
	if err := Push(raw, "", 600, 3000); err == nil {
		t.Fatal("a rejected payload must be reported")
	}
	if Pending() != 0 {
		t.Fatalf("rejected payload still blocks the queue: %d", Pending())
	}
	if !strings.Contains(LogTail(10, "error"), "пакет удалён") {
		t.Fatalf("no drop in the log: %s", LogTail(10, ""))
	}
}

func TestNoChatIDKeepsQueue(t *testing.T) {
	dir := t.TempDir()
	if err := Configure("http://127.0.0.1:1", "", "PKX110", 0, dir); err != nil {
		t.Fatal(err)
	}
	if err := Push("1000\t1\tcom.x\tA\n", "", 600, 3000); err != nil {
		t.Fatal(err)
	}
	if Pending() != 1 || !strings.Contains(Summary(), "chat_id не задан") {
		t.Fatalf("pending %d summary %q", Pending(), Summary())
	}
}

func TestStatusIsReadWhileTheQueueIsBeingSent(t *testing.T) {
	inside := make(chan struct{}, 64)
	release := make(chan struct{})
	open := sync.OnceFunc(func() { close(release) })
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		inside <- struct{}{}
		<-release
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()
	defer open()
	dir := t.TempDir()
	if err := Configure(srv.URL, "tok", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		raw := fmt.Sprintf("%d\t1\tcom.x%d\tA\n", 1000+i, i)
		if _, err := Collect(raw, "", "Asia/Qyzylorda", int64(3000+i)); err != nil {
			t.Fatal(err)
		}
	}
	flushed := make(chan error, 1)
	go func() { flushed <- Flush() }()
	<-inside

	read := make(chan struct{})
	go func() {
		_ = Pending()
		_ = DeliveryStatus()
		_ = Summary()
		_ = LogTail(10, "")
		_ = Configure(srv.URL, "tok", "PKX110", 7, dir)
		close(read)
	}()
	select {
	case <-read:
	case <-time.After(2 * time.Second):
		t.Fatal("status reads wait for the send to finish")
	}
	open()
	select {
	case err := <-flushed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the send never finished: the queue and the status are locked against each other")
	}
	if Pending() != 0 {
		t.Fatalf("queue left %d", Pending())
	}
}

func TestConfiguringAgainKeepsTheQueueAndState(t *testing.T) {
	dir := t.TempDir()
	if err := Configure("", "", "PKX110", 7, dir); err != nil {
		t.Fatal(err)
	}
	if _, err := Collect("1000\t1\tcom.x\tA\n", "", "Asia/Qyzylorda", 3000); err != nil {
		t.Fatal(err)
	}
	before := outbox
	if err := Configure("http://example.invalid", "tok", "PKX110", 8, dir); err != nil {
		t.Fatal(err)
	}
	if outbox != before {
		t.Fatal("a second configure replaced the queue that a send may be using")
	}
	if ActivityCursor() != 1000 || Pending() != 1 {
		t.Fatalf("cursor %d pending %d", ActivityCursor(), Pending())
	}
	if !strings.Contains(LogTail(10, ""), "chat_id 8") {
		t.Fatalf("settings change is not logged: %s", LogTail(10, ""))
	}
}
