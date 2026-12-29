package stream

import (
	"encoding/json"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	KindAppResumed = "app_resumed"
	KindAppPaused  = "app_paused"
	KindAppStopped = "app_stopped"
	KindScreenOn   = "screen_on"
	KindScreenOff  = "screen_off"
	KindLocked     = "locked"
	KindUnlocked   = "unlocked"
	KindShutdown   = "shutdown"
	KindStartup    = "startup"
	KindMedia      = "media"
	KindSleep      = "sleep"
	KindWorkout    = "workout"
	KindBody       = "body"

	MaxBatchEvents = 500
)

var usageKinds = map[int]string{
	1:  KindAppResumed,
	2:  KindAppPaused,
	23: KindAppStopped,
	15: KindScreenOn,
	16: KindScreenOff,
	17: KindLocked,
	18: KindUnlocked,
	26: KindShutdown,
	27: KindStartup,
}

type Event struct {
	Millis     int64   `json:"-"`
	T          string  `json:"t"`
	Kind       string  `json:"kind"`
	Package    string  `json:"package,omitempty"`
	Label      string  `json:"label,omitempty"`
	Category   string  `json:"category,omitempty"`
	Class      string  `json:"class,omitempty"`
	State      string  `json:"state,omitempty"`
	Title      string  `json:"title,omitempty"`
	Artist     string  `json:"artist,omitempty"`
	Album      string  `json:"album,omitempty"`
	DurationMs int64   `json:"duration_ms,omitempty"`
	PositionMs int64   `json:"position_ms,omitempty"`
	End        string  `json:"end,omitempty"`
	RecordID   string  `json:"record_id,omitempty"`
	ModifiedMs int64   `json:"modified_ms,omitempty"`
	Exercise   string  `json:"exercise,omitempty"`
	Stages     []Stage `json:"stages,omitempty"`
	Value      float64 `json:"value,omitempty"`
	Measured
}

type Measured struct {
	HeartAvg   int `json:"hr_avg,omitempty"`
	HeartMin   int `json:"hr_min,omitempty"`
	HeartMax   int `json:"hr_max,omitempty"`
	Kcal       int `json:"kcal,omitempty"`
	ActiveKcal int `json:"active_kcal,omitempty"`
}

type Stage struct {
	Start string `json:"start"`
	End   string `json:"end"`
	Stage string `json:"stage"`
}

type Batch struct {
	DeviceID string  `json:"device_id"`
	ChatID   int64   `json:"chat_id"`
	Timezone string  `json:"timezone,omitempty"`
	From     string  `json:"from"`
	To       string  `json:"to"`
	Events   []Event `json:"events"`
}

type Describer func(pkg string) (label string, category string)

func FormatMillis(ms int64) string {
	return time.UnixMilli(ms).UTC().Format("2006-01-02T15:04:05.000Z07:00")
}

func FromUsage(raw string, after int64, describe Describer) []Event {
	var out []Event
	for _, line := range strings.Split(raw, "\n") {
		parts := strings.Split(strings.TrimRight(line, "\r"), "\t")
		if len(parts) < 2 {
			continue
		}
		ms, err := strconv.ParseInt(strings.TrimSpace(parts[0]), 10, 64)
		if err != nil || ms <= after {
			continue
		}
		code, err := strconv.Atoi(strings.TrimSpace(parts[1]))
		if err != nil {
			continue
		}
		kind, ok := usageKinds[code]
		if !ok {
			continue
		}
		ev := Event{Millis: ms, T: FormatMillis(ms), Kind: kind}
		if len(parts) > 2 && isAppKind(kind) {
			ev.Package = strings.TrimSpace(parts[2])
			if len(parts) > 3 {
				ev.Class = strings.TrimSpace(parts[3])
			}
			if ev.Package != "" && describe != nil {
				ev.Label, ev.Category = describe(ev.Package)
			}
		}
		out = append(out, ev)
	}
	return out
}

func isAppKind(kind string) bool {
	return kind == KindAppResumed || kind == KindAppPaused || kind == KindAppStopped
}

type mediaLine struct {
	Millis     int64  `json:"t_ms"`
	Package    string `json:"package"`
	Label      string `json:"label"`
	State      string `json:"state"`
	Title      string `json:"title"`
	Artist     string `json:"artist"`
	Album      string `json:"album"`
	DurationMs int64  `json:"duration_ms"`
	PositionMs int64  `json:"position_ms"`
}

