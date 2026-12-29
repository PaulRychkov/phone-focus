package focus

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/PaulRychkov/phone-focus/internal/exits"
	"github.com/PaulRychkov/phone-focus/internal/uptime"
)

var crashReasons = map[string]bool{"сбой": true, "сбой в нативном коде": true, "не отвечало": true}

func LastDay(nowMillis, bootMillis int64, exitsJSON string) string {
	mu.Lock()
	log := work
	mu.Unlock()
	entries, err := log.Tail(0, "")
	if err != nil {
		return "{}"
	}
	records := uptime.Records{}
	if bootMillis > 0 {
		records.Boot = time.UnixMilli(bootMillis)
	}
	for _, entry := range entries {
		switch {
		case entry.Area == "cycle":
			records.Beats = append(records.Beats, entry.T)
		case entry.Area == "service" && strings.HasPrefix(entry.Msg, "сбор выключен"):
			records.Offs = append(records.Offs, entry.T)
		}
	}
	var seen []struct {
		At     time.Time `json:"at"`
		Reason string    `json:"reason"`
		Code   int       `json:"code"`
	}
	if json.Unmarshal([]byte(exitsJSON), &seen) == nil {
		for _, one := range seen {
			records.Exits = append(records.Exits, uptime.Exit{At: one.At, Swiped: one.Code == exits.SwipeFromRecents, Crashed: crashReasons[one.Reason]})
		}
	}
	data, err := json.Marshal(uptime.Summarize(records, time.UnixMilli(nowMillis)))
	if err != nil {
		return "{}"
	}
	return string(data)
}
