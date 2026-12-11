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
)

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

	baseURL = url
	token = accessToken
	chatID = chat
	deviceID = device
	if deviceID == "" {
		deviceID = "phone"
	}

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

func Push(rawEvents string, appInfoJSON string, windowSeconds int64, nowMillis int64) error {
	snapshot, sender, box, err := prepare(rawEvents, appInfoJSON, windowSeconds, nowMillis)
	if err != nil {
		return err
	}

	var sendErr error
	if sender.Configured() {
		_, sendErr = box.Flush(sender.Send)
	}

	mu.Lock()
	summary = describe(snapshot, box.Size(), sender.Configured(), sendErr)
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
	for _, batch := range stream.Batches(all, deviceID, chatID, timezone) {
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
	return len(all), nil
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

func describe(s usage.Snapshot, queued int, configured bool, sendErr error) string {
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
