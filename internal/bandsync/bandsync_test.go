package bandsync

import (
	"testing"
	"time"
)

var zone = time.FixedZone("test", 5*60*60)

func at(day, hour, minute int) int64 {
	return time.Date(2026, 12, day, hour, minute, 0, 0, zone).UnixMilli()
}

func ready(now int64) Facts {
	return Facts{Now: now, Trigger: TriggerScreenOff, Running: true, Option: true, Allowed: true, Present: true, Written: at(24, 20, 0)}
}

func TestWindows(t *testing.T) {
	cases := []struct {
		name   string
		now    int64
		woke   int64
		window string
		try    bool
	}{
		{"before wake fallback", at(25, 6, 30), 0, "", false},
		{"fallback wake", at(25, 7, 0), 0, WindowWake, true},
		{"woke early", at(25, 6, 5), at(25, 6, 0), WindowWake, true},
		{"yesterday wake ignored", at(25, 6, 5), at(24, 6, 0), "", false},
		{"night unlock ignored", at(25, 4, 0), at(25, 3, 0), "", false},
		{"the day", at(25, 9, 0), 0, WindowDay, true},
		{"evening", at(25, 21, 5), 0, WindowEvening, true},
		{"after report", at(25, 22, 0), 0, WindowDay, true},
		{"woke late", at(25, 11, 0), at(25, 10, 48), WindowWake, true},
	}
	for _, c := range cases {
		facts := ready(c.now)
		facts.Woke = c.woke
		got := Judge(facts, zone)
		if got.Window != c.window || got.Try != c.try {
			t.Errorf("%s: window %q try %v reason %q", c.name, got.Window, got.Try, got.Reason)
		}
	}
}

func TestRefusals(t *testing.T) {
	cases := []struct {
		reason string
		change func(*Facts)
	}{
		{"off", func(f *Facts) { f.Running = false }},
		{"option", func(f *Facts) { f.Option = false }},
		{"permission", func(f *Facts) { f.Allowed = false }},
		{"no_app", func(f *Facts) { f.Present = false }},
		{"satisfied", func(f *Facts) { f.Written = at(25, 9, 30) }},
		{"in_use", func(f *Facts) { f.InUse = true }},
		{"call", func(f *Facts) { f.Call = true }},
		{"power_saving", func(f *Facts) { f.Saving = true }},
		{"band_app_recent", func(f *Facts) { f.Seen = f.Now - (29 * time.Minute).Milliseconds() }},
	}
	for _, c := range cases {
		facts := ready(at(25, 10, 0))
		c.change(&facts)
		if got := Judge(facts, zone); got.Try || got.Reason != c.reason {
			t.Errorf("want %q, got try %v reason %q", c.reason, got.Try, got.Reason)
		}
	}
	facts := ready(at(25, 10, 0))
	facts.Seen = facts.Now - (31 * time.Minute).Milliseconds()
	if got := Judge(facts, zone); !got.Try {
		t.Errorf("seen long ago: %q", got.Reason)
	}
}

func TestLimits(t *testing.T) {
	facts := ready(at(25, 10, 0))
	facts.Attempts = []Attempt{{At: at(25, 9, 30), Window: WindowDay, Result: Blocked}}
	if got := Judge(facts, zone); got.Reason != "too_soon" {
		t.Errorf("after 30 minutes: %q", got.Reason)
	}
	facts.Now = at(25, 10, 15)
	if got := Judge(facts, zone); got.Reason != "too_soon" {
		t.Errorf("after 45 minutes in the day: %q", got.Reason)
	}
	facts.Now = at(25, 11, 30)
	if got := Judge(facts, zone); !got.Try {
		t.Errorf("two hours later: %q", got.Reason)
	}
	morning := ready(at(25, 8, 30))
	morning.Attempts = []Attempt{{At: at(25, 7, 0), Window: WindowWake, Result: Blocked}}
	if got := Judge(morning, zone); !got.Try {
		t.Errorf("second after waking: %q", got.Reason)
	}
	morning.Attempts = append(morning.Attempts, Attempt{At: at(25, 7, 45), Window: WindowWake, Result: Empty})
	if got := Judge(morning, zone); got.Reason != "window_limit" {
		t.Errorf("third after waking: %q", got.Reason)
	}
	facts.Now = at(25, 21, 0)
	if got := Judge(facts, zone); !got.Try {
		t.Errorf("next window: %q", got.Reason)
	}
	facts.Attempts = nil
	for i := 0; i < perDay; i++ {
		facts.Attempts = append(facts.Attempts, Attempt{At: at(25, 7, i), Window: WindowWake, Result: Blocked})
	}
	if got := Judge(facts, zone); got.Reason != "day_limit" {
		t.Errorf("one too many in a day: %q", got.Reason)
	}
	facts.Now = at(26, 10, 0)
	if got := Judge(facts, zone); !got.Try {
		t.Errorf("next day: %q", got.Reason)
	}
}

func TestCycleOnlyAtTheEndOfAWindow(t *testing.T) {
	for now, try := range map[int64]bool{
		at(25, 7, 20):  false,
		at(25, 8, 50):  true,
		at(25, 15, 5):  false,
		at(25, 15, 20): true,
		at(25, 21, 30): false,
		at(25, 21, 50): true,
	} {
		facts := ready(now)
		facts.Trigger = TriggerCycle
		if now > at(25, 12, 0) {
			facts.Written = at(25, 13, 0)
		}
		if got := Judge(facts, zone); got.Try != try {
			t.Errorf("%s: try %v reason %q", time.UnixMilli(now).In(zone).Format("15:04"), got.Try, got.Reason)
		}
	}
}

