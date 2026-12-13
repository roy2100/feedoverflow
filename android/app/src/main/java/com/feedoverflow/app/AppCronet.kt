package com.feedoverflow.app

import android.content.Context
import android.util.Log
import org.chromium.net.CronetEngine
import java.net.HttpURLConnection
import java.net.URL

/**
 * Process-scoped embedded Chromium Cronet engine shared across ExoPlayer streaming,
 * podcast progress sync, WorkManager notification polling, and image fetches.
 *
 * Kept alive for the lifetime of the process (like PodcastCache) so services and workers
 * share one HTTP/2+QUIC connection pool and never race on shutdown/re-init.
 */
object AppCronet {
    private const val TAG = "AppCronet"

    val userAgent: String
        get() = "FeedOverflow-Android/${BuildConfig.VERSION_NAME}"

    @Volatile
    private var initialized = false

    @Volatile
    private var engine: CronetEngine? = null

    fun get(context: Context): CronetEngine? {
        if (initialized) return engine
        return synchronized(this) {
            if (!initialized) {
                engine = runCatching {
                    CronetEngine.Builder(context.applicationContext)
                        .enableHttp2(true)
                        .enableQuic(true)
                        .setUserAgent(userAgent)
                        .build()
                }.onFailure { err ->
                    Log.w(TAG, "Cronet unavailable, falling back to platform stack", err)
                }.getOrNull()
                initialized = true
            }
            engine
        }
    }

    fun openConnection(context: Context, url: URL): HttpURLConnection {
        val cronet = get(context)
        return if (cronet != null) {
            cronet.openConnection(url) as HttpURLConnection
        } else {
            url.openConnection() as HttpURLConnection
        }
    }
}
