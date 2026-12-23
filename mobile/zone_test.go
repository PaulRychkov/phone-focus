package focus

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/PaulRychkov/phone-focus/internal/background"
)

func TestTimeZoneComesFromThePhone(t *testing.T) {
	defer zone.Store(nil)
	stopped := time.Date(2026, 12, 23, 14, 20, 0, 0, time.UTC)
	facts, _ := json.Marshal(background.Facts{
		Now:            stopped.Add(time.Hour).UnixMilli(),
		SettingsSeenAt: stopped.Add(-time.Hour).UnixMilli(),
		StoppedAt:      stopped.UnixMilli(),
	})
	for _, tt := range []struct {
		name   string
		offset int64
		want   string
	}{
		{"Asia/Qyzylorda", 5 * 3600, "23.12 19:20"},
		{"Pacific/Kiritimati", 14 * 3600, "24.12 04:20"},
		{"No/Such_Zone", 3 * 3600, "23.12 17:20"},
		{"Asia/Qyzylorda", 6 * 3600, "23.12 20:20"},
	} {
		SetTimeZone(tt.name, tt.offset)
		if got := JudgeBackground(string(facts)); !strings.Contains(got, tt.want) {
			t.Errorf("%s %+d: %s", tt.name, tt.offset, got)
		}
	}
}
