package com.feedoverflow.app

import android.content.Context

object PodcastPrefs {
    private const val PREFS_NAME = "feedoverflow_podcast_prefs"
    private const val KEY_SKIP_SILENCE = "skip_silence"

    fun isSkipSilenceEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_SKIP_SILENCE, false)
    }

    fun setSkipSilenceEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_SKIP_SILENCE, enabled)
            .apply()
    }
}
