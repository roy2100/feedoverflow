package com.feedoverflow.app

import org.json.JSONObject

data class NotificationItem(
    val id: String,
    val feedId: String,
    val feedName: String,
    val title: String,
    val titleZh: String,
    val pubTs: Long,
) {
    /** Matches the web article list: prefer translated title when present. */
    val displayTitle: String
        get() = titleZh.ifBlank { title }
}

data class NotificationResponse(
    val items: List<NotificationItem>,
    val serverTime: Long,
)

data class PollStateUpdate(
    val newItems: List<NotificationItem>,
    val nextWatermarkMs: Long,
    val nextSeenIds: List<String>,
)

enum class NativePushStartupAction {
    NONE,
    KEEP_SCHEDULED,
    AUTO_ENABLE,
    REQUEST_PERMISSION,
}

/**
 * Pure JVM logic for the lightweight native notification poller so watermark
 * math, overlap deduplication, and JSON parsing can be unit tested directly.
 */
object NotificationPollLogic {
    /**
     * Decides how Android native push should initialize on launch.
     * Unlike Web Push (which requires a user gesture to request permission), Android
     * enables native push by default unless the user explicitly opted out in-app.
     */
    fun decideStartupAction(
        enabled: Boolean,
        explicitlyDisabled: Boolean,
        canPostNotifications: Boolean,
        needsRuntimePermission: Boolean,
        startupPromptShown: Boolean,
    ): NativePushStartupAction {
        if (explicitlyDisabled) return NativePushStartupAction.NONE
        if (enabled) return NativePushStartupAction.KEEP_SCHEDULED
        if (canPostNotifications) return NativePushStartupAction.AUTO_ENABLE
        if (needsRuntimePermission && !startupPromptShown) {
            return NativePushStartupAction.REQUEST_PERMISSION
        }
        return NativePushStartupAction.NONE
    }
    /**
     * Overlap lookback window (30 min > server's 15 min poller interval).
     * When Feed A publishes at 10:05 (advancing the global watermark) and Feed B's
     * 10:02 article is fetched at 10:12, querying `watermark - 30m` still surfaces
     * Feed B while local `seenIds` drops Feed A's already-notified item.
     */
    const val OVERLAP_WINDOW_MS = 30L * 60_000L

    fun computeQueryAfter(enabledAtMs: Long, watermarkMs: Long): Long {
        if (watermarkMs <= 0L) return 0L
        val overlapped = (watermarkMs - OVERLAP_WINDOW_MS).coerceAtLeast(0L)
        return maxOf(enabledAtMs, overlapped)
    }

    fun parseResponse(rawJson: String): NotificationResponse? {
        return try {
            val root = JSONObject(rawJson)
            val serverTime = root.optLong("serverTime", 0L)
            val arr = root.optJSONArray("items")
            val items = mutableListOf<NotificationItem>()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val id = obj.optString("id", "").trim()
                    val title = obj.optString("title", "").trim()
                    if (id.isEmpty() || title.isEmpty()) continue
                    items.add(
                        NotificationItem(
                            id = id,
                            feedId = obj.optString("feedId", "").trim(),
                            feedName = obj.optString("feedName", "").trim(),
                            title = title,
                            titleZh = obj.optString("titleZh", "").trim(),
                            pubTs = obj.optLong("pubTs", 0L),
                        ),
                    )
                }
            }
            NotificationResponse(items = items, serverTime = serverTime)
        } catch (_: Exception) {
            null
        }
    }

    fun reconcile(
        response: NotificationResponse,
        currentWatermarkMs: Long,
        seenIds: List<String>,
        maxSeenIds: Int = NativePushPrefs.MAX_SEEN_IDS,
    ): PollStateUpdate {
        // First poll without a watermark simply seeds from serverTime.
        if (currentWatermarkMs <= 0L) {
            return PollStateUpdate(
                newItems = emptyList(),
                nextWatermarkMs = response.serverTime.coerceAtLeast(0L),
                nextSeenIds = seenIds,
            )
        }

        val seenSet = LinkedHashSet<String>(seenIds)
        val fresh = mutableListOf<NotificationItem>()
        var nextWatermark = currentWatermarkMs

        for (item in response.items) {
            if (item.pubTs > nextWatermark) {
                nextWatermark = item.pubTs
            }
            if (seenSet.add(item.id)) {
                fresh.add(item)
            }
        }

        val nextSeen = if (seenSet.size > maxSeenIds) {
            seenSet.toList().takeLast(maxSeenIds)
        } else {
            seenSet.toList()
        }

        return PollStateUpdate(
            newItems = fresh,
            nextWatermarkMs = nextWatermark,
            nextSeenIds = nextSeen,
        )
    }
}
