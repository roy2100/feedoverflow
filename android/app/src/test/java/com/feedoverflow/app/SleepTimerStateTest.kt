package com.feedoverflow.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SleepTimerStateTest {

    @Test
    fun fromMinutesHandlesAllModes() {
        val now = 100_000L

        assertEquals(SleepTimerState.OFF, SleepTimerState.fromMinutes(0, now))

        val endOfEp = SleepTimerState.fromMinutes(-1, now)
        assertEquals(SleepTimerMode.END_OF_EPISODE, endOfEp.mode)
        assertEquals(0, endOfEp.remainingSeconds(now))
        assertFalse(endOfEp.isExpired(now + 10_000_000L))

        val fifteen = SleepTimerState.fromMinutes(15, now)
        assertEquals(SleepTimerMode.DURATION, fifteen.mode)
        assertEquals(now + 15 * 60_000L, fifteen.endElapsedMs)
        assertEquals(900, fifteen.remainingSeconds(now))
        assertEquals(899, fifteen.remainingSeconds(now + 1_500L))
    }

    @Test
    fun durationClampsExtremeValues() {
        val now = 50_000L
        val capped = SleepTimerState.fromMinutes(999, now)
        assertEquals(240 * 60, capped.remainingSeconds(now))
    }

    @Test
    fun fadeOutVolumeAndExpiry() {
        val now = 10_000L
        val state = SleepTimerState(SleepTimerMode.DURATION, endElapsedMs = now + 10_000L)

        // Before the 3-second fade window: full volume.
        assertEquals(1.0f, state.volumeFactor(now + 6_000L), 0.001f)
        assertFalse(state.isExpired(now + 9_999L))

        // Midpoint of the 3-second fade window (1.5s left).
        assertEquals(0.525f, state.volumeFactor(now + 8_500L), 0.01f)

        // At and past expiry: expired + min fade volume.
        assertTrue(state.isExpired(now + 10_000L))
        assertEquals(SleepTimerState.MIN_FADE_VOLUME, state.volumeFactor(now + 10_000L), 0.001f)
        assertEquals(0, state.remainingSeconds(now + 10_500L))
    }

    @Test
    fun wireValueRoundTrip() {
        for (mode in SleepTimerMode.entries) {
            assertEquals(mode, SleepTimerMode.fromWire(mode.wireValue))
        }
        assertEquals(SleepTimerMode.OFF, SleepTimerMode.fromWire("unknown"))
        assertEquals(SleepTimerMode.OFF, SleepTimerMode.fromWire(null))
    }
}
