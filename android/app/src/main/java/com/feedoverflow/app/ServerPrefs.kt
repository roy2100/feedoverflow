package com.feedoverflow.app

import android.content.Context
import java.net.URI
import java.util.Locale

object ServerPrefs {
    const val DEFAULT_URL = "https://rss.royl.uk:8443"

    private const val PREFS_NAME = "feedoverflow_prefs"
    private const val KEY_SERVER_URL = "server_url"

    // Matches an explicit URI scheme (`https://...`, `javascript:...`, `ftp://...`)
    // without mistaking a bare `host:port` (like `rss.royl.uk:8443`) for a scheme.
    private val SCHEME_PREFIX_REGEX = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:(?://|(?![0-9]+(?:/|$)))")
    private val URL_EXTRACT_REGEX = Regex("""https?://[^\s<>"'\]]+""", RegexOption.IGNORE_CASE)
    private val TRAILING_PUNCTUATION = setOf(
        '.', ',', ';', ':', '!', '?', '}', '"', '\'',
        '。', '，', '；', '：', '！', '？', '）', '】', '》', '”', '’',
    )

    fun getServerUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val saved = prefs.getString(KEY_SERVER_URL, null)
        return saved?.let(::normalizeServerUrl) ?: DEFAULT_URL
    }

    fun setServerUrl(context: Context, rawUrl: String): String? {
        val normalized = normalizeServerUrl(rawUrl) ?: return null
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, normalized)
            .apply()
        return normalized
    }

    fun resetServerUrl(context: Context): String {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_SERVER_URL)
            .apply()
        return DEFAULT_URL
    }

    /**
     * Validates and normalizes a server URL entered by the user.
     * Returns null when the input is blank, uses a non-http(s) scheme, or lacks a valid host.
     */
    fun normalizeServerUrl(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null

        val candidate = if (SCHEME_PREFIX_REGEX.containsMatchIn(trimmed)) {
            trimmed
        } else {
            "https://$trimmed"
        }

        val uri = try {
            URI(candidate)
        } catch (_: Exception) {
            return null
        }

        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        if (scheme != "http" && scheme != "https") return null

        val host = uri.host?.lowercase(Locale.ROOT)
        if (host.isNullOrBlank()) return null

        if (uri.userInfo != null) return null

        val port = uri.port
        if (port == 0 || port > 65535) return null
        val includePort = port != -1 && !isDefaultPort(scheme, port)

        val cleanPath = (uri.rawPath ?: "").trimEnd('/')

        return buildString {
            append(scheme)
            append("://")
            append(host)
            if (includePort) {
                append(':')
                append(port)
            }
            append(cleanPath)
        }
    }

    /**
     * Extracts canonical `scheme://host[:port]` origin (default ports omitted).
     */
    fun extractOrigin(url: String?): String? {
        if (url.isNullOrBlank()) return null
        val uri = try {
            URI(url.trim())
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.lowercase(Locale.ROOT)
        if (host.isNullOrBlank()) return null
        val port = uri.port
        if (port == 0 || port > 65535) return null

        return if (port == -1 || isDefaultPort(scheme, port)) {
            "$scheme://$host"
        } else {
            "$scheme://$host:$port"
        }
    }

    fun isSameOrigin(urlA: String?, urlB: String?): Boolean {
        val originA = extractOrigin(urlA) ?: return false
        val originB = extractOrigin(urlB) ?: return false
        return originA == originB
    }

    /**
     * Extracts the first valid http(s) URL from shared text (e.g., Chrome or X share sheets
     * often pass `"Title https://example.com/feed"`).
     */
    fun extractFirstUrl(sharedText: String?): String? {
        if (sharedText.isNullOrBlank()) return null
        for (match in URL_EXTRACT_REGEX.findAll(sharedText)) {
            val cleaned = trimTrailingUrlNoise(match.value)
            val uri = try {
                URI(cleaned)
            } catch (_: Exception) {
                continue
            }
            val scheme = uri.scheme?.lowercase(Locale.ROOT)
            if ((scheme == "http" || scheme == "https") && !uri.host.isNullOrBlank()) {
                return cleaned
            }
        }
        return null
    }

    /**
     * Converts `rss://`, `feed://`, and `pcast://` subscription URIs into canonical
     * `http(s)://` URLs. Handles both `feed://example.com/rss.xml` and nested forms
     * emitted by Safari/podcast directories like `feed:https://example.com/rss.xml`
     * or `feed://http://example.com/rss.xml`.
     */
    fun normalizeFeedSchemeUrl(rawUri: String?): String? {
        val trimmed = rawUri?.trim().orEmpty()
        if (trimmed.isEmpty()) return null

        val match = FEED_SCHEME_REGEX.matchEntire(trimmed) ?: return null
        val rest = match.groupValues[1].trim()
        if (rest.isEmpty()) return null

        val candidate = when {
            rest.startsWith("https://", ignoreCase = true) ||
                rest.startsWith("http://", ignoreCase = true) -> rest
            else -> "https://$rest"
        }

        val uri = try {
            URI(candidate)
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if ((scheme != "http" && scheme != "https") || uri.host.isNullOrBlank()) {
            return null
        }
        return candidate
    }

    private val FEED_SCHEME_REGEX = Regex("^(?:rss|feed|pcast):(?://)?(.+)$", RegexOption.IGNORE_CASE)

    private fun trimTrailingUrlNoise(raw: String): String {
        var result = raw
        while (result.isNotEmpty()) {
            val last = result.last()
            if (last in TRAILING_PUNCTUATION) {
                result = result.dropLast(1)
            } else if (last == ')') {
                val opens = result.count { it == '(' }
                val closes = result.count { it == ')' }
                if (closes > opens) {
                    result = result.dropLast(1)
                } else {
                    break
                }
            } else {
                break
            }
        }
        return result
    }

    private fun isDefaultPort(scheme: String, port: Int): Boolean {
        return (scheme == "http" && port == 80) || (scheme == "https" && port == 443)
    }
}