func ParseMedia(line string, describe Describer) (Event, bool) {
	var m mediaLine
	if err := json.Unmarshal([]byte(strings.TrimSpace(line)), &m); err != nil {
		return Event{}, false
	}
	if m.Millis <= 0 || m.Package == "" || m.State == "" {
		return Event{}, false
	}
	ev := Event{
		Millis:     m.Millis,
		T:          FormatMillis(m.Millis),
		Kind:       KindMedia,
		Package:    m.Package,
		State:      m.State,
		Title:      strings.TrimSpace(m.Title),
		Artist:     strings.TrimSpace(m.Artist),
		Album:      strings.TrimSpace(m.Album),
		DurationMs: m.DurationMs,
		PositionMs: m.PositionMs,
	}
	if describe != nil {
		ev.Label, ev.Category = describe(m.Package)
	}
	if label := strings.TrimSpace(m.Label); label != "" {
		ev.Label = label
	}
	return ev, true
}

func Batches(events []Event, deviceID string, chatID int64, timezone string) []Batch {
	if len(events) == 0 {
		return nil
	}
	sorted := append([]Event(nil), events...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Millis < sorted[j].Millis })
	var out []Batch
	for start := 0; start < len(sorted); start += MaxBatchEvents {
		end := start + MaxBatchEvents
		if end > len(sorted) {
			end = len(sorted)
		}
		chunk := sorted[start:end]
		out = append(out, Batch{
			DeviceID: deviceID,
			ChatID:   chatID,
			Timezone: timezone,
			From:     chunk[0].T,
			To:       chunk[len(chunk)-1].T,
			Events:   chunk,
		})
	}
	return out
}

type healthLine struct {
	Kind       string  `json:"kind"`
	ID         string  `json:"id"`
	StartMs    int64   `json:"start_ms"`
	EndMs      int64   `json:"end_ms"`
	ModifiedMs int64   `json:"modified_ms"`
	Package    string  `json:"package"`
	Label      string  `json:"label"`
	Title      string  `json:"title"`
	Exercise   string  `json:"exercise"`
	Measure    string  `json:"measure"`
	Value      float64 `json:"value"`
	Stages     []struct {
		StartMs int64  `json:"start_ms"`
		EndMs   int64  `json:"end_ms"`
		Stage   string `json:"stage"`
	} `json:"stages"`
	Measured
}

func ParseHealth(line string, describe Describer) (Event, bool) {
	var h healthLine
	if err := json.Unmarshal([]byte(strings.TrimSpace(line)), &h); err != nil {
		return Event{}, false
	}
	ev := Event{
		Millis:     h.StartMs,
		T:          FormatMillis(h.StartMs),
		Kind:       h.Kind,
		Package:    strings.TrimSpace(h.Package),
		RecordID:   h.ID,
		ModifiedMs: h.ModifiedMs,
	}
	switch {
	case h.ID == "" || h.StartMs <= 0:
		return Event{}, false
	case h.Kind == KindBody:
		ev.Title, ev.Value = strings.TrimSpace(h.Measure), h.Value
		if ev.Title == "" || ev.Value <= 0 {
			return Event{}, false
		}
	case h.Kind != KindSleep && h.Kind != KindWorkout || h.EndMs < h.StartMs:
		return Event{}, false
	default:
		ev.Title, ev.Exercise = strings.TrimSpace(h.Title), strings.TrimSpace(h.Exercise)
		ev.DurationMs, ev.End = h.EndMs-h.StartMs, FormatMillis(h.EndMs)
		if h.Kind == KindWorkout {
			ev.Measured = h.Measured
		}
	}
	if ev.Package != "" && describe != nil {
		ev.Label, _ = describe(ev.Package)
	}
	if label := strings.TrimSpace(h.Label); label != "" {
		ev.Label = label
	}
	for _, s := range h.Stages {
		if s.EndMs < s.StartMs || s.StartMs <= 0 {
			continue
		}
		ev.Stages = append(ev.Stages, Stage{Start: FormatMillis(s.StartMs), End: FormatMillis(s.EndMs), Stage: s.Stage})
	}
	return ev, true
}

func Recorded(kind string) bool {
	switch kind {
	case KindMedia, KindSleep, KindWorkout, KindBody:
		return true
	}
	return false
}

func Latest(events []Event, current int64) int64 {
	for _, ev := range events {
		if !Recorded(ev.Kind) && ev.Millis > current {
			current = ev.Millis
		}
	}
	return current
}
