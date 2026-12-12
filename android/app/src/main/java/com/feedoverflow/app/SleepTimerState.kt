package com.feedoverflow.app

import kotlin.math.ceil

enum class SleepTimerMode(val wireValue: String) {
    OFF("off"),
    DURATION("duration"),
    END_OF_EPISODE("end_of_episode"),
    ;

    companion object {
        fun fromWire(raw: String?): SleepTimerMode {
            return entries.firstOrNull { it.wireValue == raw } ?: OFF
        }
    }
}

/**
 * Pure value representation of the podcast sleep timer.
 * Uses monotonic elapsed-realtime milliseconds so wall-clock adjustments cannot
 * shorten or extend an active countdown.
 */
data class SleepTimerState(
    val mode: SleepTimerMode = SleepTimerMode.OFF,
    val endElapsedMs: Long = 0L,
) {
    fun remainingMs(nowElapsedMs: Long): Long {
        if (mode != SleepTimerMode.DURATION) return 0L
        return (endElapsedMs - nowElapsedMs).coerceAtLeast(0L)
    }

    fun remainingSeconds(nowElapsedMs: Long): Int {
        val remMs = remainingMs(nowElapsedMs)
        if (remMs <= 0L) return 0
        return ceil(remMs / 1000.0).toInt()
    }

    fun isExpired(nowElapsedMs: Long): Boolean {
        return mode == SleepTimerMode.DURATION && nowElapsedMs >= endElapsedMs
    }

    /**
     * Linear fade-out volume during the final [FADE_OUT_MS] of a timed countdown.
     * Always returns 1.0f outside the fade window.
     */
    fun volumeFactor(nowElapsedMs: Long): Float {
        if (mode != SleepTimerMode.DURATION) return 1.0f
        val rem = remainingMs(nowElapsedMs)
        if (rem >= FADE_OUT_MS) return 1.0f
        if (rem <= 0L) return MIN_FADE_VOLUME
        val fraction = rem.toFloat() / FADE_OUT_MS.toFloat()
        return MIN_FADE_VOLUME + (1.0f - MIN_FADE_VOLUME) * fraction
    }

    companion object {
        const val OFF_VALUE = 0
        const val END_OF_EPISODE_VALUE = -1
        const val FADE_OUT_MS = 3_000L
        const val MIN_FADE_VOLUME = 0.05f

        val OFF = SleepTimerState(SleepTimerMode.OFF, 0L)

        /**
         * Parses the JS bridge parameter:
         *  - `<= -1`: stop at end of current episode
         *  - `0`: cancel timer
         *  - `> 0`: stop after `minutes` minutes (clamped to 1..240)
         */
        fun fromMinutes(minutes: Int, nowElapsedMs: Long): SleepTimerState {
            return when {
                minutes <= END_OF_EPISODE_VALUE -> SleepTimerState(SleepTimerMode.END_OF_EPISODE, 0L)
                minutes == OFF_VALUE -> OFF
                else -> {
                    val clamped = minutes.coerceIn(1, 240)
                    SleepTimerState(
                        mode = SleepTimerMode.DURATION,
                        endElapsedMs = nowElapsedMs + clamped * 60_000L,
                    )
                }
            }
        }
    }
}
