package focus

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/PaulRychkov/phone-focus/internal/background"
	"github.com/PaulRychkov/phone-focus/internal/bandsync"
	"github.com/PaulRychkov/phone-focus/internal/exits"
	"github.com/PaulRychkov/phone-focus/internal/publish"
	"github.com/PaulRychkov/phone-focus/internal/state"
	"github.com/PaulRychkov/phone-focus/internal/stream"
	"github.com/PaulRychkov/phone-focus/internal/usage"
	"github.com/PaulRychkov/phone-focus/internal/worklog"
)

var (
	mu               sync.Mutex
	cycle            sync.Mutex
	configuredDir    string
	baseURL          string
	token            string
	deviceID         string
	chatID           int64
	statePath        string
	mediaPath        string
	healthPath       string
	outbox           *publish.Outbox
	current          state.State
	summary          string
	lastSnapshotJSON string
	lastCollected    int
	healthStatus     string
	work             *worklog.Log
	lastQueued       *usage.Snapshot
)

const (
	workLogBytes = 512 * 1024
	backfill     = 7 * 24 * time.Hour
)

var retryPauses = []time.Duration{30 * time.Second, time.Minute, 2 * time.Minute, 4 * time.Minute, 8 * time.Minute}

var retry struct {
	sync.Mutex
	timer *time.Timer
	step  int
}

func parseAppInfo(raw string) map[string]usage.AppMeta {
	if raw == "" {
		return nil
	}
	var decoded map[string]struct {
		Label    string `json:"label"`
		Category string `json:"category"`
	}
	if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
		return nil
	}
	out := make(map[string]usage.AppMeta, len(decoded))
	for pkg, m := range decoded {
		out[pkg] = usage.AppMeta{Label: m.Label, Category: m.Category}
	}
	return out
}

func Configure(url, accessToken, device string, chat int64, dataDir string) error {
	mu.Lock()
	defer mu.Unlock()

	if device == "" {
		device = "phone"
	}
	if outbox == nil || dataDir != configuredDir {
		work = worklog.New(filepath.Join(dataDir, "worklog.jsonl"), workLogBytes)
		box, err := publish.NewOutbox(filepath.Join(dataDir, "outbox"))
		if err != nil {
			return err
		}
		loaded, err := state.Load(filepath.Join(dataDir, "state.json"))
		if err != nil {
			return err
		}
		outbox = box
		current = loaded
		configuredDir = dataDir
		statePath = filepath.Join(dataDir, "state.json")
		mediaPath = filepath.Join(dataDir, "media.jsonl")
		healthPath = filepath.Join(dataDir, "health.jsonl")
	} else if url != baseURL || chat != chatID || accessToken != token {
		stopRetry()
		logLocked(worklog.LevelInfo, "config", fmt.Sprintf("настройки изменены: адрес %q, chat_id %d, токен %s", url, chat, tokenState(accessToken)))
	}
	baseURL = url
	token = accessToken
	chatID = chat
	deviceID = device
	return nil
}

func tokenState(t string) string {
	if strings.TrimSpace(t) == "" {
		return "не задан"
	}
	return "задан"
}

// Log writes one entry to the app's work log. Kotlin logs its own steps through it.
func Log(level, area, message string) {
	mu.Lock()
	defer mu.Unlock()
	logLocked(level, area, message)
}

func logLocked(level, area, message string) {
	if work == nil {
		return
	}
	_ = work.Append(worklog.Entry{Level: level, Area: area, Msg: message})
}

// LogTail returns the last limit log entries as a JSON array, oldest first; minLevel "warn" keeps
// only warnings and errors.
func LogTail(limit int, minLevel string) string {
	mu.Lock()
	l := work
	mu.Unlock()
	entries, err := l.Tail(limit, minLevel)
	if err != nil || entries == nil {
		entries = []worklog.Entry{}
	}
	data, _ := json.Marshal(entries)
	return string(data)
}

