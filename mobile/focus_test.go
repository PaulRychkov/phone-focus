package focus

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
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
