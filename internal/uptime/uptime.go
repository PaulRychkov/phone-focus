package uptime

import (
	"slices"
	"time"
)

const (
	Window = 24 * time.Hour
	Gap    = 20 * time.Minute
	near   = 5 * time.Minute
)

const (
	WhyPhoneOff = "телефон был выключен"
	WhyButton   = "выключили кнопкой"
	WhySwiped   = "смахнули из недавних"
	WhyCrashed  = "Focus упал"
	WhyHeld     = "телефон не давал работать"
)

type Exit struct {
	At      time.Time
	Swiped  bool
	Crashed bool
}

type Stop struct {
	From int64  `json:"from"`
	To   int64  `json:"to"`
	Why  string `json:"why"`
}

type Day struct {
	Since  int64  `json:"since"`
	Until  int64  `json:"until"`
	Worked int64  `json:"worked_ms"`
	Stops  []Stop `json:"stops"`
}

type Records struct {
	Beats []time.Time
	Offs  []time.Time
	Exits []Exit
	Boot  time.Time
}

func Summarize(r Records, now time.Time) Day {
	beats := slices.Clone(r.Beats)
	slices.SortFunc(beats, time.Time.Compare)
	beats = slices.DeleteFunc(beats, func(t time.Time) bool { return t.After(now) })
	if len(beats) == 0 {
		return Day{Stops: []Stop{}}
	}
	since := now.Add(-Window)
	if beats[0].After(since) {
		since = beats[0]
	}
	day := Day{Since: since.UnixMilli(), Until: now.UnixMilli(), Stops: []Stop{}}
	for i, from := range beats {
		to := now
		if i+1 < len(beats) {
			to = beats[i+1]
		}
		start := from
		if start.Before(since) {
			start = since
		}
		if !to.After(start) {
			continue
		}
		if to.Sub(from) <= Gap {
			day.Worked += to.Sub(start).Milliseconds()
			continue
		}
		day.Stops = append(day.Stops, Stop{From: start.UnixMilli(), To: to.UnixMilli(), Why: r.why(from, to)})
	}
	return day
}

func (r Records) why(from, to time.Time) string {
	if !r.Boot.IsZero() && r.Boot.After(from) && !r.Boot.After(to) {
		return WhyPhoneOff
	}
	inside := func(t time.Time) bool { return !t.Before(from.Add(-near)) && !t.After(to) }
	if slices.ContainsFunc(r.Offs, inside) {
		return WhyButton
	}
	why := WhyHeld
	for _, exit := range r.Exits {
		if !inside(exit.At) {
			continue
		}
		if exit.Swiped {
			return WhySwiped
		}
		if exit.Crashed {
			why = WhyCrashed
		}
	}
	return why
}