// LogText returns the whole log as plain text in the phone's time zone, for sharing.
func LogText() string {
	mu.Lock()
	l := work
	mu.Unlock()
	entries, err := l.Tail(0, "")
	if err != nil {
		return "журнал не прочитан: " + err.Error()
	}
	return worklog.Text(entries, phoneZone())
}

// Flush sends everything queued. It is a no-op until the address and chat_id are set.
func Flush() error {
	mu.Lock()
	if outbox == nil {
		mu.Unlock()
		return fmt.Errorf("библиотека не настроена")
	}
	sender, box, chat := publish.NewSender(baseURL, token), outbox, chatID
	mu.Unlock()
	if !sender.Configured() {
		return fmt.Errorf("адрес сервера не задан")
	}
	if chat == 0 {
		return fmt.Errorf("chat_id не задан")
	}
	byType := map[string]int{}
	var failures []string
	sent, err := box.Flush(sender.Send, func(d publish.Delivery) {
		now := time.Now().UnixMilli()
		mu.Lock()
		defer mu.Unlock()
		switch {
		case d.Err == nil:
			byType[d.Type]++
			current.MarkDelivered(d.Type, now)
		case d.Dropped:
			failures = append(failures, d.Err.Error())
			logLocked(worklog.LevelError, "send", fmt.Sprintf("бот отклонил %s (%d Б), пакет удалён: %v", typeName(d.Type), d.Bytes, d.Err))
		default:
			current.MarkFailed(d.Err.Error(), now)
			logLocked(worklog.LevelError, "send", fmt.Sprintf("не отправлено %s: %v", typeName(d.Type), d.Err))
		}
	})
	if errors.Is(err, publish.ErrBusy) {
		return nil
	}
	left := box.Size()
	planRetry(err, left)
	if errors.Is(err, publish.ErrMore) {
		err = nil
	}
	mu.Lock()
	defer mu.Unlock()
	if sent > 0 {
		parts := make([]string, 0, len(byType))
		for _, t := range []string{publish.TypeUsage, publish.TypeActivity} {
			if n := byType[t]; n > 0 {
				parts = append(parts, fmt.Sprintf("%s %d", typeName(t), n))
			}
		}
		logLocked(worklog.LevelInfo, "send", fmt.Sprintf("отправлено %d (%s), в очереди %d", sent, strings.Join(parts, ", "), left))
	}
	_ = state.Save(statePath, current)
	if err == nil && len(failures) > 0 {
		return fmt.Errorf("бот отклонил %d пакетов: %s", len(failures), failures[0])
	}
	return err
}

func planRetry(err error, left int) {
	retry.Lock()
	defer retry.Unlock()
	switch {
	case left == 0:
		disarm()
		retry.step = 0
	case err == nil || errors.Is(err, publish.ErrMore):
		disarm()
		retry.step = 0
		arm(time.Second)
	case retry.timer == nil:
		arm(retryPauses[min(retry.step, len(retryPauses)-1)])
		retry.step++
	}
}

func arm(pause time.Duration) {
	var own *time.Timer
	own = time.AfterFunc(pause, func() {
		retry.Lock()
		if retry.timer == own {
			retry.timer = nil
		}
		retry.Unlock()
		_ = Flush()
	})
	retry.timer = own
}

func disarm() {
	if retry.timer != nil {
		retry.timer.Stop()
		retry.timer = nil
	}
}

func stopRetry() {
	retry.Lock()
	defer retry.Unlock()
	disarm()
	retry.step = 0
}

func typeName(t string) string {
	switch t {
	case publish.TypeUsage:
		return "снимок"
	case publish.TypeActivity:
		return "лента"
	case publish.TypeHeartbeat:
		return "сигнал"
	case "":
		return "пакет"
	}
	return t
}

func Push(rawEvents string, appInfoJSON string, windowSeconds int64, nowMillis int64) error {
	if err := Queue(rawEvents, appInfoJSON, windowSeconds, nowMillis); err != nil {
		return err
	}
	return SendQueued()
}

