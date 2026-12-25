package background

import (
	"fmt"
	"strings"
	"time"
)

const (
	StateOK      = "ok"
	StateMissing = "missing"
	StateUnknown = "unknown"

	steadyEnough    = 6 * time.Hour
	steadyAfterStop = 24 * time.Hour

	CauseCleanup = "cleanup"

	settingsHint = "Проверь: Настройки → Приложения → Focus → Использование батареи, «Автозапуск» и «Разрешить фоновую активность» включены"
	cleanupHint  = "Закрепи Focus замком в списке недавних приложений: тогда очистка его не тронет"
	nightHint    = "Проверь: Настройки → Батарея → Дополнительные настройки, «Оптимизация в режиме сна» выключена"
)

type Facts struct {
	Now            int64 `json:"now"`
	UpdatedAt      int64 `json:"updated_at"`
	SettingsSeenAt int64 `json:"settings_seen_at"`
	LockedAt       int64 `json:"locked_at"`
	StoppedAt      int64 `json:"stopped_at"`
	StoppedUntil   int64 `json:"stopped_until"`
	StoppedCleanup bool  `json:"stopped_by_cleanup"`
	FrozenAt       int64 `json:"frozen_at"`
	FrozenUntil    int64 `json:"frozen_until"`
	ReturnedAt     int64 `json:"returned_at"`
	SteadyFrom     int64 `json:"steady_from"`
	NightPassedAt  int64 `json:"night_passed_at"`
	NightStoppedAt int64 `json:"night_stopped_at"`
}

type Verdict struct {
	State   string `json:"state"`
	Detail  string `json:"detail"`
	Waiting bool   `json:"waiting"`
	Cause   string `json:"cause,omitempty"`
}

type Report struct {
	Steady Verdict `json:"steady"`
	Night  Verdict `json:"night"`
}

type stop struct {
	at    int64
	text  string
	cause string
	hint  string
	since int64
}

type judge struct {
	facts Facts
	loc   *time.Location
}

func Judge(facts Facts, loc *time.Location) Report {
	j := judge{facts: facts, loc: loc}
	return Report{Steady: j.steady(), Night: j.night()}
}

func (j judge) moment(ms int64) string {
	return time.UnixMilli(ms).In(j.loc).Format("02.01 15:04")
}

func (j judge) counts(s stop) bool {
	return s.at > 0 && s.at >= max(j.facts.UpdatedAt, j.facts.SettingsSeenAt, s.since)
}

func (j judge) outdatedBy(s stop) string {
	if s.since > s.at {
		return "до того, как закрепили карточку Focus"
	}
	if j.facts.SettingsSeenAt > s.at {
		return "до того, как открывали настройки"
	}
	return "до обновления Focus"
}

func (j judge) stops() []stop {
	f := j.facts
	killed := stop{at: f.StoppedAt, hint: settingsHint}
	what := "телефон остановил Focus"
	if f.StoppedCleanup {
		what = "телефон остановил Focus, похоже, при очистке недавних приложений"
		killed.cause, killed.hint, killed.since = CauseCleanup, cleanupHint, f.LockedAt
	}
	until := "пока Focus не запустили снова"
	if f.StoppedUntil > f.StoppedAt {
		until = fmt.Sprintf("до %s, пока Focus не запустили снова", j.moment(f.StoppedUntil))
	}
	killed.text = fmt.Sprintf("%s %s, сбор стоял %s", j.moment(f.StoppedAt), what, until)
	return []stop{
		killed,
		{at: f.FrozenAt, hint: settingsHint, text: fmt.Sprintf("с %s до %s телефон не давал Focus работать в фоне, сбор стоял", j.moment(f.FrozenAt), j.moment(f.FrozenUntil))},
	}
}

func latest(stops []stop, counted func(stop) bool) stop {
	var last stop
	for _, s := range stops {
		if s.at > last.at && counted(s) {
			last = s
		}
	}
	return last
}

func (j judge) steady() Verdict {
	f := j.facts
	stops := j.stops()
	last := latest(stops, func(stop) bool { return true })
	counted := latest(stops, j.counts)
	if f.ReturnedAt > last.at {
		return Verdict{State: StateOK, Detail: fmt.Sprintf("работает: %s телефон остановил Focus, и он сам продолжил сбор", j.moment(f.ReturnedAt))}
	}
	need := steadyEnough
	if counted.at > 0 {
		need = steadyAfterStop
	}
	ready := f.SteadyFrom + need.Milliseconds()
	if f.SteadyFrom > last.at && f.Now >= ready {
		return Verdict{State: StateOK, Detail: fmt.Sprintf("работает: с %s сбор идёт без остановок", j.moment(f.SteadyFrom))}
	}
	if counted.at > 0 {
		return Verdict{State: StateMissing, Cause: counted.cause, Detail: fmt.Sprintf("прерывалась: %s. %s", counted.text, counted.hint)}
	}
	if f.SettingsSeenAt == 0 {
		return Verdict{State: StateUnknown, Detail: "не проверена: Android не сообщает приложениям, включён ли «Автозапуск». Включи «Автозапуск» и «Разрешить фоновую активность», дальше Focus проверит себя сам"}
	}
	said := []string{fmt.Sprintf("проверяется: с %s сбор идёт без остановок, ответ будет к %s", j.moment(f.SteadyFrom), j.moment(ready))}
	if f.SteadyFrom == 0 {
		said = []string{"проверяется: ответ будет через 6 часов сбора без остановок"}
	}
	if last.at > 0 {
		said = append(said, fmt.Sprintf("Прошлая остановка, %s, не в счёт: она была %s", j.moment(last.at), j.outdatedBy(last)))
	}
	return Verdict{State: StateUnknown, Waiting: true, Detail: strings.Join(said, ". ")}
}

func (j judge) night() Verdict {
	f := j.facts
	stopped := stop{at: f.NightStoppedAt}
	switch {
	case f.NightPassedAt > f.NightStoppedAt:
		return Verdict{State: StateOK, Detail: fmt.Sprintf("работает: ночь до %s прошла без остановок сбора", j.moment(f.NightPassedAt))}
	case j.counts(stopped):
		return Verdict{State: StateMissing, Detail: fmt.Sprintf("прерывалась: ночью %s телефон остановил сбор. %s", j.moment(f.NightStoppedAt), nightHint)}
	case f.SettingsSeenAt == 0:
		return Verdict{State: StateUnknown, Detail: "не проверена: Android не сообщает приложениям, выключена ли «Оптимизация в режиме сна». Выключи её, а ночью Focus проверит себя сам"}
	}
	detail := "проверяется: ответ будет утром, после ближайшей ночи"
	if f.NightStoppedAt > 0 {
		detail += fmt.Sprintf(". Прошлая остановка ночью, %s, не в счёт: она была %s", j.moment(f.NightStoppedAt), j.outdatedBy(stopped))
	}
	return Verdict{State: StateUnknown, Waiting: true, Detail: detail}
}
