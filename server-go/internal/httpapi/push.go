package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"rss-reader/server-go/internal/httpx"
	"rss-reader/server-go/internal/push"
	"rss-reader/server-go/internal/store"
)

const (
	// notificationMaxLookback clamps how far back GET /api/notifications/since
	// reaches so a device returning after days offline never replays stale news.
	notificationMaxLookback = 24 * time.Hour
	// notificationMaxTotal bounds one pull batch across all feeds so enabling
	// several high-volume feeds at once cannot flood the notification shade.
	notificationMaxTotal = 15
)

// getPushKey hands the client the VAPID public key it must pass to
// PushManager.subscribe(), generating the keypair on first request. Also reports
// whether any device is registered, so the UI can explain a feed toggle that is
// on but has nowhere to push.
func (s *Server) getPushKey(w http.ResponseWriter, _ *http.Request) {
	if s.Push == nil {
		httpx.WriteJSON(w, http.StatusServiceUnavailable, map[string]any{
			"error": "push not configured",
		})
		return
	}
	key, err := s.Push.PublicKey()
	if err != nil {
		serverError(w, err)
		return
	}
	n, err := store.SubscriptionCount(s.DB.Reader())
	if err != nil {
		serverError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"publicKey": key, "devices": n})
}

// subscriptionBody is the browser's PushSubscription.toJSON() shape, posted
// verbatim by the client.
type subscriptionBody struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

// postPushSubscribe registers (or refreshes) this device's push endpoint.
func (s *Server) postPushSubscribe(w http.ResponseWriter, r *http.Request) {
	var body subscriptionBody
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil ||
		body.Endpoint == "" || body.Keys.P256dh == "" || body.Keys.Auth == "" {
		httpx.WriteJSON(w, http.StatusBadRequest, map[string]any{
			"error": "endpoint and keys required",
		})
		return
	}
	sub := store.Subscription{
		Endpoint:  body.Endpoint,
		P256dh:    body.Keys.P256dh,
		Auth:      body.Keys.Auth,
		UserAgent: r.UserAgent(),
	}
	if err := store.SaveSubscription(s.DB.Writer(), sub, time.Now().UnixMilli()); err != nil {
		serverError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// postPushUnsubscribe drops one device's endpoint. Unknown endpoints are a no-op:
// the client's goal (this device receives nothing) is already satisfied.
func (s *Server) postPushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Endpoint string `json:"endpoint"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Endpoint == "" {
		httpx.WriteJSON(w, http.StatusBadRequest, map[string]any{"error": "endpoint required"})
		return
	}
	if err := store.DeleteSubscription(s.DB.Writer(), body.Endpoint); err != nil {
		serverError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// getNotificationsSince serves pull-based notifications for thin clients that
// cannot host Web Push (the Android WebView shell). It is strictly read-only
// and never mutates feeds.last_notified_ts, which belongs to the server-side
// Web Push poller.
//
// When `after` is missing, non-positive, invalid, or ahead of server time, it
// returns an empty list with `serverTime` so a fresh client can seed its local
// watermark without replaying historical articles.
func (s *Server) getNotificationsSince(w http.ResponseWriter, r *http.Request) {
	now := time.Now().UnixMilli()
	afterRaw := strings.TrimSpace(r.URL.Query().Get("after"))
	after, err := strconv.ParseInt(afterRaw, 10, 64)
	if afterRaw == "" || err != nil || after <= 0 || after >= now {
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"items":      []store.NotificationItem{},
			"serverTime": now,
		})
		return
	}
	if minAfter := now - notificationMaxLookback.Milliseconds(); after < minAfter {
		after = minAfter
	}
	items, err := store.PushArticlesSince(s.DB.Reader(), after, now, push.MaxPerFeed, notificationMaxTotal)
	if err != nil {
		serverError(w, err)
		return
	}
	if items == nil {
		items = []store.NotificationItem{}
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"items":      items,
		"serverTime": now,
	})
}
