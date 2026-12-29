package background

import (
	"strings"
	"testing"
	"time"
)

var phoneZone = time.FixedZone("UTC+5", 5*3600)

func at(day, hour, minute, second int) int64 {
	return time.Date(2026, 12, day, hour, minute, second, 0, phoneZone).UnixMilli()
}

func TestSteadyVerdict(t *testing.T) {
	installed := Facts{
		Now:            at(23, 14, 31, 30),
		SettingsSeenAt: at(23, 14, 30, 24),
		StoppedAt:      at(22, 19, 20, 20),
		StoppedUntil:   at(23, 14, 30, 11),
		FrozenAt:       at(22, 13, 47, 12),
		FrozenUntil:    at(22, 14, 15, 51),
		SteadyFrom:     at(23, 14, 30, 11),
		NightStoppedAt: at(22, 1, 36, 40),
	}
	with := func(change func(f *Facts)) Facts {
		f := installed
		change(&f)
		return f
	}
	tests := []struct {
		name    string
		facts   Facts
		state   string
		waiting bool
		says    []string
		silent  []string
	}{
		{
			name: "an update and opened settings do not erase a stop", facts: installed,
			state: StateMissing,
			says: []string{
				"прерывалась: 22.12 19:20 телефон остановил Focus, сбор стоял до 23.12 14:30, пока Focus не запустили снова",
				"Проверь: Настройки → Приложения → Focus",
				"Пункт закроется, когда Focus переживёт смахивание из недавних",
			},
		},
		{
			name:  "a whole day without stops does not erase it either",
			facts: with(func(f *Facts) { f.Now = at(25, 14, 30, 0) }),
			state: StateMissing,
		},
		{
			name: "surviving a swipe does",
			facts: with(func(f *Facts) {
				f.ReturnedAt, f.Now = at(23, 17, 0, 0), at(23, 17, 1, 0)
			}),
			state: StateOK, says: []string{"работает: 23.12 17:00 Focus закрывали или останавливали, и сбор продолжился сам"},
		},
		{
			name: "an old success does not hide a later stop",
			facts: with(func(f *Facts) {
				f.ReturnedAt = at(22, 10, 0, 0)
			}),
			state: StateMissing,
		},
		{
			name: "a freeze is a stop too",
			facts: with(func(f *Facts) {
				f.FrozenAt, f.FrozenUntil = at(23, 16, 0, 0), at(23, 16, 40, 0)
				f.SteadyFrom, f.Now = at(23, 16, 40, 0), at(23, 16, 41, 0)
			}),
			state: StateMissing, says: []string{"прерывалась: с 23.12 16:00 до 23.12 16:40 телефон не давал Focus работать в фоне"},
		},
		{
			name:  "six hours without any stop are enough",
			facts: Facts{Now: at(23, 20, 31, 0), SettingsSeenAt: at(23, 14, 30, 0), SteadyFrom: at(23, 14, 30, 11)},
			state: StateOK, says: []string{"работает: с 23.12 14:30 сбор идёт без остановок"},
		},
		{
			name:  "less than six hours are still being checked",
			facts: Facts{Now: at(23, 16, 0, 0), SettingsSeenAt: at(23, 14, 30, 0), SteadyFrom: at(23, 14, 30, 11)},
			state: StateUnknown, waiting: true, says: []string{"проверяется: с 23.12 14:30 сбор идёт без остановок, ответ будет к 23.12 20:30"},
		},
		{
			name:  "nobody has opened the settings yet",
			facts: Facts{Now: at(23, 14, 31, 0), SteadyFrom: at(23, 14, 30, 0)},
			state: StateUnknown, says: []string{"не проверена: Android не сообщает", "Включи «Автозапуск»"},
		},
		{
			name:  "nothing is measured yet",
			facts: Facts{Now: at(23, 14, 31, 0), SettingsSeenAt: at(23, 14, 30, 0)},
			state: StateUnknown, waiting: true, says: []string{"ответ будет через 6 часов сбора без остановок"}, silent: []string{"01.01"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			check(t, Judge(tt.facts, phoneZone).Steady, tt.state, tt.waiting, tt.says, tt.silent)
		})
	}
}

func TestNightVerdict(t *testing.T) {
	seen := at(23, 14, 30, 24)
	tests := []struct {
		name    string
		facts   Facts
		state   string
		waiting bool
		says    []string
		silent  []string
	}{
		{
			name:  "opened settings do not erase a night stop",
			facts: Facts{Now: at(23, 14, 31, 0), SettingsSeenAt: seen, NightStoppedAt: at(22, 1, 36, 40)},
			state: StateMissing, says: []string{"прерывалась: ночью 22.12 01:36 телефон остановил сбор"},
		},
		{
			name:  "a passed night does",
			facts: Facts{Now: at(24, 9, 0, 0), SettingsSeenAt: seen, NightStoppedAt: at(22, 1, 36, 40), NightPassedAt: at(24, 5, 3, 0)},
			state: StateOK, says: []string{"работает: ночь до 24.12 05:03 прошла без остановок сбора"},
		},
		{
			name:  "the first night is still ahead",
			facts: Facts{Now: at(23, 14, 31, 0), SettingsSeenAt: seen},
			state: StateUnknown, waiting: true, says: []string{"проверяется: ответ будет утром"},
		},
		{
			name:  "nobody has opened the settings yet",
			facts: Facts{Now: at(23, 14, 31, 0)},
			state: StateUnknown, says: []string{"не проверена", "Выключи её"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			check(t, Judge(tt.facts, phoneZone).Night, tt.state, tt.waiting, tt.says, tt.silent)
		})
	}
}

func TestStopByCleanup(t *testing.T) {
	facts := Facts{
		Now:            at(24, 8, 0, 0),
		SettingsSeenAt: at(23, 14, 30, 24),
		StoppedAt:      at(23, 19, 20, 20),
		StoppedUntil:   at(24, 7, 59, 0),
		StoppedCleanup: true,
		SteadyFrom:     at(24, 7, 59, 0),
	}
	got := Judge(facts, phoneZone).Steady
	check(t, got, StateMissing, false,
		[]string{"23.12 19:20 телефон остановил Focus, похоже, при очистке недавних приложений, сбор стоял до 24.12 07:59", "Закрепи Focus замком"},
		[]string{"Автозапуск"})
	if got.Cause != CauseCleanup {
		t.Errorf("cause %q", got.Cause)
	}

	facts.LockedAt = at(24, 8, 1, 0)
	facts.Now = at(24, 8, 2, 0)
	check(t, Judge(facts, phoneZone).Steady, StateMissing, false,
		[]string{"Проверь: Настройки", "Пункт закроется, когда Focus переживёт смахивание"}, []string{"Закрепи"})
}

func check(t *testing.T, got Verdict, state string, waiting bool, says, silent []string) {
	t.Helper()
	if got.State != state || got.Waiting != waiting {
		t.Fatalf("state %q waiting %v, want %q %v: %s", got.State, got.Waiting, state, waiting, got.Detail)
	}
	for _, part := range says {
		if !strings.Contains(got.Detail, part) {
			t.Errorf("no %q in %q", part, got.Detail)
		}
	}
	for _, part := range silent {
		if strings.Contains(got.Detail, part) {
			t.Errorf("unwanted %q in %q", part, got.Detail)
		}
	}
}
