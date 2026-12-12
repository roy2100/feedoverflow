package com.feedoverflow.app

import android.webkit.CookieManager
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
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
    private val httpClient: OkHttpClient,
    private val cookieProvider: (String) -> String? = defaultCookieProvider,
) {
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

    private fun sendSave(origin: String, episodeId: String, seconds: Int, durationSec: Double) {
        val safeDuration = if (durationSec.isFinite() && durationSec > 0.0) durationSec else 0.0
        val bodyJson = JSONObject().apply {
            put("id", episodeId)
            put("position", seconds)
            put("duration", safeDuration)
        }.toString()

        val requestBuilder = Request.Builder()
            .url("$origin$PROGRESS_API_PATH")
            .post(bodyJson.toRequestBody(JSON_MEDIA_TYPE))

        attachCookie(requestBuilder, origin)
        enqueueBestEffort(requestBuilder.build())
    }

    private fun sendDelete(origin: String, episodeId: String) {
        val encodedId = URLEncoder.encode(episodeId, Charsets.UTF_8.name())
        val requestBuilder = Request.Builder()
            .url("$origin$PROGRESS_API_PATH/$encodedId")
            .delete()

        attachCookie(requestBuilder, origin)
        enqueueBestEffort(requestBuilder.build())
    }

    private fun attachCookie(builder: Request.Builder, origin: String) {
        val cookie = runCatching { cookieProvider(origin) }.getOrNull()
        if (!cookie.isNullOrBlank()) {
            builder.header("Cookie", cookie)
        }
    }

    private fun enqueueBestEffort(request: Request) {
        try {
            httpClient.newCall(request).enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    // Best-effort sync: never disrupt audio playback on offline/timeout errors.
                }

                override fun onResponse(call: Call, response: Response) {
                    response.close()
                }
            })
        } catch (_: Exception) {
            // Swallow unexpected client shutdown / dispatch failures.
        }
    }

    companion object {
        const val MIN_RESUME_SECONDS = 15.0
        const val END_MARGIN_SECONDS = 20.0

        private const val PROGRESS_API_PATH = "/api/podcast-progress"
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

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
