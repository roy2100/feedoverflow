package com.feedoverflow.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class NotificationPollLogicTest {

    @Test
    fun computeQueryAfterAppliesOverlapClampedByEnabledAt() {
        val enabledAt = 10_000_000L
        // Immediately after enabling: overlap would dip before enabledAt, so clamp to enabledAt.
        assertEquals(enabledAt, NotificationPollLogic.computeQueryAfter(enabledAt, enabledAt + 5 * 60_000L))

        // Later on: look back 30 minutes to catch late-polled feeds.
        val laterWatermark = enabledAt + 120 * 60_000L
        assertEquals(
            laterWatermark - NotificationPollLogic.OVERLAP_WINDOW_MS,
            NotificationPollLogic.computeQueryAfter(enabledAt, laterWatermark),
        )

        // Zero watermark triggers seed mode.
        assertEquals(0L, NotificationPollLogic.computeQueryAfter(enabledAt, 0L))
    }

    @Test
    fun parseResponsePrefersTranslatedTitle() {
        val json = """
            {
              "serverTime": 1734000000000,
              "items": [
                {"id": "a1", "feedId": "f1", "feedName": "HN", "title": "Orig", "titleZh": "译文", "pubTs": 1733999000000},
                {"id": "a2", "feedId": "f2", "feedName": "Blog", "title": "Plain", "pubTs": 1733999500000},
                {"id": "", "feedId": "f2", "feedName": "Bad", "title": "Missing ID", "pubTs": 1733999600000}
              ]
            }
        """.trimIndent()

        val parsed = NotificationPollLogic.parseResponse(json)
        assertNotNull(parsed)
        assertEquals(1734000000000L, parsed!!.serverTime)
        assertEquals(2, parsed.items.size)
        assertEquals("译文", parsed.items[0].displayTitle)
        assertEquals("Plain", parsed.items[1].displayTitle)

        assertNull(NotificationPollLogic.parseResponse("not-json"))
    }

    @Test
    fun reconcileSeedsOnZeroWatermarkWithoutNotifying() {
        val resp = NotificationResponse(
            items = listOf(NotificationItem("a1", "f1", "Feed", "Title", "", 1000L)),
            serverTime = 5000L,
        )
        val update = NotificationPollLogic.reconcile(resp, currentWatermarkMs = 0L, seenIds = emptyList())
        assertEquals(emptyList<NotificationItem>(), update.newItems)
        assertEquals(5000L, update.nextWatermarkMs)
    }

    @Test
    fun reconcileDedupsOverlapAndAdvancesWatermarkMonotonically() {
        val resp = NotificationResponse(
            items = listOf(
                NotificationItem("seen1", "f1", "A", "Old", "", 2000L),
                NotificationItem("lateB", "f2", "B", "Late B", "", 1900L),
                NotificationItem("newA", "f1", "A", "New A", "", 2500L),
            ),
            serverTime = 3000L,
        )
        val update = NotificationPollLogic.reconcile(
            response = resp,
            currentWatermarkMs = 2000L,
            seenIds = listOf("seen1"),
        )
        assertEquals(listOf("lateB", "newA"), update.newItems.map { it.id })
        assertEquals(2500L, update.nextWatermarkMs)
        assertEquals(listOf("seen1", "lateB", "newA"), update.nextSeenIds)
    }

    @Test
    fun reconcileBoundsSeenIdsRing() {
        val resp = NotificationResponse(
            items = listOf(
                NotificationItem("id4", "f1", "A", "T4", "", 4000L),
                NotificationItem("id5", "f1", "A", "T5", "", 5000L),
            ),
            serverTime = 6000L,
        )
        val update = NotificationPollLogic.reconcile(
            response = resp,
            currentWatermarkMs = 3000L,
            seenIds = listOf("id1", "id2", "id3"),
            maxSeenIds = 3,
        )
        assertEquals(listOf("id3", "id4", "id5"), update.nextSeenIds)
    }

    @Test
    fun decideStartupActionEnablesByDefaultUnlessExplicitlyDisabled() {
        // Explicit user opt-out in FeedsPanel is always respected.
        assertEquals(
            NativePushStartupAction.NONE,
            NotificationPollLogic.decideStartupAction(
                enabled = false,
                explicitlyDisabled = true,
                canPostNotifications = true,
                needsRuntimePermission = false,
                startupPromptShown = false,
            ),
        )

        // Already enabled keeps existing schedule without resetting watermark.
        assertEquals(
            NativePushStartupAction.KEEP_SCHEDULED,
            NotificationPollLogic.decideStartupAction(
                enabled = true,
                explicitlyDisabled = false,
                canPostNotifications = true,
                needsRuntimePermission = false,
                startupPromptShown = true,
            ),
        )

        // Fresh install on Android <= 12 or Android 13+ with permission already granted auto-enables.
        assertEquals(
            NativePushStartupAction.AUTO_ENABLE,
            NotificationPollLogic.decideStartupAction(
                enabled = false,
                explicitlyDisabled = false,
                canPostNotifications = true,
                needsRuntimePermission = false,
                startupPromptShown = false,
            ),
        )

        // Fresh install on Android 13+ without permission prompts once on startup.
        assertEquals(
            NativePushStartupAction.REQUEST_PERMISSION,
            NotificationPollLogic.decideStartupAction(
                enabled = false,
                explicitlyDisabled = false,
                canPostNotifications = false,
                needsRuntimePermission = true,
                startupPromptShown = false,
            ),
        )

        // After startup prompt was already shown and denied, do not nag on subsequent launches.
        assertEquals(
            NativePushStartupAction.NONE,
            NotificationPollLogic.decideStartupAction(
                enabled = false,
                explicitlyDisabled = false,
                canPostNotifications = false,
                needsRuntimePermission = true,
                startupPromptShown = true,
            ),
        )

        // System-level notifications disabled on Android <= 12 does not prompt or enable.
        assertEquals(
            NativePushStartupAction.NONE,
            NotificationPollLogic.decideStartupAction(
                enabled = false,
                explicitlyDisabled = false,
                canPostNotifications = false,
                needsRuntimePermission = false,
                startupPromptShown = false,
            ),
        )
    }
}
