package com.feedoverflow.app

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import java.io.File

/**
 * Process-scoped Media3 disk cache for streaming podcast audio.
 *
 * SimpleCache forbids two instances pointing at the same directory, so this stays
 * alive for the lifetime of the app process rather than being torn down in
 * PodcastPlaybackService.onDestroy().
 */
@OptIn(UnstableApi::class)
object PodcastCache {
    private const val CACHE_DIR_NAME = "podcast_audio"
    private const val MAX_CACHE_BYTES = 300L * 1024L * 1024L // 300 MB LRU

    @Volatile
    private var instance: SimpleCache? = null

    fun get(context: Context): SimpleCache {
        return instance ?: synchronized(this) {
            instance ?: buildCache(context.applicationContext).also { instance = it }
        }
    }

    private fun buildCache(appContext: Context): SimpleCache {
        val dir = File(appContext.cacheDir, CACHE_DIR_NAME)
        val evictor = LeastRecentlyUsedCacheEvictor(MAX_CACHE_BYTES)
        val dbProvider = StandaloneDatabaseProvider(appContext)
        return SimpleCache(dir, evictor, dbProvider)
    }
}
