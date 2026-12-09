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
