package publish

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const ingestPath = "/ingest/v1/phone-usage"

var (
	connectTimeout = 20 * time.Second
	answerTimeout  = 60 * time.Second
	requestTimeout = 2 * time.Minute
)

var transports sync.Map

type limits struct{ connect, answer time.Duration }

func transport() *http.Transport {
	key := limits{connectTimeout, answerTimeout}
	if found, ok := transports.Load(key); ok {
		return found.(*http.Transport)
	}
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.DialContext = (&net.Dialer{Timeout: key.connect, KeepAlive: 30 * time.Second}).DialContext
	t.TLSHandshakeTimeout = key.connect
	t.ResponseHeaderTimeout = key.answer
	found, _ := transports.LoadOrStore(key, t)
	return found.(*http.Transport)
}

type Sender struct {
	baseURL string
	token   string
	client  *http.Client
}

func NewSender(baseURL, token string) *Sender {
	return &Sender{
		baseURL: normalizeURL(baseURL),
		token:   strings.TrimSpace(token),
		client:  &http.Client{Timeout: requestTimeout, Transport: transport()},
	}
}

func normalizeURL(raw string) string {
	base := strings.TrimSpace(raw)
	if i := strings.Index(base, "://"); i > 0 {
		base = strings.ToLower(base[:i]) + base[i:]
	}
	return strings.TrimRight(base, "/")
}

func (s *Sender) Configured() bool {
	return s.baseURL != ""
}

func (s *Sender) Send(payload []byte) error {
	if !s.Configured() {
		return fmt.Errorf("адрес сервера не задан")
	}
	req, err := http.NewRequest(http.MethodPost, s.baseURL+ingestPath, bytes.NewReader(payload))
	if err != nil {
		return fmt.Errorf("формирование запроса: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if s.token != "" {
		req.Header.Set("Authorization", "Bearer "+s.token)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("отправка: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
		return &HTTPError{Status: resp.StatusCode, Text: resp.Status, Body: strings.TrimSpace(string(body))}
	}
	return nil
}

// HTTPError is a non-2xx answer of the bot.
type HTTPError struct {
	Status int
	Text   string
	Body   string
}

func (e *HTTPError) Error() string {
	if e.Body != "" {
		return fmt.Sprintf("сервер ответил %s: %s", e.Text, e.Body)
	}
	return "сервер ответил " + e.Text
}

// Permanent tells whether resending the same payload can never succeed: the bot rejected the
// payload itself (bad event, too large), not the token or its own state. Such a payload is dropped
// so it does not block everything queued after it.
func Permanent(err error) bool {
	var h *HTTPError
	if !errors.As(err, &h) {
		return false
	}
	switch h.Status {
	case http.StatusBadRequest, http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity:
		return true
	}
	return false
}
