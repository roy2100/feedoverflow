package com.feedoverflow.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.SystemClock
import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.common.C
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONObject
import java.util.Locale

class MainActivity : AppCompatActivity(), NativeBridge.Listener {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webViewContainer: FrameLayout
    private lateinit var loadingCover: View
    private lateinit var errorOverlay: View
    private lateinit var errorMessageView: TextView
    private lateinit var errorServerUrlView: TextView

    private var webView: WebView? = null
    private lateinit var nativeBridge: NativeBridge
    private lateinit var currentServerUrl: String

    private var isWebReady = false
    private var isActivityResumed = false
    private var notificationPermissionRequested = false
    private var pendingEnableNativePush = false

    private var pendingOpenArticleId: String? = null
    private var pendingOpenAddFeedUrl: String? = null
    private var pendingOpenView: String? = null
    private var pendingSaveContent: String? = null
    private var pendingSaveImage: LoadedImage? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var lastDispatchedBackProgress = -1f

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null
    private val pendingControllerActions = mutableListOf<(MediaController) -> Unit>()

    private val mainHandler = Handler(Looper.getMainLooper())

    private val audioUiTicker = object : Runnable {
        override fun run() {
            val controller = mediaController ?: return
            if (!isActivityResumed) return
            pushAudioState(controller)
            if (shouldTickAudioUi(controller)) {
                mainHandler.postDelayed(this, AUDIO_UI_TICK_MS)
            }
        }
    }

    private val mediaControllerListener = object : MediaController.Listener {
        override fun onExtrasChanged(controller: MediaController, extras: Bundle) {
            pushAudioState(controller)
            syncAudioUiTicker(controller)
        }
    }