func Queue(rawEvents string, appInfoJSON string, windowSeconds int64, nowMillis int64) error {
	snapshot, sender, box, err := prepare(rawEvents, appInfoJSON, windowSeconds, nowMillis)
	if err != nil {
		Log(worklog.LevelError, "usage", "снимок не собран: "+err.Error())
		return err
	}
	queued := box.Size()
	mu.Lock()
	defer mu.Unlock()
	lastQueued = &snapshot
	summary = describe(snapshot, queued, sender.Configured(), chatID != 0, nil)
	return nil
}

func SendQueued() error {
	mu.Lock()
	box, chat := outbox, chatID
	sender := publish.NewSender(baseURL, token)
	mu.Unlock()
	if box == nil || !sender.Configured() || chat == 0 {
		return nil
	}
	sendErr := Flush()
	queued := box.Size()
	mu.Lock()
	defer mu.Unlock()
	if lastQueued != nil {
		summary = describe(*lastQueued, queued, true, true, sendErr)
	}
	return sendErr
}

func EventsSince(nowMillis int64) int64 {
	return max(ActivityCursor(), nowMillis-backfill.Milliseconds())
}

func ExitMeaning(description string) string {
	meaning, ok := exits.Describe(description)
	if !ok {
		return ""
	}
	data, _ := json.Marshal(meaning)
	return string(data)
}

func prepare(rawEvents string, appInfoJSON string, windowSeconds int64, nowMillis int64) (usage.Snapshot, *publish.Sender, *publish.Outbox, error) {
	cycle.Lock()
	defer cycle.Unlock()

	now := time.Now()
	if nowMillis > 0 {
		now = time.UnixMilli(nowMillis)
	}
	window := time.Duration(windowSeconds) * time.Second
	if window <= 0 {
		window = 10 * time.Minute
	}
	parsed := usage.ParseEvents(rawEvents)
	info := parseAppInfo(appInfoJSON)

	mu.Lock()
	box, device, chat, seq, last, health := outbox, deviceID, chatID, current.Seq, current.LastSignature, healthStatus
	sender := publish.NewSender(baseURL, token)
	mu.Unlock()
	if box == nil {
		return usage.Snapshot{}, nil, nil, fmt.Errorf("библиотека не настроена")
	}

	result := usage.Build(parsed, usage.Params{
		DeviceID:      device,
		ChatID:        chat,
		WindowStart:   now.Add(-window),
		WindowEnd:     now,
		Seq:           seq + 1,
		LastSignature: last,
		Location:      phoneZone(),
		AppInfo:       info,
	})
	snapshot := result.Snapshot
	if health != "" {
		snapshot.Health = json.RawMessage(health)
	}
	queue := snapshot.ChangedSinceLast || len(snapshot.Apps) > 0
	if queue {
		id := uuid.NewString()
		payload, err := publish.Marshal(id, device, now, snapshot)
		if err != nil {
			return usage.Snapshot{}, nil, nil, err
		}
		if err := box.Enqueue(snapshot.Seq, id, payload); err != nil {
			return usage.Snapshot{}, nil, nil, err
		}
	}
	data, _ := json.Marshal(snapshot)

	mu.Lock()
	defer mu.Unlock()
	current.Seq = snapshot.Seq
	current.LastSignature = result.Signature
	lastSnapshotJSON = string(data)
	if queue {
		current.MarkCollected("usage", now.UnixMilli())
	}
	if err := state.Save(statePath, current); err != nil {
		return usage.Snapshot{}, nil, nil, err
	}
	return snapshot, sender, box, nil
}

func SetHealthStatus(status string) error {
	status = strings.TrimSpace(status)
	if status != "" && !json.Valid([]byte(status)) {
		return fmt.Errorf("состояние Health Connect не разобрано")
	}
	mu.Lock()
	defer mu.Unlock()
	healthStatus = status
	return nil
}

