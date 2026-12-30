package bandsync

import "time"

const (
	TriggerScreenOff = "screen_off"
	TriggerCycle     = "cycle"

	WindowWake    = "wake"
	WindowDay     = "day"
	WindowEvening = "evening"

	Delivered = "delivered"
	Empty     = "empty"
	Blocked   = "blocked"
	Silent    = "silent"
)

const (
	perWindow    = 2
	perDay       = 12
	rhythm       = 2 * time.Hour
	idleStart    = 30 * time.Minute
	retryGap     = 45 * time.Minute
	recentlySeen = 30 * time.Minute
	lastCycle    = 15 * time.Minute
	lateWrite    = 15 * time.Minute
	dayOfSilence = 24 * time.Hour
)

type Attempt struct {
	At      int64  `json:"at"`
	Window  string `json:"window"`
	Result  string `json:"result"`
	Before  int64  `json:"before"`
	Refused bool   `json:"refused,omitempty"`
}

type Facts struct {
	Now      int64     `json:"now"`
	Trigger  string    `json:"trigger"`
	Woke     int64     `json:"woke"`
	Written  int64     `json:"written"`
	Seen     int64     `json:"seen"`
	Attempts []Attempt `json:"attempts"`
	Running  bool      `json:"running"`
	Option   bool      `json:"option"`
	Allowed  bool      `json:"allowed"`
	Present  bool      `json:"present"`
	InUse    bool      `json:"in_use"`
	Call     bool      `json:"call"`
	Saving   bool      `json:"saving"`
}

type Verdict struct {
	Try      bool      `json:"try"`
	Window   string    `json:"window"`
	Reason   string    `json:"reason"`
	Nudge    bool      `json:"nudge"`
	Last     string    `json:"last"`
	Attempts []Attempt `json:"attempts"`
}

type span struct {
	name  string
	open  time.Time
	close time.Time
	gap   time.Duration
}

func Outcome(before, written int64, seen, refused bool) string {
	switch {
	case written > before:
		return Delivered
	case seen:
		return Empty
	case refused:
		return Blocked
	default:
		return Silent
	}
}

func Judge(facts Facts, loc *time.Location) Verdict {
	if loc == nil {
		loc = time.UTC
	}
	attempts := settle(facts)
	facts.Attempts = attempts
	verdict := Verdict{Attempts: attempts, Last: describe(attempts, loc), Nudge: nudge(facts, loc)}
	now := time.UnixMilli(facts.Now).In(loc)
	current, ok := windowAt(facts, now, loc)
	if ok {
		verdict.Window = current.name
	}
	verdict.Reason = refusal(facts, current, ok, now, loc)
	verdict.Try = verdict.Reason == ""
	return verdict
}

func refusal(facts Facts, current span, inWindow bool, now time.Time, loc *time.Location) string {
	switch {
	case !facts.Running:
		return "off"
	case !facts.Option:
		return "option"
	case !facts.Allowed:
		return "permission"
	case !facts.Present:
		return "no_app"
	case !inWindow:
		return "no_window"
	case facts.Written >= current.open.UnixMilli():
		return "satisfied"
	case facts.InUse:
		return "in_use"
	case facts.Call:
		return "call"
	case facts.Saving:
		return "power_saving"
	case facts.Seen > 0 && facts.Now-facts.Seen < recentlySeen.Milliseconds():
		return "band_app_recent"
	}
	today, tries, latest := 0, 0, int64(0)
	for _, a := range facts.Attempts {
		if !sameDay(time.UnixMilli(a.At).In(loc), now) {
			continue
		}
		today++
		if a.Window == current.name && a.At >= current.open.UnixMilli() {
			tries++
		}
		latest = max(latest, a.At)
	}
	switch {
	case today >= perDay:
		return "day_limit"
	case tries >= perWindow:
		return "window_limit"
	case latest > 0 && facts.Now-latest < current.gap.Milliseconds():
		return "too_soon"
	case facts.Trigger != TriggerScreenOff && current.close.Sub(now) > lastCycle:
		return "waiting_screen_off"
	}
	return ""
}

func windowAt(facts Facts, now time.Time, loc *time.Location) (span, bool) {
	year, month, day := now.Date()
	at := func(hour, minute int) time.Time { return time.Date(year, month, day, hour, minute, 0, 0, loc) }
	wake := at(7, 0)
	if facts.Woke > 0 {
		woke := time.UnixMilli(facts.Woke).In(loc)
		if sameDay(woke, now) && !woke.Before(at(5, 0)) {
			wake = woke
		}
	}
	for _, w := range []span{
		{WindowEvening, at(21, 0), at(22, 0), retryGap},
		{WindowWake, wake, wake.Add(rhythm), retryGap},
		dayWindow(facts, wake, now),
	} {
		if !now.Before(w.open) && now.Before(w.close) {
			return w, true
		}
	}
	return span{}, false
}

func dayWindow(facts Facts, wake, now time.Time) span {
	if now.Before(wake) {
		return span{}
	}
	overdue := time.UnixMilli(facts.Written).Add(rhythm + idleStart)
	if overdue.Before(now) {
		overdue = now.Add(time.Minute)
	}
	return span{WindowDay, now.Add(-rhythm), overdue, rhythm}
}

func settle(facts Facts) []Attempt {
	out := make([]Attempt, 0, len(facts.Attempts))
	for _, a := range facts.Attempts {
		late := facts.Written > a.Before && facts.Written >= a.At && facts.Written-a.At <= lateWrite.Milliseconds()
		if a.Result != "" && a.Result != Delivered && late {
			a.Result = Delivered
		}
		out = append(out, a)
	}
	return out
}

func nudge(facts Facts, loc *time.Location) bool {
	if !facts.Running || !facts.Option || !facts.Allowed || !facts.Present {
		return true
	}
	if facts.Written > 0 && facts.Now-facts.Written > dayOfSilence.Milliseconds() {
		return true
	}
	now := time.UnixMilli(facts.Now).In(loc)
	failed := 0
	for _, a := range facts.Attempts {
		if !sameDay(time.UnixMilli(a.At).In(loc), now) {
			continue
		}
		switch a.Result {
		case Delivered:
			return false
		case Empty, Blocked, Silent:
			failed++
		}
	}
	return failed >= perWindow
}

func describe(attempts []Attempt, loc *time.Location) string {
	if len(attempts) == 0 {
		return "откроет Mi Fitness, пока экран выключен"
	}
	last := attempts[len(attempts)-1]
	at := time.UnixMilli(last.At).In(loc).Format("02.01 15:04")
	switch last.Result {
	case Delivered:
		return "последняя попытка " + at + ": данные пришли"
	case Empty:
		return "последняя попытка " + at + ": Mi Fitness открылся, данных нет"
	case Blocked:
		return "последняя попытка " + at + ": Android не дал открыть Mi Fitness"
	case Silent:
		return "последняя попытка " + at + ": данные не пришли"
	default:
		return "последняя попытка " + at + ": идёт"
	}
}

func sameDay(a, b time.Time) bool {
	ay, am, ad := a.Date()
	by, bm, bd := b.Date()
	return ay == by && am == bm && ad == bd
}