    private val controllerPlayerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            mediaController?.let {
                pushAudioState(it)
                syncAudioUiTicker(it)
            }
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            mediaController?.let {
                pushAudioState(it)
                syncAudioUiTicker(it)
            }
        }

        override fun onMediaMetadataChanged(mediaMetadata: MediaMetadata) {
            mediaController?.let(::pushAudioState)
        }

        override fun onPlaybackParametersChanged(playbackParameters: PlaybackParameters) {
            mediaController?.let(::pushAudioState)
        }

        override fun onPlayerError(error: PlaybackException) {
            mediaController?.let {
                pushAudioState(it)
                syncAudioUiTicker(it)
            }
            if (isActivityResumed) {
                Toast.makeText(
                    this@MainActivity,
                    R.string.podcast_playback_error,
                    Toast.LENGTH_SHORT,
                ).show()
            }
        }
    }

    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackStarted(backEvent: BackEventCompat) {
            lastDispatchedBackProgress = 0f
            evalJs("window.__foNative?.onBackProgress?.(0)")
        }

        override fun handleOnBackProgressed(backEvent: BackEventCompat) {
            val quantized = (backEvent.progress.coerceIn(0f, 1f) * 200f).toInt() / 200f
            if (quantized == lastDispatchedBackProgress) return
            lastDispatchedBackProgress = quantized
            evalJs("window.__foNative?.onBackProgress?.($quantized)")
        }

        override fun handleOnBackCancelled() {
            lastDispatchedBackProgress = -1f
            evalJs("window.__foNative?.onBackCancel?.()")
        }

        override fun handleOnBackPressed() {
            lastDispatchedBackProgress = -1f
            evalJs("window.__foNative?.onBack()")
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null
        val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    private val saveFileLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val content = pendingSaveContent
        pendingSaveContent = null
        val uri = result.data?.data
        if (result.resultCode != RESULT_OK || uri == null || content == null) return@registerForActivityResult

        Thread {
            val saved = runCatching {
                contentResolver.openOutputStream(uri)?.use { stream ->
                    stream.write(content.toByteArray(Charsets.UTF_8))
                } != null
            }.getOrDefault(false)
            runOnUiThread {
                val msg = if (saved) R.string.save_file_success else R.string.save_file_failed
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
            }
        }.start()
    }

    private val saveImageLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        val img = pendingSaveImage
        pendingSaveImage = null
        val uri = result.data?.data
        if (result.resultCode != RESULT_OK || uri == null || img == null) return@registerForActivityResult

        Thread {
            val saved = runCatching {
                contentResolver.openOutputStream(uri)?.use { it.write(img.bytes) } != null
            }.getOrDefault(false)
            runOnUiThread {
                val msg = if (saved) R.string.image_save_success else R.string.image_save_failed
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
            }
        }.start()
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        val wasExplicitToggle = pendingEnableNativePush
        pendingEnableNativePush = false
        if (granted) {
            if (wasExplicitToggle || !NativePushPrefs.isExplicitlyDisabled(this)) {
                NotificationScheduler.enable(this)
                notifyNativePushState(true, null)
            }
        } else if (wasExplicitToggle) {
            NotificationScheduler.disable(this, explicit = false)
            notifyNativePushState(false, getString(R.string.notification_permission_denied))
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        rootContainer = findViewById(R.id.root_container)
        webViewContainer = findViewById(R.id.webview_container)
        loadingCover = findViewById(R.id.loading_cover)
        errorOverlay = findViewById(R.id.error_overlay)
        errorMessageView = findViewById(R.id.error_message)
        errorServerUrlView = findViewById(R.id.error_server_url)

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        findViewById<View>(R.id.btn_retry).setOnClickListener { loadServerUrl() }
        findViewById<View>(R.id.btn_server_settings).setOnClickListener { openServerSettingsDialog() }

        onBackPressedDispatcher.addCallback(this, backCallback)

        CookieManager.getInstance().setAcceptCookie(true)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        currentServerUrl = ServerPrefs.getServerUrl(this)
        nativeBridge = NativeBridge(this)

        createAndAttachWebView()
        requestHighRefreshRate()
        NotificationScheduler.syncDefaultState(this)
        handleIncomingIntent(intent)
        loadServerUrl()
    }

    override fun onStart() {
        super.onStart()
        connectMediaController()
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        AppVisibility.isForeground = true
        requestHighRefreshRate()
        NotificationScheduler.syncDefaultState(this)
        mediaController?.let { controller ->
            if (isWebReady) {
                pushAudioState(controller)
            }
            syncAudioUiTicker(controller)
        }
    }

    /**
     * Opts the window into the display's highest refresh rate at the current resolution.
     * OEM schedulers (OriginOS, HyperOS, ColorOS) otherwise cap unlisted WebView apps to 60Hz
     * while whitelisting Chrome/PWAs at 90/120Hz. Android intersects this preference with the
     * user's system peak refresh-rate cap automatically.
     */
    private fun requestHighRefreshRate() {
        val activeDisplay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display
        } else {
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay
        } ?: return

        val currentMode = activeDisplay.mode
        val highestMode = activeDisplay.supportedModes
            .filter {
                it.physicalWidth == currentMode.physicalWidth &&
                    it.physicalHeight == currentMode.physicalHeight
            }
            .maxByOrNull { it.refreshRate }
            ?: return

        val attrs = window.attributes
        if (attrs.preferredDisplayModeId != highestMode.modeId ||
            attrs.preferredRefreshRate != highestMode.refreshRate
        ) {
            attrs.preferredDisplayModeId = highestMode.modeId
            attrs.preferredRefreshRate = highestMode.refreshRate
            window.attributes = attrs
        }
    }

    override fun onPause() {
        isActivityResumed = false
        AppVisibility.isForeground = false
        stopAudioUiTicker()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onStop() {
        stopAudioUiTicker()
        disconnectMediaController()
        super.onStop()
    }

    override fun onDestroy() {
        stopAudioUiTicker()
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        destroyWebView()
        disconnectMediaController()
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingIntent(intent)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createAndAttachWebView() {
        destroyWebView()

        val wv = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(ContextCompat.getColor(this@MainActivity, R.color.bg_paper))
            overScrollMode = View.OVER_SCROLL_NEVER

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                setSupportMultipleWindows(true)
                javaScriptCanOpenWindowsAutomatically = true
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }

            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            addJavascriptInterface(nativeBridge, NativeBridge.JS_INTERFACE_NAME)

            webViewClient = buildWebViewClient()
            webChromeClient = buildWebChromeClient()

            setOnLongClickListener { view ->
                val wvRef = view as? WebView ?: return@setOnLongClickListener false
                val hit = wvRef.hitTestResult
                if (
                    hit.type == WebView.HitTestResult.IMAGE_TYPE ||
                    hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE
                ) {
                    val imageUrl = hit.extra?.trim()
                    if (!imageUrl.isNullOrEmpty()) {
                        showImageLongPressMenu(imageUrl)
                        return@setOnLongClickListener true
                    }
                }
                false
            }
        }

        webView = wv
        webViewContainer.addView(wv)
    }

    private fun destroyWebView() {
        val wv = webView ?: return
        webView = null
        webViewContainer.removeView(wv)
        wv.stopLoading()
        wv.removeJavascriptInterface(NativeBridge.JS_INTERFACE_NAME)
        wv.webChromeClient = null
        wv.webViewClient = WebViewClient()
        wv.destroy()
    }

    private fun buildWebViewClient(): WebViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(
            view: WebView?,
            request: WebResourceRequest?,
        ): Boolean {
            val uri = request?.url ?: return false
            if (ServerPrefs.isSameOrigin(uri.toString(), currentServerUrl)) {
                return false
            }
            openExternalUri(uri)
            return true
        }

        override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
            super.onPageStarted(view, url, favicon)
            isWebReady = false
            backCallback.isEnabled = false
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            super.onPageFinished(view, url)
            loadingCover.visibility = View.GONE
            CookieManager.getInstance().flush()
        }

        override fun onReceivedError(
            view: WebView?,
            request: WebResourceRequest?,
            error: WebResourceError?,
        ) {
            if (request?.isForMainFrame == true) {
                showErrorOverlay(error?.description?.toString())
            }
        }

        override fun onReceivedHttpError(
            view: WebView?,
            request: WebResourceRequest?,
            errorResponse: WebResourceResponse?,
        ) {
            if (
                request?.isForMainFrame == true &&
                errorResponse != null &&
                errorResponse.statusCode >= 500
            ) {
                showErrorOverlay("HTTP ${errorResponse.statusCode}")
            }
        }

        override fun onRenderProcessGone(
            view: WebView?,
            detail: RenderProcessGoneDetail?,
        ): Boolean {
            isWebReady = false
            backCallback.isEnabled = false
            createAndAttachWebView()
            loadServerUrl()
            return true
        }
    }

    private fun buildWebChromeClient(): WebChromeClient = object : WebChromeClient() {
        override fun onCreateWindow(
            view: WebView?,
            isDialog: Boolean,
            isUserGesture: Boolean,
            resultMsg: Message?,
        ): Boolean {
            val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
            val tempWebView = WebView(this@MainActivity).apply {
                webViewClient = object : WebViewClient() {
                    private var handled = false

                    override fun shouldOverrideUrlLoading(
                        childView: WebView?,
                        request: WebResourceRequest?,
                    ): Boolean {
                        if (handled) return true
                        handled = true
                        val uri = request?.url
                        if (uri != null) {
                            handlePopupUri(uri)
                        }
                        childView?.destroy()
                        return true
                    }
                }
            }
            transport.webView = tempWebView
            resultMsg.sendToTarget()
            return true
        }

        override fun onShowFileChooser(
            webView: WebView?,
            filePathCallback: ValueCallback<Array<Uri>>?,
            fileChooserParams: FileChooserParams?,
        ): Boolean {
            this@MainActivity.filePathCallback?.onReceiveValue(null)
            this@MainActivity.filePathCallback = filePathCallback

            val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
            }
            return try {
                fileChooserLauncher.launch(intent)
                true
            } catch (_: ActivityNotFoundException) {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = null
                false
            }
        }
    }

    private fun handlePopupUri(uri: Uri) {
        if (ServerPrefs.isSameOrigin(uri.toString(), currentServerUrl)) {
            webView?.loadUrl(uri.toString())
        } else {
            openExternalUri(uri)
        }
    }

    private fun openExternalUri(uri: Uri) {
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if (scheme == "http" || scheme == "https") {
            val paperColor = ContextCompat.getColor(this, R.color.bg_paper)
            val colorScheme = CustomTabColorSchemeParams.Builder()
                .setToolbarColor(paperColor)
                .setNavigationBarColor(paperColor)
                .build()
            val customTabsIntent = CustomTabsIntent.Builder()
                .setDefaultColorSchemeParams(colorScheme)
                .setShowTitle(true)
                .build()
            try {
                customTabsIntent.launchUrl(this, uri)
                return
            } catch (_: ActivityNotFoundException) {
                // Fall through to generic ACTION_VIEW below.
            }
        }

        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            // No handler installed for this URI scheme.
        }
    }

    private fun loadServerUrl() {
        isWebReady = false
        backCallback.isEnabled = false
        errorOverlay.visibility = View.GONE
        loadingCover.visibility = View.VISIBLE
        webView?.loadUrl(currentServerUrl)
    }

    private fun showErrorOverlay(detail: String?) {
        loadingCover.visibility = View.GONE
        backCallback.isEnabled = false
        errorMessageView.text = detail?.takeIf { it.isNotBlank() }
            ?: getString(R.string.error_default_message)
        errorServerUrlView.text = currentServerUrl
        errorOverlay.visibility = View.VISIBLE
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return

        val articleId = intent.getStringExtra(PodcastPlaybackService.EXTRA_ARTICLE_ID)?.trim()
        if (!articleId.isNullOrEmpty()) {
            intent.removeExtra(PodcastPlaybackService.EXTRA_ARTICLE_ID)
            dispatchOrQueueOpenArticle(articleId)
            return
        }

        if (intent.action == ACTION_OPEN_VIEW) {
            val viewName = intent.getStringExtra(EXTRA_VIEW)?.trim()
            intent.removeExtra(EXTRA_VIEW)
            if (!viewName.isNullOrEmpty()) {
                dispatchOrQueueOpenView(viewName)
            }
            return
        }

        if (intent.action == Intent.ACTION_VIEW) {
            val feedUrl = ServerPrefs.normalizeFeedSchemeUrl(intent.dataString)
            if (feedUrl != null) {
                dispatchOrQueueOpenAddFeed(feedUrl)
                return
            }
        }

        if (intent.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)
            val extractedUrl = ServerPrefs.extractFirstUrl(sharedText)
            if (extractedUrl != null) {
                dispatchOrQueueOpenAddFeed(extractedUrl)
            }
        }
    }

    private fun dispatchOrQueueOpenArticle(articleId: String) {
        if (isWebReady) {
            evalJs("window.__foNative?.openArticle(${JSONObject.quote(articleId)})")
        } else {
            pendingOpenArticleId = articleId
        }
    }

    private fun dispatchOrQueueOpenAddFeed(url: String) {
        if (isWebReady) {
            evalJs("window.__foNative?.openAddFeed(${JSONObject.quote(url)})")
        } else {
            pendingOpenAddFeedUrl = url
        }
    }

    private fun dispatchOrQueueOpenView(viewName: String) {
        if (isWebReady) {
            evalJs("window.__foNative?.openView?.(${JSONObject.quote(viewName)})")
        } else {
            pendingOpenView = viewName
        }
    }

    private fun showImageLongPressMenu(imageUrl: String) {
        val actions = arrayOf(
            getString(R.string.image_action_view),
            getString(R.string.image_action_save),
            getString(R.string.image_action_share),
        )
        AlertDialog.Builder(this)
            .setItems(actions) { _, which ->
                when (which) {
                    0 -> startActivity(ImageViewerActivity.createIntent(this, imageUrl, currentServerUrl))
                    1 -> saveRemoteImage(imageUrl)
                    2 -> shareRemoteImage(imageUrl)
                }
            }
            .show()
    }

    private fun saveRemoteImage(imageUrl: String) {
        Thread {
            val fetched = ImageMediaHelper.fetchImage(this, imageUrl, currentServerUrl)
            val result = if (fetched != null) {
                ImageMediaHelper.saveToGallery(this, fetched)
            } else {
                SaveImageResult.Failed("download failed")
            }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                when (result) {
                    is SaveImageResult.Saved -> {
                        Toast.makeText(this, R.string.image_save_success, Toast.LENGTH_SHORT).show()
                    }
                    is SaveImageResult.NeedsDocumentPicker -> {
                        pendingSaveImage = result.image
                        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = result.image.mimeType
                            putExtra(Intent.EXTRA_TITLE, result.filename)
                        }
                        try {
                            saveImageLauncher.launch(intent)
                        } catch (_: ActivityNotFoundException) {
                            pendingSaveImage = null
                            Toast.makeText(this, R.string.image_save_failed, Toast.LENGTH_SHORT).show()
                        }
                    }
                    is SaveImageResult.Failed -> {
                        Toast.makeText(this, R.string.image_save_failed, Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }.start()
    }

    private fun shareRemoteImage(imageUrl: String) {
        Thread {
            val fetched = ImageMediaHelper.fetchImage(this, imageUrl, currentServerUrl)
            val shareIntent = fetched?.let { ImageMediaHelper.buildShareIntent(this, it) }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (shareIntent == null) {
                    Toast.makeText(this, R.string.image_share_failed, Toast.LENGTH_SHORT).show()
                } else {
                    startActivity(shareIntent)
                }
            }
        }.start()
    }

    private fun evalJs(script: String) {
        webView?.evaluateJavascript(script, null)
    }

    private fun connectMediaController() {
        if (controllerFuture != null) return
        val sessionToken = SessionToken(
            this,
            ComponentName(this, PodcastPlaybackService::class.java),
        )
        val future = MediaController.Builder(this, sessionToken)
            .setListener(mediaControllerListener)
            .buildAsync()
        controllerFuture = future
        future.addListener(
            {
                val controller = runCatching { future.get() }.getOrNull() ?: return@addListener
                if (controllerFuture !== future) {
                    controller.release()
                    return@addListener
                }
                mediaController = controller
                controller.addListener(controllerPlayerListener)

                if (pendingControllerActions.isNotEmpty()) {
                    val actions = pendingControllerActions.toList()
                    pendingControllerActions.clear()
                    actions.forEach { it(controller) }
                }

                if (isWebReady) {
                    pushAudioState(controller)
                }
                syncAudioUiTicker(controller)
            },
            ContextCompat.getMainExecutor(this),
        )
    }

    private fun disconnectMediaController() {
        pendingControllerActions.clear()
        mediaController?.removeListener(controllerPlayerListener)
        mediaController = null
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
    }

    private fun withMediaController(action: (MediaController) -> Unit) {
        val controller = mediaController
        if (controller != null) {
            action(controller)
        } else {
            pendingControllerActions.add(action)
            connectMediaController()
        }
    }

    private fun shouldTickAudioUi(controller: MediaController): Boolean {
        if (controller.isPlaying || controller.playbackState == Player.STATE_BUFFERING) {
            return true
        }
        val mode = SleepTimerMode.fromWire(
            controller.sessionExtras.getString(PodcastPlaybackService.EXTRA_SLEEP_TIMER_MODE),
        )
        return mode == SleepTimerMode.DURATION
    }

    private fun syncAudioUiTicker(controller: MediaController) {
        stopAudioUiTicker()
        if (isActivityResumed && shouldTickAudioUi(controller)) {
            mainHandler.postDelayed(audioUiTicker, AUDIO_UI_TICK_MS)
        }
    }

    private fun stopAudioUiTicker() {
        mainHandler.removeCallbacks(audioUiTicker)
    }

    private fun pushAudioState(controller: MediaController, force: Boolean = false) {
        if (!isWebReady && !force) return
        val episode = if (controller.playbackState == Player.STATE_IDLE) {
            null
        } else {
            EpisodeMeta.fromMediaItem(controller.currentMediaItem)
                ?: EpisodeMeta.fromMediaMetadata(controller.mediaMetadata)
        }
        val positionSec = controller.currentPosition.coerceAtLeast(0L) / 1000.0
        val rawDuration = controller.duration
        val durationSec = if (rawDuration == C.TIME_UNSET || rawDuration < 0L) 0.0 else rawDuration / 1000.0
        val speed = controller.playbackParameters.speed.toDouble()
            .takeIf { it.isFinite() && it > 0.0 } ?: 1.0
        val extras = controller.sessionExtras
        val skipSilence = if (extras.containsKey(PodcastPlaybackService.EXTRA_SKIP_SILENCE)) {
            extras.getBoolean(PodcastPlaybackService.EXTRA_SKIP_SILENCE, false)
        } else {
            PodcastPrefs.isSkipSilenceEnabled(this)
        }
        val sleepMode = SleepTimerMode.fromWire(
            extras.getString(PodcastPlaybackService.EXTRA_SLEEP_TIMER_MODE),
        )
        val sleepEndElapsedMs = extras.getLong(PodcastPlaybackService.EXTRA_SLEEP_TIMER_END_ELAPSED_MS, 0L)
        val sleepState = SleepTimerState(sleepMode, sleepEndElapsedMs)
        val sleepRemainingSec = sleepState.remainingSeconds(SystemClock.elapsedRealtime())

        val payload = JSONObject().apply {
            put("episode", episode?.toJson() ?: JSONObject.NULL)
            put("isPlaying", controller.isPlaying)
            put("isBuffering", controller.playbackState == Player.STATE_BUFFERING)
            put("position", positionSec)
            put("duration", durationSec)
            put("speed", speed)
            put("ended", controller.playbackState == Player.STATE_ENDED)
            put("skipSilence", skipSilence)
            put("sleepTimerMode", sleepMode.wireValue)
            put("sleepTimerRemainingSec", sleepRemainingSec)
        }
        evalJs("window.__foNative?.onAudioState($payload)")
    }

    private fun notifyNativePushState(enabled: Boolean, errorMessage: String?) {
        val errorArg = if (errorMessage.isNullOrBlank()) "undefined" else JSONObject.quote(errorMessage)
        evalJs("window.__foNative?.onNativePushState?.($enabled, $errorArg)")
    }

    private fun needsPostNotificationsRuntimePermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return false
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS,
        ) != PackageManager.PERMISSION_GRANTED
    }

    private fun maybeAutoEnableNativePush() {
        val action = NotificationPollLogic.decideStartupAction(
            enabled = NativePushPrefs.isEnabled(this),
            explicitlyDisabled = NativePushPrefs.isExplicitlyDisabled(this),
            canPostNotifications = NotificationScheduler.canPostNotifications(this),
            needsRuntimePermission = needsPostNotificationsRuntimePermission(),
            startupPromptShown = NativePushPrefs.wasStartupPromptShown(this),
        )
        when (action) {
            NativePushStartupAction.AUTO_ENABLE -> {
                NotificationScheduler.enable(this)
                notifyNativePushState(true, null)
            }
            NativePushStartupAction.KEEP_SCHEDULED -> {
                NotificationScheduler.ensureScheduledIfEnabled(this)
            }
            NativePushStartupAction.REQUEST_PERMISSION -> {
                NativePushPrefs.markStartupPromptShown(this)
                notificationPermissionRequested = true
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
            NativePushStartupAction.NONE -> Unit
        }
    }

    private fun maybeRequestNotificationPermission() {
        if (notificationPermissionRequested) return
        if (!needsPostNotificationsRuntimePermission()) return
        notificationPermissionRequested = true
        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun openServerSettingsDialog() {
        val density = resources.displayMetrics.density
        val padH = (24 * density).toInt()
        val padV = (12 * density).toInt()

        val input = EditText(this).apply {
            setText(currentServerUrl)
            hint = getString(R.string.server_settings_hint)
            isSingleLine = true
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSelection(text.length)
        }
        val container = FrameLayout(this).apply {
            setPadding(padH, padV, padH, 0)
            addView(input)
        }

        AlertDialog.Builder(this)
            .setTitle(R.string.server_settings_title)
            .setView(container)
            .setPositiveButton(R.string.server_settings_save) { _, _ ->
                val saved = ServerPrefs.setServerUrl(this, input.text.toString())
                if (saved == null) {
                    Toast.makeText(this, R.string.server_settings_invalid, Toast.LENGTH_SHORT).show()
                } else {
                    currentServerUrl = saved
                    loadServerUrl()
                }
            }
            .setNeutralButton(R.string.server_settings_reset) { _, _ ->
                currentServerUrl = ServerPrefs.resetServerUrl(this)
                loadServerUrl()
            }
            .setNegativeButton(R.string.server_settings_cancel, null)
            .show()
    }

    // --- NativeBridge.Listener ---

    override fun onWebReady() {
        isWebReady = true
        loadingCover.visibility = View.GONE
        errorOverlay.visibility = View.GONE

        pendingOpenArticleId?.let { id ->
            pendingOpenArticleId = null
            evalJs("window.__foNative?.openArticle(${JSONObject.quote(id)})")
        }
        pendingOpenAddFeedUrl?.let { url ->
            pendingOpenAddFeedUrl = null
            evalJs("window.__foNative?.openAddFeed(${JSONObject.quote(url)})")
        }
        pendingOpenView?.let { viewName ->
            pendingOpenView = null
            evalJs("window.__foNative?.openView?.(${JSONObject.quote(viewName)})")
        }
        mediaController?.let { controller ->
            pushAudioState(controller)
            syncAudioUiTicker(controller)
        }
        maybeAutoEnableNativePush()
    }

    override fun onSetCanGoBack(canGoBack: Boolean) {
        backCallback.isEnabled = canGoBack
    }

    override fun onAudioPlayEpisode(payloadJson: String) {
        val request = PlayEpisodeRequest.fromJson(payloadJson) ?: return
        maybeRequestNotificationPermission()

        val args = request.episode.toBundle().apply {
            putDouble(PodcastPlaybackService.ARG_START_AT_SEC, request.startAtSec)
            putDouble(PodcastPlaybackService.ARG_SPEED, request.speed)
            ServerPrefs.extractOrigin(currentServerUrl)?.let {
                putString(PodcastPlaybackService.ARG_SERVER_ORIGIN, it)
            }
        }
        withMediaController { controller ->
            controller.sendCustomCommand(PodcastPlaybackService.SESSION_CMD_PLAY_EPISODE, args)
        }
    }

    override fun onAudioPlay() {
        withMediaController { controller ->
            if (controller.playbackState == Player.STATE_ENDED) {
                controller.seekTo(0L)
            }
            controller.play()
        }
    }

    override fun onAudioPause() {
        withMediaController { controller ->
            controller.pause()
        }
    }

    override fun onAudioSeek(seconds: Double) {
        val positionMs = (seconds.coerceAtLeast(0.0) * 1000.0).toLong()
        withMediaController { controller ->
            controller.seekTo(positionMs)
            pushAudioState(controller)
        }
    }

    override fun onAudioSetSpeed(speed: Double) {
        val clamped = speed.toFloat().coerceIn(0.5f, 3.0f)
        withMediaController { controller ->
            controller.setPlaybackSpeed(clamped)
            pushAudioState(controller)
        }
    }

    override fun onAudioSetSkipSilence(enabled: Boolean) {
        PodcastPrefs.setSkipSilenceEnabled(this, enabled)
        val args = Bundle().apply {
            putBoolean(PodcastPlaybackService.ARG_SKIP_SILENCE, enabled)
        }
        withMediaController { controller ->
            controller.sendCustomCommand(PodcastPlaybackService.SESSION_CMD_SET_SKIP_SILENCE, args)
        }
    }

    override fun onAudioSetSleepTimer(minutes: Int) {
        val args = Bundle().apply {
            putInt(PodcastPlaybackService.ARG_SLEEP_TIMER_MINUTES, minutes)
        }
        withMediaController { controller ->
            controller.sendCustomCommand(PodcastPlaybackService.SESSION_CMD_SET_SLEEP_TIMER, args)
        }
    }

    override fun onAudioStop() {
        withMediaController { controller ->
            controller.sendCustomCommand(PodcastPlaybackService.SESSION_CMD_STOP_AND_CLEAR, Bundle.EMPTY)
        }
    }

    override fun onAudioRequestState() {
        withMediaController { controller ->
            pushAudioState(controller, force = true)
            syncAudioUiTicker(controller)
        }
    }

    override fun isNativePushEnabled(): Boolean {
        return NativePushPrefs.isEnabled(applicationContext) &&
            NotificationScheduler.canPostNotifications(applicationContext)
    }

    override fun onSetNativePushEnabled(enabled: Boolean) {
        if (!enabled) {
            pendingEnableNativePush = false
            NotificationScheduler.disable(this, explicit = true)
            notifyNativePushState(false, null)
            return
        }

        if (needsPostNotificationsRuntimePermission()) {
            pendingEnableNativePush = true
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }

        if (!NotificationScheduler.canPostNotifications(this)) {
            NotificationScheduler.disable(this, explicit = false)
            notifyNativePushState(false, getString(R.string.notification_permission_denied))
            return
        }

        NotificationScheduler.enable(this)
        notifyNativePushState(true, null)
    }

    override fun onOpenImageViewer(url: String, alt: String) {
        startActivity(ImageViewerActivity.createIntent(this, url, currentServerUrl))
    }

    override fun onShare(title: String, url: String) {
        val text = when {
            title.isNotBlank() && url.isNotBlank() -> "$title\n$url"
            url.isNotBlank() -> url
            else -> title
        }
        if (text.isBlank()) return

        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            if (title.isNotBlank()) {
                putExtra(Intent.EXTRA_SUBJECT, title)
            }
            putExtra(Intent.EXTRA_TEXT, text)
        }
        startActivity(Intent.createChooser(sendIntent, getString(R.string.share_chooser_title)))
    }

    override fun onSaveTextFile(filename: String, mimeType: String, content: String) {
        pendingSaveContent = content
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType.ifBlank { "text/plain" }
            putExtra(Intent.EXTRA_TITLE, filename.ifBlank { "feedoverflow.opml" })
        }
        try {
            saveFileLauncher.launch(intent)
        } catch (_: ActivityNotFoundException) {
            pendingSaveContent = null
            Toast.makeText(this, R.string.save_file_failed, Toast.LENGTH_SHORT).show()
        }
    }

    override fun onOpenServerSettings() {
        openServerSettingsDialog()
    }

    companion object {
        const val ACTION_OPEN_VIEW = "com.feedoverflow.app.action.OPEN_VIEW"
        const val EXTRA_VIEW = "extra_view"
        private const val AUDIO_UI_TICK_MS = 500L
    }
}