func ActivityCursor() int64 {
	mu.Lock()
	defer mu.Unlock()
	return current.ActivityCursor
}

func RecordMedia(line string) error {
	mu.Lock()
	defer mu.Unlock()
	return appendLine(mediaPath, line, "журнал медиа")
}

func RecordHealth(line string) error {
	mu.Lock()
	defer mu.Unlock()
	if _, ok := stream.ParseHealth(line, nil); !ok {
		return fmt.Errorf("запись Health Connect не разобрана")
	}
	return appendLine(healthPath, line, "журнал сна и тренировок")
}

func appendLine(path, line, what string) error {
	if path == "" {
		return fmt.Errorf("библиотека не настроена")
	}
	line = strings.TrimSpace(line)
	if line == "" {
		return nil
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return fmt.Errorf("%s: %w", what, err)
	}
	defer f.Close()
	_, err = f.WriteString(line + "\n")
	return err
}

func Collect(rawEvents string, appInfoJSON string, timezone string, nowMillis int64) (int, error) {
	cycle.Lock()
	defer cycle.Unlock()

	mu.Lock()
	box, cursor, device, chat, mediaFile, healthFile := outbox, current.ActivityCursor, deviceID, chatID, mediaPath, healthPath
	mediaRaw, mediaErr := readWhole(mediaFile, "журнал медиа")
	healthRaw, healthErr := readWhole(healthFile, "журнал сна и тренировок")
	mu.Unlock()
	if box == nil {
		return 0, fmt.Errorf("библиотека не настроена")
	}
	if mediaErr != nil {
		return 0, mediaErr
	}
	if healthErr != nil {
		return 0, healthErr
	}
	now := time.Now()
	if nowMillis > 0 {
		now = time.UnixMilli(nowMillis)
	}
	info := parseAppInfo(appInfoJSON)
	describe := func(pkg string) (string, string) { return usage.Describe(info, pkg) }

	events := stream.FromUsage(rawEvents, cursor, describe)
	media := parseJournal(mediaRaw, func(line string) (stream.Event, bool) { return stream.ParseMedia(line, describe) })
	health := parseJournal(healthRaw, func(line string) (stream.Event, bool) { return stream.ParseHealth(line, describe) })
	all := append(append(events, media...), health...)
	batches := stream.Batches(all, device, chat, timezone)

	mu.Lock()
	seq := current.Seq
	current.Seq += int64(len(batches))
	mu.Unlock()
	for i, batch := range batches {
		id := uuid.NewString()
		payload, err := publish.MarshalType(publish.TypeActivity, id, device, now, batch)
		if err != nil {
			return 0, err
		}
		if err := box.Enqueue(seq+int64(i)+1, id, payload); err != nil {
			return 0, err
		}
	}

	mu.Lock()
	defer mu.Unlock()
	current.ActivityCursor = stream.Latest(events, current.ActivityCursor)
	if err := consumeJournal(mediaFile, len(mediaRaw), "журнал медиа"); err != nil {
		return 0, err
	}
	if err := consumeJournal(healthFile, len(healthRaw), "журнал сна и тренировок"); err != nil {
		return 0, err
	}
	lastCollected = len(all)
	counts := map[string]int{}
	for _, ev := range all {
		counts[collectedKind(ev.Kind)]++
	}
	for kind, n := range counts {
		if n > 0 {
			current.MarkCollected(kind, now.UnixMilli())
		}
	}
	if err := state.Save(statePath, current); err != nil {
		return 0, err
	}
	if len(all) > 0 {
		logLocked(worklog.LevelInfo, "collect", fmt.Sprintf("лента: событий %d (экран и приложения %d, медиа %d, сон %d, тренировки %d, тело %d), пачек %d",
			len(all), counts["events"], counts["media"], counts[stream.KindSleep], counts[stream.KindWorkout], counts[stream.KindBody], len(batches)))
	}
	return len(all), nil
}

func collectedKind(kind string) string {
	if stream.Recorded(kind) {
		return kind
	}
	return "events"
}

