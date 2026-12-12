package httpapi

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"

	"rss-reader/server-go/internal/model"
	"rss-reader/server-go/internal/push"
	"rss-reader/server-go/internal/store"
)

func quietLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, &slog.HandlerOptions{Level: slog.LevelError}))
}

// pushState reads a feed's opt-in + watermark straight from the DB.
func pushState(t *testing.T, s *Server, id string) (enabled bool, watermarked bool) {
	t.Helper()
	var mark any
	if err := s.DB.Reader().QueryRow(
		`SELECT push_enabled, last_notified_ts FROM feeds WHERE id = ?`, id).
		Scan(&enabled, &mark); err != nil {
		t.Fatalf("pushState %q: %v", id, err)
	}
	return enabled, mark != nil
}

func TestPatchFeedTogglesPush(t *testing.T) {
	s := newFeedsServer(t, fakeParse("F"))
	h := s.NewLocalRouter()
	if _, err := s.DB.Writer().Exec(
		`INSERT INTO feeds (id,name,url) VALUES ('f1','Feed','https://f/rss')`); err != nil {
		t.Fatal(err)
	}

	// Default is off, with no watermark.
	if on, marked := pushState(t, s, "f1"); on || marked {
		t.Fatalf("default state: enabled=%v watermarked=%v, want both false", on, marked)
	}

	// Push-only body: no name required.
	if rec := do(h, "PATCH", "/api/feeds/f1", `{"push_enabled":true}`, jsonHdr()); rec.Code != 200 {
		t.Fatalf("enable: got %d", rec.Code)
	}
	on, marked := pushState(t, s, "f1")
	if !on || !marked {
		t.Fatalf("after enable: enabled=%v watermarked=%v, want both true", on, marked)
	}

	// Rename-only body (the original contract, still what MCP rename_feed sends)
	// must leave the push opt-in alone.
	if rec := do(h, "PATCH", "/api/feeds/f1", `{"name":"Renamed"}`, jsonHdr()); rec.Code != 200 {
		t.Fatalf("rename: got %d", rec.Code)
	}
	if name, _, _ := feedRow(t, s, "f1"); name != "Renamed" {
		t.Fatalf("rename did not apply: %q", name)
	}
	if on, _ = pushState(t, s, "f1"); !on {
		t.Fatal("rename cleared push_enabled")
	}

	// And a push-only body must not disturb the name.
	if rec := do(h, "PATCH", "/api/feeds/f1", `{"push_enabled":false}`, jsonHdr()); rec.Code != 200 {
		t.Fatalf("disable: got %d", rec.Code)
	}
	if name, _, _ := feedRow(t, s, "f1"); name != "Renamed" {
		t.Fatalf("push toggle changed the name: %q", name)
	}
	if on, _ = pushState(t, s, "f1"); on {
		t.Fatal("disable did not apply")
	}

	// Empty body is still a 400, and an unknown feed still 404s.
	if rec := do(h, "PATCH", "/api/feeds/f1", `{}`, jsonHdr()); rec.Code != 400 {
		t.Fatalf("empty body: want 400, got %d", rec.Code)
	}
	if rec := do(h, "PATCH", "/api/feeds/nope", `{"push_enabled":true}`, jsonHdr()); rec.Code != 404 {
		t.Fatalf("unknown feed: want 404, got %d", rec.Code)
	}
}

func TestPushKeyIsStableAndSubscribeRoundTrips(t *testing.T) {
	s := newFeedsServer(t, fakeParse("F"))
	s.Push = &push.Sender{DB: s.DB, Log: quietLogger(), Subject: "https://example.test"}
	h := s.NewLocalRouter()

	rec := do(h, "GET", "/api/push/key", "", nil)
	if rec.Code != 200 {
		t.Fatalf("key: got %d", rec.Code)
	}
	var first struct {
		PublicKey string `json:"publicKey"`
		Devices   int    `json:"devices"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if first.PublicKey == "" || first.Devices != 0 {
		t.Fatalf("key response: %+v", first)
	}

	// The keypair must survive across calls — regenerating it would invalidate
	// every device already subscribed against the old public key.
	rec = do(h, "GET", "/api/push/key", "", nil)
	var second struct {
		PublicKey string `json:"publicKey"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &second); err != nil {
		t.Fatal(err)
	}
	if second.PublicKey != first.PublicKey {
		t.Fatal("public key changed between calls")
	}

	// Incomplete subscriptions are rejected rather than stored half-formed.
	if rec = do(h, "POST", "/api/push/subscribe",
		`{"endpoint":"https://push.example/x"}`, jsonHdr()); rec.Code != 400 {
		t.Fatalf("keyless subscribe: want 400, got %d", rec.Code)
	}

	body := `{"endpoint":"https://push.example/x","keys":{"p256dh":"pk","auth":"au"}}`
	if rec = do(h, "POST", "/api/push/subscribe", body, jsonHdr()); rec.Code != 200 {
		t.Fatalf("subscribe: got %d", rec.Code)
	}
	subs, err := store.ListSubscriptions(s.DB.Reader())
	if err != nil || len(subs) != 1 {
		t.Fatalf("subscriptions: %+v err %v", subs, err)
	}

	if rec = do(h, "POST", "/api/push/unsubscribe",
		`{"endpoint":"https://push.example/x"}`, jsonHdr()); rec.Code != 200 {
		t.Fatalf("unsubscribe: got %d", rec.Code)
	}
	if subs, err = store.ListSubscriptions(s.DB.Reader()); err != nil || len(subs) != 0 {
		t.Fatalf("after unsubscribe: %+v err %v", subs, err)
	}
}

