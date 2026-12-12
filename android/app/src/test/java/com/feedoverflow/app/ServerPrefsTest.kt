package com.feedoverflow.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerPrefsTest {

    @Test
    fun normalizeServerUrl_acceptsAndNormalizesValidUrls() {
        assertEquals(
            "https://rss.royl.uk:8443",
            ServerPrefs.normalizeServerUrl("  https://rss.royl.uk:8443/  "),
        )
        assertEquals(
            "http://10.0.2.2:3000",
            ServerPrefs.normalizeServerUrl("http://10.0.2.2:3000/"),
        )
        assertEquals(
            "https://example.com",
            ServerPrefs.normalizeServerUrl("HTTPS://EXAMPLE.COM:443/"),
        )
        assertEquals(
            "http://localhost",
            ServerPrefs.normalizeServerUrl("http://localhost:80/"),
        )
        assertEquals(
            "https://rss.royl.uk:8443",
            ServerPrefs.normalizeServerUrl("rss.royl.uk:8443"),
        )
        assertEquals(
            "https://example.com/reader",
            ServerPrefs.normalizeServerUrl("https://example.com/reader/"),
        )
    }

    @Test
    fun normalizeServerUrl_rejectsInvalidInputs() {
        assertNull(ServerPrefs.normalizeServerUrl(""))
        assertNull(ServerPrefs.normalizeServerUrl("   "))
        assertNull(ServerPrefs.normalizeServerUrl("javascript:alert(1)"))
        assertNull(ServerPrefs.normalizeServerUrl("ftp://example.com"))
        assertNull(ServerPrefs.normalizeServerUrl("file:///etc/passwd"))
        assertNull(ServerPrefs.normalizeServerUrl("https://"))
        assertNull(ServerPrefs.normalizeServerUrl("https://user:pass@example.com"))
    }

    @Test
    fun isSameOrigin_comparesSchemeHostAndCanonicalPort() {
        assertTrue(
            ServerPrefs.isSameOrigin(
                "https://rss.royl.uk:8443/article/abc",
                "https://rss.royl.uk:8443",
            ),
        )
        assertTrue(
            ServerPrefs.isSameOrigin(
                "HTTPS://Example.COM:443/feeds",
                "https://example.com/",
            ),
        )
        assertTrue(
            ServerPrefs.isSameOrigin(
                "http://localhost:80/a",
                "http://localhost/b",
            ),
        )
        assertFalse(
            ServerPrefs.isSameOrigin(
                "https://rss.royl.uk:8443",
                "https://rss.royl.uk",
            ),
        )
        assertFalse(
            ServerPrefs.isSameOrigin(
                "http://rss.royl.uk:8443",
                "https://rss.royl.uk:8443",
            ),
        )
        assertFalse(
            ServerPrefs.isSameOrigin(
                "https://news.ycombinator.com/item?id=1",
                "https://rss.royl.uk:8443",
            ),
        )
        assertFalse(ServerPrefs.isSameOrigin(null, "https://rss.royl.uk:8443"))
        assertFalse(ServerPrefs.isSameOrigin("mailto:test@example.com", "https://rss.royl.uk:8443"))
    }

    @Test
    fun extractFirstUrl_extractsCleanUrlsFromSharedText() {
        assertEquals(
            "https://example.com/rss.xml",
            ServerPrefs.extractFirstUrl("https://example.com/rss.xml"),
        )
        assertEquals(
            "https://example.com/post?a=1&b=2",
            ServerPrefs.extractFirstUrl("Great Article https://example.com/post?a=1&b=2"),
        )
        assertEquals(
            "https://example.com/feed",
            ServerPrefs.extractFirstUrl("推荐订阅 https://example.com/feed。"),
        )
        assertEquals(
            "https://example.com/feed",
            ServerPrefs.extractFirstUrl("Check this out (https://example.com/feed)."),
        )
        assertEquals(
            "https://en.wikipedia.org/wiki/RSS_(file_format)",
            ServerPrefs.extractFirstUrl("Docs: https://en.wikipedia.org/wiki/RSS_(file_format)."),
        )
        assertEquals(
            "http://first.example.com/a",
            ServerPrefs.extractFirstUrl("http://first.example.com/a and https://second.example.com/b"),
        )
        assertNull(ServerPrefs.extractFirstUrl(null))
        assertNull(ServerPrefs.extractFirstUrl("   "))
        assertNull(ServerPrefs.extractFirstUrl("just some plain text without links"))
        assertNull(ServerPrefs.extractFirstUrl("ftp://files.example.com/feed.xml"))
    }

    @Test
    fun normalizeFeedSchemeUrl_convertsFeedRssAndPcastUris() {
        assertEquals(
            "https://example.com/rss.xml",
            ServerPrefs.normalizeFeedSchemeUrl("feed://example.com/rss.xml"),
        )
        assertEquals(
            "https://example.com/rss.xml",
            ServerPrefs.normalizeFeedSchemeUrl("rss://example.com/rss.xml"),
        )
        assertEquals(
            "https://podcast.example.com/feed.xml",
            ServerPrefs.normalizeFeedSchemeUrl("pcast://podcast.example.com/feed.xml"),
        )
        assertEquals(
            "https://example.com/rss.xml",
            ServerPrefs.normalizeFeedSchemeUrl("feed:https://example.com/rss.xml"),
        )
        assertEquals(
            "http://example.com/rss.xml",
            ServerPrefs.normalizeFeedSchemeUrl("feed://http://example.com/rss.xml"),
        )
        assertEquals(
            "https://example.com/feed?fmt=atom",
            ServerPrefs.normalizeFeedSchemeUrl("RSS:https://example.com/feed?fmt=atom"),
        )
        assertNull(ServerPrefs.normalizeFeedSchemeUrl("https://example.com/rss.xml"))
        assertNull(ServerPrefs.normalizeFeedSchemeUrl("feed://"))
        assertNull(ServerPrefs.normalizeFeedSchemeUrl(""))
        assertNull(ServerPrefs.normalizeFeedSchemeUrl(null))
    }
}