// Heartbeat sends the app's own state to the bot right away, past the queue: appJSON is a JSON
// object from the app (version, trigger, enabled, checks, ...); delivery and collection times, the
// queue size, the last error and the Health Connect status are added here. A heartbeat that does
// not get through is not kept, the next one carries the same state.
func Heartbeat(appJSON string, nowMillis int64) error {
	mu.Lock()
	if outbox == nil {
		mu.Unlock()
		return fmt.Errorf("библиотека не настроена")
	}
	body := map[string]any{}
	if strings.TrimSpace(appJSON) != "" {
		if err := json.Unmarshal([]byte(appJSON), &body); err != nil {
			mu.Unlock()
			return fmt.Errorf("состояние приложения не разобрано: %w", err)
		}
	}
	now := time.Now()
	if nowMillis > 0 {
		now = time.UnixMilli(nowMillis)
	}
	body["device_id"] = deviceID
	body["chat_id"] = chatID
	body["sent_at"] = now.UTC().Format(time.RFC3339)
	body["delivered"] = isoTimes(current.Delivered)
	body["collected"] = isoTimes(current.Collected)
	body["last_error"] = current.LastError
	body["last_error_at"] = isoTime(current.LastErrorAt)
	if healthStatus != "" {
		body["health"] = json.RawMessage(healthStatus)
	}
	box, device := outbox, deviceID
	sender, chat := publish.NewSender(baseURL, token), chatID
	mu.Unlock()
	body["pending"] = box.Size()
	payload, err := publish.MarshalType(publish.TypeHeartbeat, uuid.NewString(), device, now, body)
	if err != nil {
		return err
	}
	if !sender.Configured() || chat == 0 {
		return fmt.Errorf("адрес сервера или chat_id не заданы")
	}
	sendErr := sender.Send(payload)
	mu.Lock()
	defer mu.Unlock()
	if sendErr != nil {
		current.LastHeartbeatError = sendErr.Error()
		logLocked(worklog.LevelError, "heartbeat", "сигнал в бот не отправлен: "+sendErr.Error())
	} else {
		if current.LastHeartbeatError != "" {
			logLocked(worklog.LevelInfo, "heartbeat", "сигнал в бот снова проходит")
		}
		current.LastHeartbeatAt = now.UnixMilli()
		current.LastHeartbeatError = ""
	}
	_ = state.Save(statePath, current)
	return sendErr
}

func ChatSync(appVersion, health, usageAccess, problem string, nowMillis int64) error {
	mu.Lock()
	sender, device, chat := publish.NewSender(baseURL, token), deviceID, chatID
	mu.Unlock()
	if !sender.Configured() || chat == 0 {
		return fmt.Errorf("адрес сервера или chat_id не заданы")
	}
	now := time.Now()
	if nowMillis > 0 {
		now = time.UnixMilli(nowMillis)
	}
	payload, err := publish.MarshalType(publish.TypeChatSync, uuid.NewString(), device, now, map[string]any{
		"device_id": device, "chat_id": chat, "sent_at": now.UTC().Format(time.RFC3339),
		"app_version": appVersion, "health": health, "usage": usageAccess, "error": problem,
	})
	if err != nil {
		return err
	}
	return sender.Send(payload)
}

func isoTime(ms int64) string {
	if ms <= 0 {
		return ""
	}
	return time.UnixMilli(ms).UTC().Format(time.RFC3339)
}

func isoTimes(m map[string]int64) map[string]string {
	out := map[string]string{}
	for k, v := range m {
		if v > 0 {
			out[k] = isoTime(v)
		}
	}
	return out
}

