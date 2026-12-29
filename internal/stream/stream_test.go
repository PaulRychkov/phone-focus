package stream

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func describe(pkg string) (string, string) {
	if pkg == "com.google.android.youtube" {
		return "YouTube", "video"
	}
	return pkg, "other"
}

func TestFromUsageMapsKindsAndSkipsOldEvents(t *testing.T) {
	raw := strings.Join([]string{
		"1000\t1\tcom.google.android.youtube\tWatchActivity",
		"2000\t15\tandroid",
		"3000\t18\tandroid",
		"4000\t2\tcom.google.android.youtube\tWatchActivity",
		"5000\t7\tcom.google.android.youtube",
		"6000\t16\tandroid",
		"garbage",
	}, "\n")
	got := FromUsage(raw, 1000, describe)
	kinds := []string{}
	for _, ev := range got {
		kinds = append(kinds, ev.Kind)
	}
	want := []string{KindScreenOn, KindUnlocked, KindAppPaused, KindScreenOff}
	if strings.Join(kinds, ",") != strings.Join(want, ",") {
		t.Fatalf("kinds = %v, want %v", kinds, want)
	}
	if got[0].Package != "" {
		t.Fatalf("screen event must not carry a package, got %q", got[0].Package)
	}
	paused := got[2]
	if paused.Package != "com.google.android.youtube" || paused.Label != "YouTube" || paused.Category != "video" || paused.Class != "WatchActivity" {
		t.Fatalf("unexpected app event %+v", paused)
	}
	if paused.T != "1970-01-01T00:00:04.000Z" {
		t.Fatalf("unexpected time %q", paused.T)
	}
}

func TestParseMedia(t *testing.T) {
	ev, ok := ParseMedia(`{"t_ms":1765260000000,"package":"com.google.android.youtube","state":"playing","title":" Video ","artist":"Channel","duration_ms":60000,"position_ms":1000}`, describe)
	if !ok {
		t.Fatal("media line rejected")
	}
	if ev.Kind != KindMedia || ev.Title != "Video" || ev.Artist != "Channel" || ev.Label != "YouTube" || ev.DurationMs != 60000 {
		t.Fatalf("unexpected media event %+v", ev)
	}
	named, ok := ParseMedia(`{"t_ms":5,"package":"com.example.player","label":"Player","state":"paused","title":"Song"}`, describe)
	if !ok || named.Label != "Player" || named.Category != "other" {
		t.Fatalf("label from the media line must win: %+v", named)
	}
	if _, ok := ParseMedia(`{"t_ms":0,"package":"x","state":"playing"}`, describe); ok {
		t.Fatal("zero time must be rejected")
	}
	if _, ok := ParseMedia(`not json`, describe); ok {
		t.Fatal("broken line must be rejected")
	}
}

func TestBatchesSplitAndSort(t *testing.T) {
	var events []Event
	for i := MaxBatchEvents*2 + 10; i > 0; i-- {
		ms := int64(i * 1000)
		events = append(events, Event{Millis: ms, T: FormatMillis(ms), Kind: KindScreenOn})
	}
	batches := Batches(events, "PKX110", 42, "Asia/Qyzylorda")
	if len(batches) != 3 {
		t.Fatalf("batches = %d, want 3", len(batches))
	}
	if len(batches[0].Events) != MaxBatchEvents || len(batches[2].Events) != 10 {
		t.Fatalf("unexpected sizes %d/%d", len(batches[0].Events), len(batches[2].Events))
	}
	if batches[0].Events[0].Millis != 1000 || batches[0].From != FormatMillis(1000) {
		t.Fatalf("events are not sorted: first %d", batches[0].Events[0].Millis)
	}
	if batches[1].DeviceID != "PKX110" || batches[1].ChatID != 42 || batches[1].Timezone != "Asia/Qyzylorda" {
		t.Fatalf("unexpected batch header %+v", batches[1])
	}
	if Batches(nil, "d", 1, "") != nil {
		t.Fatal("no events must give no batches")
	}
}

func TestLatestIgnoresMedia(t *testing.T) {
	events := []Event{{Millis: 5, Kind: KindScreenOn}, {Millis: 9, Kind: KindMedia}, {Millis: 3, Kind: KindAppResumed}}
	if got := Latest(events, 4); got != 5 {
		t.Fatalf("latest = %d, want 5", got)
	}
}

