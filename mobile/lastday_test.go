package focus

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/PaulRychkov/phone-focus/internal/uptime"
)

func TestLastDayReadsCyclesAndExitsFromTheWorkLog(t *testing.T) {
	if err := Configure("", "", "PKX110", 1, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	Log("info", "cycle", "замер (service)")
	Log("warn", "exit", "приложение остановлено")
	later := start.Add(3 * time.Hour)
	swiped := `[{"at":"` + start.Add(time.Minute).UTC().Format(time.RFC3339) + `","reason":"остановлено системой","code":40}]`
	var day uptime.Day
	if err := json.Unmarshal([]byte(LastDay(later.UnixMilli(), 0, swiped)), &day); err != nil {
		t.Fatal(err)
	}
	if len(day.Stops) != 1 || day.Stops[0].Why != uptime.WhySwiped || day.Until != later.UnixMilli() {
		t.Fatalf("%+v", day)
	}
}
