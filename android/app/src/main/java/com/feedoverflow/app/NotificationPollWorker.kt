package com.feedoverflow.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.net.HttpURLConnection
import java.net.URL

/**
 * Lightweight periodic WorkManager worker that polls GET /api/notifications/since
 * using the WebView's session cookie and posts one independent Android notification
 * per newly published article (never a summary/unread count).
 */
class NotificationPollWorker(
    appContext: Context,
    params: WorkerParameters,
) : Worker(appContext, params) {

    override fun doWork(): Result {
        val ctx = applicationContext
        if (!NativePushPrefs.isEnabled(ctx)) return Result.success()

        val origin = ServerPrefs.extractOrigin(ServerPrefs.getServerUrl(ctx))
            ?: run {
                Log.w(TAG, "skip: invalid server origin")
                return Result.success()
            }
        val cookie = runCatching { CookieManager.getInstance().getCookie(origin) }.getOrNull()
        if (cookie.isNullOrBlank()) {
            Log.w(TAG, "skip: missing session cookie for $origin")
            return Result.success()
        }

        val enabledAtMs = NativePushPrefs.getEnabledAtMs(ctx)
        val watermarkMs = NativePushPrefs.getWatermarkMs(ctx)
        val queryAfter = NotificationPollLogic.computeQueryAfter(enabledAtMs, watermarkMs)

        val url = if (queryAfter > 0L) {
            "$origin$NOTIFICATIONS_API_PATH?after=$queryAfter"
        } else {
            "$origin$NOTIFICATIONS_API_PATH"
        }

        val bodyText = fetchNotificationsJson(ctx, url, cookie) ?: return Result.success()

        val parsed = NotificationPollLogic.parseResponse(bodyText) ?: run {
            Log.w(TAG, "skip: failed to parse notifications JSON")
            return Result.success()
        }
        val update = NotificationPollLogic.reconcile(
            response = parsed,
            currentWatermarkMs = watermarkMs,
            seenIds = NativePushPrefs.getSeenIds(ctx),
        )

        // Persist watermark & seen IDs before posting so a crash or error never replays them.
        NativePushPrefs.savePollState(ctx, update.nextWatermarkMs, update.nextSeenIds)

        if (update.newItems.isEmpty() || AppVisibility.isForeground) {
            return Result.success()
        }

        if (!canPostNotifications(ctx)) {
            Log.w(TAG, "skip: POST_NOTIFICATIONS not granted or notifications disabled")
            return Result.success()
        }

        ensureChannel(ctx)
        val manager = NotificationManagerCompat.from(ctx)
        for (item in update.newItems) {
            postItemNotification(ctx, manager, item)
        }
        Log.i(TAG, "posted ${update.newItems.size} notification(s)")
        return Result.success()
    }

    private fun canPostNotifications(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                ctx,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }
        return NotificationManagerCompat.from(ctx).areNotificationsEnabled()
    }

    private fun postItemNotification(
        ctx: Context,
        manager: NotificationManagerCompat,
        item: NotificationItem,
    ) {
        val notificationId = item.id.hashCode()
        val intent = Intent(ctx, MainActivity::class.java).apply {
            action = PodcastPlaybackService.ACTION_OPEN_ARTICLE
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(PodcastPlaybackService.EXTRA_ARTICLE_ID, item.id)
        }
        val contentIntent = PendingIntent.getActivity(
            ctx,
            notificationId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val title = item.feedName.ifBlank { ctx.getString(R.string.app_name) }
        val body = item.displayTitle

        val notification = NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_feedoverflow)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setAutoCancel(true)
            .setContentIntent(contentIntent)
            .setWhen(if (item.pubTs > 0L) item.pubTs else System.currentTimeMillis())
            .setGroup(NOTIFICATION_GROUP)
            .build()

        try {
            manager.notify(notificationId, notification)
        } catch (_: SecurityException) {
            // Permission revoked concurrently.
        }
    }

    companion object {
        const val CHANNEL_ID = "feed_updates"
        private const val TAG = "NotificationPoll"
        private const val NOTIFICATION_GROUP = "feedoverflow_feed_updates"
        private const val NOTIFICATIONS_API_PATH = "/api/notifications/since"
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 20_000

        private fun fetchNotificationsJson(ctx: Context, url: String, cookie: String): String? {
            var conn: HttpURLConnection? = null
            return try {
                conn = AppCronet.openConnection(ctx, URL(url)).apply {
                    requestMethod = "GET"
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = READ_TIMEOUT_MS
                    useCaches = false
                    setRequestProperty("Cookie", cookie)
                    setRequestProperty("User-Agent", AppCronet.userAgent)
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    // Best-effort (including 401 on expired session): never retry-loop aggressively.
                    Log.w(TAG, "poll HTTP $code for $url")
                    return null
                }
                conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            } catch (e: Exception) {
                Log.w(TAG, "poll request failed for $url", e)
                null
            } finally {
                conn?.disconnect()
            }
        }

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.notification_channel_updates_name),
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = context.getString(R.string.notification_channel_updates_desc)
            }
            manager.createNotificationChannel(channel)
        }
    }
}
