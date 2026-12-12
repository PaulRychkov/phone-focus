package focus

import (
	"bufio"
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

	"github.com/PaulRychkov/phone-focus/internal/publish"
	"github.com/PaulRychkov/phone-focus/internal/state"
	"github.com/PaulRychkov/phone-focus/internal/stream"
	"github.com/PaulRychkov/phone-focus/internal/usage"
	"github.com/PaulRychkov/phone-focus/internal/worklog"
)

var (
	mu               sync.Mutex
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
)

const workLogBytes = 512 * 1024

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
	work = worklog.New(filepath.Join(dataDir, "worklog.jsonl"), workLogBytes)
	if outbox != nil && (url != baseURL || chat != chatID || accessToken != token) {
		logLocked(worklog.LevelInfo, "config", fmt.Sprintf("настройки изменены: адрес %q, chat_id %d, токен %s", url, chat, tokenState(accessToken)))
	}
	baseURL = url
	token = accessToken
	chatID = chat
	deviceID = device

	box, err := publish.NewOutbox(filepath.Join(dataDir, "outbox"))
	if err != nil {
		return err
	}
	outbox = box
	statePath = filepath.Join(dataDir, "state.json")
	mediaPath = filepath.Join(dataDir, "media.jsonl")
	healthPath = filepath.Join(dataDir, "health.jsonl")

	loaded, err := state.Load(statePath)
	if err != nil {
		return err
	}
	current = loaded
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
	return worklog.Text(entries, time.Local)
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
	mu.Lock()
	defer mu.Unlock()
	if sent > 0 {
		parts := make([]string, 0, len(byType))
		for _, t := range []string{publish.TypeUsage, publish.TypeActivity} {
			if n := byType[t]; n > 0 {
				parts = append(parts, fmt.Sprintf("%s %d", typeName(t), n))
			}
		}
		logLocked(worklog.LevelInfo, "send", fmt.Sprintf("отправлено %d (%s), в очереди %d", sent, strings.Join(parts, ", "), box.Size()))
	}
	_ = state.Save(statePath, current)
	if err == nil && len(failures) > 0 {
		return fmt.Errorf("бот отклонил %d пакетов: %s", len(failures), failures[0])
	}
	return err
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
	snapshot, sender, box, err := prepare(rawEvents, appInfoJSON, windowSeconds, nowMillis)
	if err != nil {
		Log(worklog.LevelError, "usage", "снимок не собран: "+err.Error())
		return err
	}

	mu.Lock()
	chat := chatID
	mu.Unlock()
	var sendErr error
	if sender.Configured() && chat != 0 {
		sendErr = Flush()
	}
	mu.Lock()
	summary = describe(snapshot, box.Size(), sender.Configured(), chat != 0, sendErr)
	mu.Unlock()
	return sendErr
}