func TestParseHealthSleepWithStages(t *testing.T) {
	line := `{"kind":"sleep","id":"rec-1","start_ms":1765314000000,"end_ms":1765339200000,"modified_ms":1765340000000,"package":"com.mi.health","stages":[{"start_ms":1765314000000,"end_ms":1765320000000,"stage":"light"},{"start_ms":1765320000000,"end_ms":1765325000000,"stage":"deep"},{"start_ms":5,"end_ms":1,"stage":"rem"}]}`
	ev, ok := ParseHealth(line, func(string) (string, string) { return "Mi Fitness", "health" })
	if !ok {
		t.Fatal("sleep line not parsed")
	}
	if ev.Kind != KindSleep || ev.RecordID != "rec-1" || ev.Label != "Mi Fitness" || ev.DurationMs != 25200000 {
		t.Fatalf("sleep event %+v", ev)
	}
	if ev.T != FormatMillis(1765314000000) || ev.End != FormatMillis(1765339200000) {
		t.Fatalf("sleep bounds %s %s", ev.T, ev.End)
	}
	if len(ev.Stages) != 2 || ev.Stages[1].Stage != "deep" {
		t.Fatalf("stages %+v", ev.Stages)
	}
}

func TestParseHealthBodyFigure(t *testing.T) {
	line := `{"kind":"body","id":"w-1","start_ms":1765314000000,"modified_ms":1765340000000,"package":"com.mi.health","label":"Mi Fitness","measure":"weight","value":69.1}`
	ev, ok := ParseHealth(line, nil)
	if !ok {
		t.Fatal("body line not parsed")
	}
	want := Event{Millis: 1765314000000, T: FormatMillis(1765314000000), Kind: KindBody, Package: "com.mi.health", Label: "Mi Fitness", Title: "weight", Value: 69.1, RecordID: "w-1", ModifiedMs: 1765340000000}
	if !reflect.DeepEqual(ev, want) {
		t.Fatalf("body event %+v, want %+v", ev, want)
	}
}

func TestParseHealthRejectsBrokenRecords(t *testing.T) {
	for _, line := range []string{
		`{"kind":"steps","id":"x","start_ms":1,"end_ms":2}`,
		`{"kind":"workout","start_ms":1,"end_ms":2}`,
		`{"kind":"workout","id":"x","start_ms":5,"end_ms":2}`,
		`{"kind":"body","id":"x","start_ms":5,"measure":"weight"}`,
		`{"kind":"body","id":"x","start_ms":5,"value":70}`,
		`not json`,
	} {
		if _, ok := ParseHealth(line, nil); ok {
			t.Fatalf("parsed %s", line)
		}
	}
}

func TestLatestIgnoresHealth(t *testing.T) {
	events := []Event{{Millis: 10, Kind: KindAppResumed}, {Millis: 99, Kind: KindSleep}, {Millis: 98, Kind: KindWorkout}, {Millis: 97, Kind: KindBody}}
	if got := Latest(events, 0); got != 10 {
		t.Fatalf("cursor %d, want 10", got)
	}
}

func TestParseHealthWorkoutCarriesPulseAndCalories(t *testing.T) {
	line := `{"kind":"workout","id":"w-1","start_ms":1765314000000,"end_ms":1765318200000,"modified_ms":1765340000000,"package":"com.xiaomi.wearable","exercise":"strength_training","hr_avg":121,"hr_min":80,"hr_max":164,"kcal":412,"active_kcal":350}`
	ev, ok := ParseHealth(line, nil)
	if !ok {
		t.Fatal("workout line not parsed")
	}
	want := Measured{HeartAvg: 121, HeartMin: 80, HeartMax: 164, Kcal: 412, ActiveKcal: 350}
	if ev.Measured != want {
		t.Fatalf("measured %+v", ev.Measured)
	}
	data, err := json.Marshal(ev)
	if err != nil || !strings.Contains(string(data), `"hr_avg":121`) || !strings.Contains(string(data), `"active_kcal":350`) {
		t.Fatalf("sent as %s %v", data, err)
	}
}