func TestOutcome(t *testing.T) {
	if got := Outcome(10, 11, false, true); got != Delivered {
		t.Errorf("written: %q", got)
	}
	if got := Outcome(10, 10, true, false); got != Empty {
		t.Errorf("opened: %q", got)
	}
	if got := Outcome(10, 10, false, true); got != Blocked {
		t.Errorf("refused: %q", got)
	}
	if got := Outcome(10, 10, false, false); got != Silent {
		t.Errorf("nothing seen and nothing refused: %q", got)
	}
}

func TestASilentAttemptIsNotCalledARefusal(t *testing.T) {
	facts := ready(at(25, 10, 0))
	facts.Attempts = []Attempt{
		{At: at(25, 7, 0), Window: WindowWake, Result: Silent, Refused: true},
		{At: at(25, 8, 0), Window: WindowWake, Result: Silent},
	}
	got := Judge(facts, zone)
	if got.Last != "последняя попытка 25.12 08:00: данные не пришли" || !got.Nudge || !got.Attempts[0].Refused {
		t.Errorf("silent attempts: %+v", got)
	}
}

func TestLateWriteCountsForTheAttempt(t *testing.T) {
	facts := ready(at(25, 10, 0))
	facts.Attempts = []Attempt{{At: at(25, 9, 0), Window: WindowDay, Result: Empty, Before: at(24, 20, 0)}}
	facts.Written = at(25, 9, 5)
	got := Judge(facts, zone)
	if got.Attempts[0].Result != Delivered || got.Reason != "satisfied" || got.Last != "последняя попытка 25.12 09:00: данные пришли" {
		t.Errorf("late write: %+v", got)
	}
	facts.Written = at(25, 9, 40)
	if got := Judge(facts, zone); got.Attempts[0].Result != Empty {
		t.Errorf("unrelated write: %q", got.Attempts[0].Result)
	}
}

func TestNudge(t *testing.T) {
	facts := ready(at(25, 10, 0))
	if Judge(facts, zone).Nudge {
		t.Error("nothing tried yet")
	}
	facts.Attempts = []Attempt{{At: at(25, 9, 0), Window: WindowDay, Result: Blocked}}
	if Judge(facts, zone).Nudge {
		t.Error("one failure")
	}
	facts.Attempts = append(facts.Attempts, Attempt{At: at(25, 9, 50), Window: WindowDay, Result: Empty})
	if !Judge(facts, zone).Nudge {
		t.Error("two failures")
	}
	facts.Attempts = append(facts.Attempts, Attempt{At: at(25, 21, 0), Window: WindowEvening, Result: Delivered})
	if Judge(facts, zone).Nudge {
		t.Error("delivered today")
	}
	facts = ready(at(25, 10, 0))
	facts.Allowed = false
	if !Judge(facts, zone).Nudge {
		t.Error("cannot try")
	}
	facts = ready(at(25, 21, 0))
	if !Judge(facts, zone).Nudge {
		t.Error("silent for a day")
	}
}

func TestASilentBandStillGetsItsEveningAttempt(t *testing.T) {
	for _, trigger := range []string{TriggerScreenOff, TriggerCycle} {
		for _, woke := range []int64{at(25, 5, 0), at(25, 7, 0), at(25, 11, 30)} {
			facts := ready(woke)
			facts.Trigger, facts.Woke = trigger, woke
			total, evening, latest := 0, 0, int64(0)
			for now := woke; now < at(26, 0, 0); now += time.Minute.Milliseconds() {
				facts.Now = now
				got := Judge(facts, zone)
				if !got.Try {
					continue
				}
				if got.Window == WindowDay && latest > 0 && now-latest < rhythm.Milliseconds() {
					t.Errorf("%s: asked again after %v", trigger, time.Duration(now-latest)*time.Millisecond)
				}
				if got.Window == WindowEvening {
					evening++
				}
				total, latest = total+1, now
				facts.Attempts = append(got.Attempts, Attempt{At: now, Window: got.Window, Result: Empty, Before: facts.Written})
			}
			if evening == 0 || total > perDay {
				t.Errorf("%s, woke %s: %d attempts, %d in the evening", trigger, time.UnixMilli(woke).In(zone).Format("15:04"), total, evening)
			}
		}
	}
}

func TestAWorkoutInTheMiddleOfTheDayIsFetchedTheSameDay(t *testing.T) {
	facts := ready(at(29, 16, 30))
	facts.Woke = at(29, 9, 50)
	facts.Written = at(29, 13, 2)
	facts.Attempts = []Attempt{{At: at(29, 9, 55), Window: WindowWake, Result: Delivered}}
	if got := Judge(facts, zone); !got.Try || got.Window != WindowDay {
		t.Errorf("the morning delivery hides the workout of the day: %q %q", got.Window, got.Reason)
	}
	facts.Now = at(29, 14, 30)
	if got := Judge(facts, zone); got.Reason != "satisfied" {
		t.Errorf("asked again too early: %q", got.Reason)
	}
}
