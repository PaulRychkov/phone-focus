package uptime

import (
	"testing"
	"time"
)

func at(hour, minute int) time.Time { return time.Date(2026, 12, 29, hour, minute, 0, 0, time.UTC) }

func every10(from, to time.Time) []time.Time {
	var out []time.Time
	for t := from; !t.After(to); t = t.Add(10 * time.Minute) {
		out = append(out, t)
	}
	return out
}

func TestSummarizeCountsHoursAndNamesEveryStop(t *testing.T) {
	now := at(20, 0)
	beats := every10(now.Add(-30*time.Hour), at(1, 30))
	beats = append(beats, every10(at(9, 10), at(12, 0))...)
	beats = append(beats, every10(at(14, 0), at(19, 50))...)
	day := Summarize(Records{Beats: beats, Exits: []Exit{{At: at(1, 35), Swiped: true}}}, now)
	if day.Since != now.Add(-Window).UnixMilli() || day.Until != now.UnixMilli() {
		t.Fatalf("окно %d..%d", day.Since, day.Until)
	}
	want := []Stop{{at(1, 30).UnixMilli(), at(9, 10).UnixMilli(), WhySwiped}, {at(12, 0).UnixMilli(), at(14, 0).UnixMilli(), WhyHeld}}
	if len(day.Stops) != 2 || day.Stops[0] != want[0] || day.Stops[1] != want[1] {
		t.Fatalf("остановки %+v", day.Stops)
	}
	if got := time.Duration(day.Worked) * time.Millisecond; got != Window-7*time.Hour-40*time.Minute-2*time.Hour {
		t.Fatalf("работал %v", got)
	}
}

func TestSummarizeExplainsOffButtonRebootAndCrash(t *testing.T) {
	now := at(20, 0)
	beats := []time.Time{at(10, 0), at(11, 0), at(12, 0), at(13, 0), at(19, 55)}
	day := Summarize(Records{
		Beats: beats,
		Offs:  []time.Time{at(10, 1)},
		Boot:  at(11, 30),
		Exits: []Exit{{At: at(12, 3), Crashed: true}},
	}, now)
	if day.Since != at(10, 0).UnixMilli() {
		t.Fatalf("история короче суток должна считаться с первого замера: %d", day.Since)
	}
	why := []string{WhyButton, WhyPhoneOff, WhyCrashed, WhyHeld}
	if len(day.Stops) != len(why) {
		t.Fatalf("остановки %+v", day.Stops)
	}
	for i, stop := range day.Stops {
		if stop.Why != why[i] {
			t.Errorf("остановка %d: %q, ждали %q", i, stop.Why, why[i])
		}
	}
	if day.Worked != (5 * time.Minute).Milliseconds() {
		t.Errorf("работал %d", day.Worked)
	}
}

func TestSummarizeWithoutHistorySaysNothing(t *testing.T) {
	if day := Summarize(Records{}, at(1, 0)); day.Until != 0 || len(day.Stops) != 0 {
		t.Fatalf("%+v", day)
	}
}
