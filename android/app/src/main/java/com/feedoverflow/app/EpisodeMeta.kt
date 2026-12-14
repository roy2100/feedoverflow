package com.feedoverflow.app

import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import org.json.JSONObject

data class EpisodeMeta(
    val id: String,
    val title: String,
    val feedName: String,
    val audioUrl: String,
    val audioDuration: String = "",
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put(KEY_ID, id)
        put(KEY_TITLE, title)
        put(KEY_FEED_NAME, feedName)
        put(KEY_AUDIO_URL, audioUrl)
        put(KEY_AUDIO_DURATION, audioDuration)
    }

    fun toBundle(): Bundle = Bundle().apply {
        putString(KEY_ID, id)
        putString(KEY_TITLE, title)
        putString(KEY_FEED_NAME, feedName)
        putString(KEY_AUDIO_URL, audioUrl)
        putString(KEY_AUDIO_DURATION, audioDuration)
    }

    fun toMediaItem(artworkData: ByteArray? = null): MediaItem {
        val metadataBuilder = MediaMetadata.Builder()
            .setTitle(title)
            .setArtist(feedName)
            .setMediaType(MediaMetadata.MEDIA_TYPE_PODCAST_EPISODE)
            .setExtras(toBundle())
        if (artworkData != null && artworkData.isNotEmpty()) {
            metadataBuilder.setArtworkData(artworkData, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
        }
        return MediaItem.Builder()
            .setMediaId(id)
            .setUri(audioUrl)
            .setMediaMetadata(metadataBuilder.build())
            .build()
    }

    companion object {
        const val KEY_ID = "id"
        const val KEY_TITLE = "title"
        const val KEY_FEED_NAME = "feedName"
        const val KEY_AUDIO_URL = "audioUrl"
        const val KEY_AUDIO_DURATION = "audioDuration"

        fun fromJson(json: JSONObject?): EpisodeMeta? {
            if (json == null) return null
            val id = json.optString(KEY_ID, "").trim()
            val audioUrl = json.optString(KEY_AUDIO_URL, "").trim()
            if (id.isEmpty() || audioUrl.isEmpty()) return null
            return EpisodeMeta(
                id = id,
                title = json.optString(KEY_TITLE, ""),
                feedName = json.optString(KEY_FEED_NAME, ""),
                audioUrl = audioUrl,
                audioDuration = json.optString(KEY_AUDIO_DURATION, ""),
            )
        }

        fun fromBundle(bundle: Bundle?): EpisodeMeta? {
            if (bundle == null) return null
            val id = bundle.getString(KEY_ID)?.trim().orEmpty()
            val audioUrl = bundle.getString(KEY_AUDIO_URL)?.trim().orEmpty()
            if (id.isEmpty() || audioUrl.isEmpty()) return null
            return EpisodeMeta(
                id = id,
                title = bundle.getString(KEY_TITLE).orEmpty(),
                feedName = bundle.getString(KEY_FEED_NAME).orEmpty(),
                audioUrl = audioUrl,
                audioDuration = bundle.getString(KEY_AUDIO_DURATION).orEmpty(),
            )
        }

        fun fromMediaMetadata(
            metadata: MediaMetadata?,
            fallbackMediaId: String? = null,
            fallbackUri: String? = null,
        ): EpisodeMeta? {
            fromBundle(metadata?.extras)?.let { return it }
            val id = fallbackMediaId?.trim().orEmpty()
            val audioUrl = fallbackUri?.trim().orEmpty()
            if (id.isEmpty() || audioUrl.isEmpty()) return null
            return EpisodeMeta(
                id = id,
                title = metadata?.title?.toString().orEmpty(),
                feedName = metadata?.artist?.toString().orEmpty(),
                audioUrl = audioUrl,
                audioDuration = "",
            )
        }

        fun fromMediaItem(item: MediaItem?): EpisodeMeta? {
            if (item == null) return null
            return fromMediaMetadata(
                metadata = item.mediaMetadata,
                fallbackMediaId = item.mediaId,
                fallbackUri = item.localConfiguration?.uri?.toString(),
            )
        }
    }
}

data class PlayEpisodeRequest(
    val episode: EpisodeMeta,
    val startAtSec: Double,
    val speed: Double,
) {
    companion object {
        fun fromJson(rawJson: String): PlayEpisodeRequest? {
            val json = try {
                JSONObject(rawJson)
            } catch (_: Exception) {
                return null
            }
            val episode = EpisodeMeta.fromJson(json) ?: return null
            val startAt = json.optDouble("startAt", 0.0)
                .takeIf { it.isFinite() && it >= 0.0 } ?: 0.0
            val speed = json.optDouble("speed", 1.0)
                .takeIf { it.isFinite() && it > 0.0 } ?: 1.0
            return PlayEpisodeRequest(
                episode = episode,
                startAtSec = startAt,
                speed = speed.coerceIn(0.5, 3.0),
            )
        }
    }
}