// Without a Sender the push routes must answer 503 rather than panicking.
func TestPushKeyWithoutSender(t *testing.T) {
	s := newFeedsServer(t, fakeParse("F"))
	if rec := do(s.NewLocalRouter(), "GET", "/api/push/key", "", nil); rec.Code != 503 {
		t.Fatalf("want 503, got %d", rec.Code)
	}
}

// The push deep link needs one article by id, content included — the article a
// notification names is usually not in whatever list the app has loaded.
func TestGetArticleByID(t *testing.T) {
	s := newFeedsServer(t, fakeParse("F"))
	h := s.NewLocalRouter()
	if _, err := s.DB.Writer().Exec(
		`INSERT INTO article_states (article_id, feed_id, feed_name, title, link, pub_date, pub_ts, summary, content, is_starred)
		 VALUES ('a1','f1','Feed','Title','https://x/a1','Fri, 01 Aug 2025 00:30:00 GMT',1754008200000,'Sum','Body',1)`,
	); err != nil {
		t.Fatal(err)
	}

	rec := do(h, "GET", "/api/articles/a1", "", nil)
	if rec.Code != 200 {
		t.Fatalf("got %d", rec.Code)
	}
	var body struct {
		Article model.Article `json:"article"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Article.ID != "a1" || body.Article.Title != "Title" {
		t.Fatalf("article: %+v", body.Article)
	}
	// Content is included: the reader pane renders straight from this response,
	// unlike the list endpoints which strip it.
	if body.Article.Content != "Body" {
		t.Fatalf("content: %q", body.Article.Content)
	}
	if !body.Article.IsStarred {
		t.Fatal("is_starred lost")
	}
	// pub_date is normalized like every other article response.
	if !strings.HasPrefix(body.Article.PubDate, "2025-08-01T") {
		t.Fatalf("pubDate not normalized: %q", body.Article.PubDate)
	}

	// A stale notification (or an article the size cap trimmed) must 404, not 500.
	if rec = do(h, "GET", "/api/articles/gone", "", nil); rec.Code != 404 {
		t.Fatalf("missing article: want 404, got %d", rec.Code)
	}
}

func TestGetNotificationsSince(t *testing.T) {
	s := newFeedsServer(t, fakeParse("F"))
	h := s.NewLocalRouter()
	now := time.Now().UnixMilli()

	if _, err := s.DB.Writer().Exec(
		`INSERT INTO feeds (id, name, url, push_enabled) VALUES
		 ('f1', 'Enabled', 'https://e/rss', 1),
		 ('f2', 'Disabled', 'https://d/rss', 0)`,
	); err != nil {
		t.Fatal(err)
	}
	// One very old item (>24h ago), one recent item, one future item, one from disabled feed.
	if _, err := s.DB.Writer().Exec(
		`INSERT INTO article_states (article_id, feed_id, feed_name, title, title_zh, link, pub_date, pub_ts) VALUES
		 ('stale', 'f1', 'Enabled', 'Stale', '', 'https://e/0', '', ?),
		 ('fresh', 'f1', 'Enabled', 'Fresh', '新鲜文章', 'https://e/1', '', ?),
		 ('future', 'f1', 'Enabled', 'Future', '', 'https://e/2', '', ?),
		 ('muted', 'f2', 'Disabled', 'Muted', '', 'https://d/1', '', ?)`,
		now-48*time.Hour.Milliseconds(),
		now-5*time.Minute.Milliseconds(),
		now+time.Hour.Milliseconds(),
		now-2*time.Minute.Milliseconds(),
	); err != nil {
		t.Fatal(err)
	}

	type respShape struct {
		Items      []store.NotificationItem `json:"items"`
		ServerTime int64                    `json:"serverTime"`
	}

	// Missing `after` returns empty items + serverTime for initial watermark seeding.
	rec := do(h, "GET", "/api/notifications/since", "", nil)
	if rec.Code != 200 {
		t.Fatalf("seed call: got %d", rec.Code)
	}
	var seed respShape
	if err := json.Unmarshal(rec.Body.Bytes(), &seed); err != nil {
		t.Fatal(err)
	}
	if len(seed.Items) != 0 || seed.ServerTime <= 0 {
		t.Fatalf("seed response: %+v", seed)
	}

	// An ancient `after` is clamped to 24h so stale articles are never replayed.
	rec = do(h, "GET", fmt.Sprintf("/api/notifications/since?after=%d", now-72*time.Hour.Milliseconds()), "", nil)
	if rec.Code != 200 {
		t.Fatalf("poll call: got %d", rec.Code)
	}
	var got respShape
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Items) != 1 || got.Items[0].ID != "fresh" || got.Items[0].TitleZh != "新鲜文章" {
		t.Fatalf("unexpected items: %+v", got.Items)
	}
}
