package com.feedoverflow.app

import android.content.Context
import android.webkit.CookieManager
import org.json.JSONObject
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors
import kotlin.math.roundToInt

sealed class ProgressAction {
    data object Skip : ProgressAction()
    data class Save(val seconds: Int) : ProgressAction()
    data object Clear : ProgressAction()
}

/**
 * Mirrors client/src/lib/playbackProgress.ts so background playback in PodcastPlaybackService
 * persists resume timestamps to SQLite using the WebView's session cookie.
 */
class ProgressReporter(
    context: Context,
    private val cookieProvider: (String) -> String? = defaultCookieProvider,
) {
    private val appContext = context.applicationContext
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var lastClearedEpisodeId: String? = null

    fun report(serverOrigin: String?, episodeId: String, positionSec: Double, durationSec: Double) {
        val origin = ServerPrefs.extractOrigin(serverOrigin) ?: return
        if (episodeId.isBlank()) return

        when (val action = decideProgressAction(positionSec, durationSec)) {
            is ProgressAction.Skip -> return
            is ProgressAction.Save -> {
                lastClearedEpisodeId = null
                sendSave(origin, episodeId, action.seconds, durationSec)
            }
            is ProgressAction.Clear -> {
                if (lastClearedEpisodeId != episodeId) {
                    lastClearedEpisodeId = episodeId
                    sendDelete(origin, episodeId)
                }
            }
        }
    }

    fun clear(serverOrigin: String?, episodeId: String) {
        val origin = ServerPrefs.extractOrigin(serverOrigin) ?: return
        if (episodeId.isBlank()) return
        lastClearedEpisodeId = episodeId
        sendDelete(origin, episodeId)
    }

    fun resetClearedState() {
        lastClearedEpisodeId = null
    }

    fun shutdown() {
        executor.shutdown()
    }

    private fun sendSave(origin: String, episodeId: String, seconds: Int, durationSec: Double) {
        val safeDuration = if (durationSec.isFinite() && durationSec > 0.0) durationSec else 0.0
        val bodyBytes = JSONObject().apply {
            put("id", episodeId)
            put("position", seconds)
            put("duration", safeDuration)
        }.toString().toByteArray(Charsets.UTF_8)

        enqueueBestEffort(
            url = "$origin$PROGRESS_API_PATH",
            origin = origin,
            method = "POST",
            bodyBytes = bodyBytes,
        )
    }

    private fun sendDelete(origin: String, episodeId: String) {
        val encodedId = URLEncoder.encode(episodeId, Charsets.UTF_8.name())
        enqueueBestEffort(
            url = "$origin$PROGRESS_API_PATH/$encodedId",
            origin = origin,
            method = "DELETE",
            bodyBytes = null,
        )
    }

    private fun enqueueBestEffort(
        url: String,
        origin: String,
        method: String,
        bodyBytes: ByteArray?,
    ) {
        val cookie = runCatching { cookieProvider(origin) }.getOrNull()
        runCatching {
            executor.execute {
                var conn: java.net.HttpURLConnection? = null
                try {
                    conn = AppCronet.openConnection(appContext, URL(url)).apply {
                        requestMethod = method
                        connectTimeout = CONNECT_TIMEOUT_MS
                        readTimeout = READ_TIMEOUT_MS
                        useCaches = false
                        setRequestProperty("User-Agent", AppCronet.userAgent)
                        if (!cookie.isNullOrBlank()) {
                            setRequestProperty("Cookie", cookie)
                        }
                        if (bodyBytes != null) {
                            doOutput = true
                            setRequestProperty("Content-Type", JSON_CONTENT_TYPE)
                            setFixedLengthStreamingMode(bodyBytes.size)
                            outputStream.use { it.write(bodyBytes) }
                        }
                    }
                    // Trigger the request and drain/ignore the response body.
                    val code = conn.responseCode
                    val stream = if (code in 200..399) conn.inputStream else conn.errorStream
                    stream?.use { it.readBytes() }
                } catch (_: Exception) {
                    // Best-effort sync: never disrupt audio playback on offline/timeout errors.
                } finally {
                    conn?.disconnect()
                }
            }
        }
    }

    companion object {
        const val MIN_RESUME_SECONDS = 15.0
        const val END_MARGIN_SECONDS = 20.0

        private const val PROGRESS_API_PATH = "/api/podcast-progress"
        private const val JSON_CONTENT_TYPE = "application/json; charset=utf-8"
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 20_000

        private val defaultCookieProvider: (String) -> String? = { origin ->
            CookieManager.getInstance().getCookie(origin)
        }

        fun decideProgressAction(positionSec: Double, durationSec: Double): ProgressAction {
            if (!positionSec.isFinite() || positionSec <= 0.0) {
                return ProgressAction.Skip
            }
            if (durationSec.isFinite() && durationSec > 0.0 && positionSec > durationSec - END_MARGIN_SECONDS) {
                return ProgressAction.Clear
            }
            if (positionSec < MIN_RESUME_SECONDS) {
                return ProgressAction.Skip
            }
            return ProgressAction.Save(positionSec.roundToInt())
        }
    }
}
