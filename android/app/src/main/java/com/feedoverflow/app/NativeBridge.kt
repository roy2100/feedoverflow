package com.feedoverflow.app

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface

/**
 * Exposed to WebView as `window.FeedOverflowNative`.
 * All @JavascriptInterface calls arrive on a WebView binder thread and are hopped onto the main
 * looper before touching Activity, WebView, or MediaController state.
 */
class NativeBridge(
    private val listener: Listener,
) {
    interface Listener {
        fun onWebReady()
        fun onSetCanGoBack(canGoBack: Boolean)
        fun onAudioPlayEpisode(payloadJson: String)
        fun onAudioPlay()
        fun onAudioPause()
        fun onAudioSeek(seconds: Double)
        fun onAudioSetSpeed(speed: Double)
        fun onAudioSetSkipSilence(enabled: Boolean)
        fun onAudioSetSleepTimer(minutes: Int)
        fun onAudioStop()
        fun onAudioRequestState()
        fun isNativePushEnabled(): Boolean
        fun onSetNativePushEnabled(enabled: Boolean)
        fun onOpenImageViewer(url: String, alt: String)
        fun onShare(title: String, url: String)
        fun onSaveTextFile(filename: String, mimeType: String, content: String)
        fun onOpenServerSettings()
    }

    private val mainHandler = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun getVersion(): Int = BRIDGE_VERSION

    @JavascriptInterface
    fun webReady() {
        mainHandler.post { listener.onWebReady() }
    }

    @JavascriptInterface
    fun setCanGoBack(canGoBack: Boolean) {
        mainHandler.post { listener.onSetCanGoBack(canGoBack) }
    }

    @JavascriptInterface
    fun audioPlayEpisode(payloadJson: String?) {
        val payload = payloadJson ?: return
        mainHandler.post { listener.onAudioPlayEpisode(payload) }
    }

    @JavascriptInterface
    fun audioPlay() {
        mainHandler.post { listener.onAudioPlay() }
    }

    @JavascriptInterface
    fun audioPause() {
        mainHandler.post { listener.onAudioPause() }
    }

    @JavascriptInterface
    fun audioSeek(seconds: Double) {
        if (!seconds.isFinite()) return
        mainHandler.post { listener.onAudioSeek(seconds) }
    }

    @JavascriptInterface
    fun audioSetSpeed(speed: Double) {
        if (!speed.isFinite()) return
        mainHandler.post { listener.onAudioSetSpeed(speed) }
    }

    @JavascriptInterface
    fun audioSetSkipSilence(enabled: Boolean) {
        mainHandler.post { listener.onAudioSetSkipSilence(enabled) }
    }

    @JavascriptInterface
    fun audioSetSleepTimer(minutes: Int) {
        mainHandler.post { listener.onAudioSetSleepTimer(minutes) }
    }

    @JavascriptInterface
    fun audioStop() {
        mainHandler.post { listener.onAudioStop() }
    }

    @JavascriptInterface
    fun audioRequestState() {
        mainHandler.post { listener.onAudioRequestState() }
    }

    @JavascriptInterface
    fun getNativePushEnabled(): Boolean {
        return listener.isNativePushEnabled()
    }

    @JavascriptInterface
    fun setNativePushEnabled(enabled: Boolean) {
        mainHandler.post { listener.onSetNativePushEnabled(enabled) }
    }

    @JavascriptInterface
    fun openImageViewer(url: String?, alt: String?) {
        val safeUrl = url?.trim().orEmpty()
        if (safeUrl.isEmpty()) return
        val safeAlt = alt.orEmpty()
        mainHandler.post { listener.onOpenImageViewer(safeUrl, safeAlt) }
    }

    @JavascriptInterface
    fun share(title: String?, url: String?) {
        val safeTitle = title.orEmpty()
        val safeUrl = url.orEmpty()
        mainHandler.post { listener.onShare(safeTitle, safeUrl) }
    }

    @JavascriptInterface
    fun saveTextFile(filename: String?, mimeType: String?, content: String?) {
        val safeFilename = filename.orEmpty()
        val safeMime = mimeType.orEmpty()
        val safeContent = content.orEmpty()
        mainHandler.post { listener.onSaveTextFile(safeFilename, safeMime, safeContent) }
    }

    @JavascriptInterface
    fun openServerSettings() {
        mainHandler.post { listener.onOpenServerSettings() }
    }

    companion object {
        const val JS_INTERFACE_NAME = "FeedOverflowNative"
        const val BRIDGE_VERSION = 1
    }
}