func prepare(rawEvents string, appInfoJSON string, windowSeconds int64, nowMillis int64) (usage.Snapshot, *publish.Sender, *publish.Outbox, error) {
	mu.Lock()
	defer mu.Unlock()

	if outbox == nil {
		return usage.Snapshot{}, nil, nil, fmt.Errorf("библиотека не настроена")
	}

	now := time.Now()
	if nowMillis > 0 {
		now = time.UnixMilli(nowMillis)
	}
	window := time.Duration(windowSeconds) * time.Second
	if window <= 0 {
		window = 10 * time.Minute
	}

	result := usage.Build(usage.ParseEvents(rawEvents), usage.Params{
		DeviceID:      deviceID,
		ChatID:        chatID,
		WindowStart:   now.Add(-window),
		WindowEnd:     now,
		Seq:           current.Seq + 1,
		LastSignature: current.LastSignature,
		Location:      time.Local,
		AppInfo:       parseAppInfo(appInfoJSON),
	})

	snapshot := result.Snapshot
	if healthStatus != "" {
		snapshot.Health = json.RawMessage(healthStatus)
	}
	current.Seq = snapshot.Seq
	current.LastSignature = result.Signature
	if err := state.Save(statePath, current); err != nil {
		return usage.Snapshot{}, nil, nil, err
	}

	if data, err := json.Marshal(snapshot); err == nil {
		lastSnapshotJSON = string(data)
	}

	if snapshot.ChangedSinceLast || len(snapshot.Apps) > 0 {
		id := uuid.NewString()
		payload, err := publish.Marshal(id, deviceID, now, snapshot)
		if err != nil {
			return usage.Snapshot{}, nil, nil, err
		}
		if err := outbox.Enqueue(snapshot.Seq, id, payload); err != nil {
			return usage.Snapshot{}, nil, nil, err
		}
		current.MarkCollected("usage", now.UnixMilli())
		_ = state.Save(statePath, current)
	}

	return snapshot, publish.NewSender(baseURL, token), outbox, nil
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
		return fmt.Errorf("запись сна или тренировки не разобрана")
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
	mu.Lock()
	defer mu.Unlock()
	if outbox == nil {
		return 0, fmt.Errorf("библиотека не настроена")
	}
	now := time.Now()
	if nowMillis > 0 {
		now = time.UnixMilli(nowMillis)
	}
	info := parseAppInfo(appInfoJSON)
	describe := func(pkg string) (string, string) { return usage.Describe(info, pkg) }

	events := stream.FromUsage(rawEvents, current.ActivityCursor, describe)
	media, err := readJournal(mediaPath, "журнал медиа", func(line string) (stream.Event, bool) { return stream.ParseMedia(line, describe) })
	if err != nil {
		return 0, err
	}
	health, err := readJournal(healthPath, "журнал сна и тренировок", func(line string) (stream.Event, bool) { return stream.ParseHealth(line, describe) })
	if err != nil {
		return 0, err
	}
	all := append(append(events, media...), health...)
	batches := stream.Batches(all, deviceID, chatID, timezone)
	for _, batch := range batches {
		id := uuid.NewString()
		payload, err := publish.MarshalType(publish.TypeActivity, id, deviceID, now, batch)
		if err != nil {
			return 0, err
		}
		if err := outbox.Enqueue(current.Seq+1, id, payload); err != nil {
			return 0, err
		}
		current.Seq++
	}
	current.ActivityCursor = stream.Latest(events, current.ActivityCursor)
	if err := state.Save(statePath, current); err != nil {
		return 0, err
	}
	if len(media) > 0 {
		if err := os.Remove(mediaPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return 0, fmt.Errorf("очистка журнала медиа: %w", err)
		}
	}
	if len(health) > 0 {
		if err := os.Remove(healthPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return 0, fmt.Errorf("очистка журнала сна и тренировок: %w", err)
		}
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
		logLocked(worklog.LevelInfo, "collect", fmt.Sprintf("лента: событий %d (экран и приложения %d, медиа %d, сон %d, тренировки %d), пачек %d",
			len(all), counts["events"], counts["media"], counts[stream.KindSleep], counts[stream.KindWorkout], len(batches)))
	}
	return len(all), nil
}

func collectedKind(kind string) string {
	switch kind {
	case stream.KindMedia, stream.KindSleep, stream.KindWorkout:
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
	body["pending"] = outbox.Size()
	body["last_error"] = current.LastError
	body["last_error_at"] = isoTime(current.LastErrorAt)
	if healthStatus != "" {
		body["health"] = json.RawMessage(healthStatus)
	}
	payload, err := publish.MarshalType(publish.TypeHeartbeat, uuid.NewString(), deviceID, now, body)
	sender, chat := publish.NewSender(baseURL, token), chatID
	mu.Unlock()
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
	defer mu.Unlock()
	pending := 0
	if outbox != nil {
		pending = outbox.Size()
	}
	data, _ := json.Marshal(map[string]any{
		"configured":           baseURL != "" && chatID != 0,
		"delivered":            orEmpty(current.Delivered),
		"collected":            orEmpty(current.Collected),
		"pending":              pending,
		"last_error":           current.LastError,
		"last_error_at":        current.LastErrorAt,
		"last_heartbeat_at":    current.LastHeartbeatAt,
		"last_heartbeat_error": current.LastHeartbeatError,
	})
	return string(data)
}

func orEmpty(m map[string]int64) map[string]int64 {
	if m == nil {
		return map[string]int64{}
	}
	return m
}

func readJournal(path, what string, parse func(string) (stream.Event, bool)) ([]stream.Event, error) {
	f, err := os.Open(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", what, err)
	}
	defer f.Close()
	var out []stream.Event
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)
	for scanner.Scan() {
		if ev, ok := parse(scanner.Text()); ok {
			out = append(out, ev)
		}
	}
	return out, scanner.Err()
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
	defer mu.Unlock()
	if outbox == nil {
		return 0
	}
	return outbox.Size()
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
