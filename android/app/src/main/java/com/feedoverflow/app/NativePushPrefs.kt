package com.feedoverflow.app

import android.content.Context
import org.json.JSONArray

/**
 * Local state for the Android WorkManager notification poller.
 * Kept strictly client-side so the server stays stateless and feeds.last_notified_ts
 * remains owned exclusively by the server-side Web Push poller.
 */
object NativePushPrefs {
    private const val PREFS_NAME = "feedoverflow_native_push_prefs"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_USER_DISABLED = "user_disabled"
    private const val KEY_STARTUP_PROMPT_SHOWN = "startup_prompt_shown"
    private const val KEY_ENABLED_AT_MS = "enabled_at_ms"
    private const val KEY_WATERMARK_MS = "watermark_ms"
    private const val KEY_SEEN_IDS = "seen_ids_json"

    const val MAX_SEEN_IDS = 200

    fun isEnabled(context: Context): Boolean {
        return prefs(context).getBoolean(KEY_ENABLED, false)
    }

    fun isExplicitlyDisabled(context: Context): Boolean {
        return prefs(context).getBoolean(KEY_USER_DISABLED, false)
    }

    fun wasStartupPromptShown(context: Context): Boolean {
        return prefs(context).getBoolean(KEY_STARTUP_PROMPT_SHOWN, false)
    }

    fun markStartupPromptShown(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_STARTUP_PROMPT_SHOWN, true)
            .apply()
    }

    fun enable(context: Context, nowMs: Long = System.currentTimeMillis()) {
        val p = prefs(context)
        val currentWatermark = p.getLong(KEY_WATERMARK_MS, 0L)
        val seed = maxOf(nowMs, currentWatermark)
        p.edit()
            .putBoolean(KEY_ENABLED, true)
            .putBoolean(KEY_USER_DISABLED, false)
            .putLong(KEY_ENABLED_AT_MS, nowMs)
            .putLong(KEY_WATERMARK_MS, seed)
            .apply()
    }

    fun disable(context: Context, explicit: Boolean = false) {
        val editor = prefs(context).edit()
            .putBoolean(KEY_ENABLED, false)
        if (explicit) {
            editor.putBoolean(KEY_USER_DISABLED, true)
        }
        editor.apply()
    }

    fun getEnabledAtMs(context: Context): Long {
        return prefs(context).getLong(KEY_ENABLED_AT_MS, 0L)
    }

    fun getWatermarkMs(context: Context): Long {
        return prefs(context).getLong(KEY_WATERMARK_MS, 0L)
    }

    fun getSeenIds(context: Context): List<String> {
        val raw = prefs(context).getString(KEY_SEEN_IDS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val out = ArrayList<String>(arr.length())
            for (i in 0 until arr.length()) {
                val id = arr.optString(i, "").trim()
                if (id.isNotEmpty()) out.add(id)
            }
            out
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun savePollState(context: Context, watermarkMs: Long, seenIds: List<String>) {
        val bounded = if (seenIds.size > MAX_SEEN_IDS) {
            seenIds.takeLast(MAX_SEEN_IDS)
        } else {
            seenIds
        }
        val arr = JSONArray()
        for (id in bounded) arr.put(id)
        prefs(context).edit()
            .putLong(KEY_WATERMARK_MS, watermarkMs)
            .putString(KEY_SEEN_IDS, arr.toString())
            .apply()
    }

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
}