// DeliveryStatus is the delivery state for the app screen as JSON: unix ms of the last delivery
// per type and collection per kind, the queue, the last errors.
func DeliveryStatus() string {
	mu.Lock()
	status := map[string]any{
		"configured":           baseURL != "" && chatID != 0,
		"delivered":            copyTimes(current.Delivered),
		"collected":            copyTimes(current.Collected),
		"last_error":           current.LastError,
		"last_error_at":        current.LastErrorAt,
		"last_heartbeat_at":    current.LastHeartbeatAt,
		"last_heartbeat_error": current.LastHeartbeatError,
	}
	box := outbox
	mu.Unlock()
	status["pending"] = queueSize(box)
	data, _ := json.Marshal(status)
	return string(data)
}

func queueSize(box *publish.Outbox) int {
	if box == nil {
		return 0
	}
	return box.Size()
}

func copyTimes(m map[string]int64) map[string]int64 {
	out := make(map[string]int64, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

func readWhole(path, what string) ([]byte, error) {
	if path == "" {
		return nil, nil
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", what, err)
	}
	return data, nil
}

func parseJournal(data []byte, parse func(string) (stream.Event, bool)) []stream.Event {
	var out []stream.Event
	for _, line := range strings.Split(string(data), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		if ev, ok := parse(line); ok {
			out = append(out, ev)
		}
	}
	return out
}

func consumeJournal(path string, taken int, what string) error {
	if taken == 0 {
		return nil
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("очистка: %s: %w", what, err)
	}
	if len(data) <= taken {
		if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("очистка: %s: %w", what, err)
		}
		return nil
	}
	if err := os.WriteFile(path, data[taken:], 0o644); err != nil {
		return fmt.Errorf("очистка: %s: %w", what, err)
	}
	return nil
}

func Summary() string {
	mu.Lock()
	defer mu.Unlock()
	if summary == "" {
		return "Замеров ещё не было"
	}
	return summary
}

func LastSnapshot() string {
	mu.Lock()
	defer mu.Unlock()
	return lastSnapshotJSON
}

func Pending() int {
	mu.Lock()
	box := outbox
	mu.Unlock()
	return queueSize(box)
}

func describe(s usage.Snapshot, queued int, configured, chatSet bool, sendErr error) string {
	today := s.Today.TotalForegroundSeconds
	lines := []string{
		fmt.Sprintf("Сейчас: %s", orDash(s.ForegroundApp)),
		fmt.Sprintf("За окно: приложений %d, отвлекающих %d мин", len(s.Apps), s.DistractingSeconds/60),
		fmt.Sprintf("Сегодня: %d ч %d мин, разблокировок %d", today/3600, (today%3600)/60, s.Today.Unlocks),
		fmt.Sprintf("Событий в последней ленте: %d", lastCollected),
		fmt.Sprintf("В очереди: %d", queued),
	}
	switch {
	case !configured:
		lines = append(lines, "Адрес сервера не задан — данные копятся на телефоне")
	case !chatSet:
		lines = append(lines, "chat_id не задан — данные копятся на телефоне")
	case sendErr != nil:
		lines = append(lines, "Ошибка отправки: "+sendErr.Error())
	default:
		lines = append(lines, "Отправлено")
	}
	return joinLines(lines)
}

func orDash(s string) string {
	if s == "" {
		return "нет активного приложения"
	}
	return s
}

func joinLines(lines []string) string {
	out := ""
	for i, l := range lines {
		if i > 0 {
			out += "\n"
		}
		out += l
	}
	return out
}

func JudgeBandSync(factsJSON string) string {
	var facts bandsync.Facts
	if err := json.Unmarshal([]byte(factsJSON), &facts); err != nil {
		return ""
	}
	data, _ := json.Marshal(bandsync.Judge(facts, phoneZone()))
	return string(data)
}

func BandOutcome(before int64, written int64, seen bool, refused bool) string {
	return bandsync.Outcome(before, written, seen, refused)
}

func JudgeBackground(factsJSON string) string {
	var facts background.Facts
	if err := json.Unmarshal([]byte(factsJSON), &facts); err != nil {
		return ""
	}
	data, _ := json.Marshal(background.Judge(facts, phoneZone()))
	return string(data)
}
