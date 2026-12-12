package com.feedoverflow.app

import org.junit.Assert.assertEquals
import org.junit.Test

class ProgressReporterTest {

    @Test
    fun decideProgressAction_skipsInvalidOrVeryEarlyPositions() {
        assertEquals(ProgressAction.Skip, ProgressReporter.decideProgressAction(0.0, 3600.0))
        assertEquals(ProgressAction.Skip, ProgressReporter.decideProgressAction(-5.0, 3600.0))
        assertEquals(ProgressAction.Skip, ProgressReporter.decideProgressAction(Double.NaN, 3600.0))
        assertEquals(
            ProgressAction.Skip,
            ProgressReporter.decideProgressAction(Double.POSITIVE_INFINITY, 3600.0),
        )
        assertEquals(ProgressAction.Skip, ProgressReporter.decideProgressAction(1.0, 3600.0))
        assertEquals(ProgressAction.Skip, ProgressReporter.decideProgressAction(14.99, 3600.0))
    }

    @Test
    fun decideProgressAction_savesAndRoundsMidEpisodePositions() {
        assertEquals(ProgressAction.Save(15), ProgressReporter.decideProgressAction(15.0, 3600.0))
        assertEquals(ProgressAction.Save(123), ProgressReporter.decideProgressAction(123.4, 3600.0))
        assertEquals(ProgressAction.Save(124), ProgressReporter.decideProgressAction(123.6, 3600.0))
    }

    @Test
    fun decideProgressAction_respectsEndMarginThreshold() {
        // Exact boundary (duration - 20s) still saves; anything past it clears.
        assertEquals(
            ProgressAction.Save(3580),
            ProgressReporter.decideProgressAction(3580.0, 3600.0),
        )
        assertEquals(
            ProgressAction.Clear,
            ProgressReporter.decideProgressAction(3580.1, 3600.0),
        )
        assertEquals(
            ProgressAction.Clear,
            ProgressReporter.decideProgressAction(3600.0, 3600.0),
        )
    }

    @Test
    fun decideProgressAction_handlesUnknownDurationWithoutClearing() {
        assertEquals(ProgressAction.Save(124), ProgressReporter.decideProgressAction(123.6, 0.0))
        assertEquals(ProgressAction.Save(124), ProgressReporter.decideProgressAction(123.6, -1.0))
        assertEquals(
            ProgressAction.Save(124),
            ProgressReporter.decideProgressAction(123.6, Double.NaN),
        )
        assertEquals(ProgressAction.Skip, ProgressReporter.decideProgressAction(10.0, 0.0))
    }

    @Test
    fun decideProgressAction_clearsShortClipsWithinEndMargin() {
        assertEquals(ProgressAction.Clear, ProgressReporter.decideProgressAction(10.0, 18.0))
    }
}
