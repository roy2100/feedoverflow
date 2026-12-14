package com.feedoverflow.app

import android.app.PendingIntent
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSink
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cronet.CronetDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionError
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import java.io.ByteArrayOutputStream
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

@OptIn(UnstableApi::class)
class PodcastPlaybackService : MediaSessionService() {

    private var player: ExoPlayer? = null
    private var mediaSession: MediaSession? = null
    private var cronetExecutor: ExecutorService? = null
    private lateinit var progressReporter: ProgressReporter
    private lateinit var customLayout: List<CommandButton>

    private val mainHandler = Handler(Looper.getMainLooper())
    private var currentEpisode: EpisodeMeta? = null
    private var serverOrigin: String? = null
    private var wasPlaying = false
    private var skipSilenceEnabled = false
    private var sleepTimerState: SleepTimerState = SleepTimerState.OFF
    private val defaultArtworkData: ByteArray? by lazy { loadAppArtworkPng() }

    private val progressTickRunnable = object : Runnable {
        override fun run() {
            val activePlayer = player ?: return
            if (!activePlayer.isPlaying) return
            flushCurrentProgress()
            mainHandler.postDelayed(this, PROGRESS_REPORT_INTERVAL_MS)
        }
    }

    private val sleepTimerRunnable = object : Runnable {
        override fun run() {
            val activePlayer = player ?: return
            if (sleepTimerState.mode != SleepTimerMode.DURATION) return

            val nowElapsed = SystemClock.elapsedRealtime()
            if (sleepTimerState.isExpired(nowElapsed)) {
                if (activePlayer.isPlaying) {
                    activePlayer.pause()
                }
                restoreFullVolume(activePlayer)
                sleepTimerState = SleepTimerState.OFF
                publishSessionExtras()
                return
            }

            val remMs = sleepTimerState.remainingMs(nowElapsed)
            if (activePlayer.isPlaying && remMs <= SleepTimerState.FADE_OUT_MS) {
                activePlayer.volume = sleepTimerState.volumeFactor(nowElapsed)
                mainHandler.postDelayed(this, FADE_STEP_MS)
            } else {
                restoreFullVolume(activePlayer)
                val nextDelay = (remMs - SleepTimerState.FADE_OUT_MS).coerceIn(FADE_STEP_MS, SLEEP_POLL_MS)
                mainHandler.postDelayed(this, nextDelay)
            }
        }
    }

    private val playerListener = object : Player.Listener {
        override fun onPlayerError(error: PlaybackException) {
            Log.e(
                TAG,
                "Playback error code=${error.errorCodeName}(${error.errorCode}) msg=${error.message} url=${currentEpisode?.audioUrl}",
                error,
            )
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) {
                startProgressTicker()
                player?.let(::restoreFullVolume)
            } else {
                stopProgressTicker()
                player?.let(::restoreFullVolume)
                val state = player?.playbackState ?: Player.STATE_IDLE
                if (wasPlaying && state != Player.STATE_ENDED && state != Player.STATE_IDLE) {
                    flushCurrentProgress()
                }
            }
            wasPlaying = isPlaying
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_ENDED) {
                stopProgressTicker()
                player?.let(::restoreFullVolume)
                val episode = currentEpisode
                if (episode != null) {
                    progressReporter.clear(resolveServerOrigin(), episode.id)
                }
                if (sleepTimerState.mode == SleepTimerMode.END_OF_EPISODE) {
                    clearSleepTimer()
                }
            }
        }
    }

    private val sessionCallback = object : MediaSession.Callback {
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): MediaSession.ConnectionResult {
            val sessionCommands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS
                .buildUpon()
                .add(SESSION_CMD_PLAY_EPISODE)
                .add(SESSION_CMD_STOP_AND_CLEAR)
                .add(SESSION_CMD_SEEK_BACK_15)
                .add(SESSION_CMD_SEEK_FORWARD_15)
                .add(SESSION_CMD_SET_SKIP_SILENCE)
                .add(SESSION_CMD_SET_SLEEP_TIMER)
                .build()
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(sessionCommands)
                .setCustomLayout(customLayout)
                .build()
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle,
        ): ListenableFuture<SessionResult> {
            val activePlayer = player
                ?: return Futures.immediateFuture(SessionResult(SessionError.ERROR_INVALID_STATE))

            return when (customCommand.customAction) {
                CMD_SEEK_BACK_15 -> {
                    activePlayer.seekBack()
                    Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                CMD_SEEK_FORWARD_15 -> {
                    activePlayer.seekForward()
                    Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                CMD_PLAY_EPISODE -> {
                    handlePlayEpisodeCommand(activePlayer, args)
                    Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                CMD_STOP_AND_CLEAR -> {
                    handleStopAndClearCommand(activePlayer)
                    Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                CMD_SET_SKIP_SILENCE -> {
                    val enabled = args.getBoolean(ARG_SKIP_SILENCE, false)
                    handleSetSkipSilenceCommand(activePlayer, enabled)
                    Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                CMD_SET_SLEEP_TIMER -> {
                    val minutes = args.getInt(ARG_SLEEP_TIMER_MINUTES, SleepTimerState.OFF_VALUE)
                    handleSetSleepTimerCommand(activePlayer, minutes)
                    Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                else -> {
                    Futures.immediateFuture(SessionResult(SessionError.ERROR_NOT_SUPPORTED))
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()

        serverOrigin = ServerPrefs.extractOrigin(ServerPrefs.getServerUrl(this))
        skipSilenceEnabled = PodcastPrefs.isSkipSilenceEnabled(this)

        progressReporter = ProgressReporter(this)

        // Use shared embedded Chromium Cronet (modern BoringSSL + TLS 1.3 + HTTP/2/3) so podcast
        // streaming matches Chrome/WebView's TLS & transport behavior across all Android
        // versions without GMS. Fall back to DefaultHttpDataSource if Cronet cannot initialize.
        val cronetEngine = AppCronet.get(this)
        val upstreamFactory: DataSource.Factory = if (cronetEngine != null) {
            val executor = Executors.newSingleThreadExecutor()
            cronetExecutor = executor
            CronetDataSource.Factory(cronetEngine, executor)
                .setUserAgent(AppCronet.userAgent)
                .setConnectionTimeoutMs(CONNECT_TIMEOUT_MS)
                .setReadTimeoutMs(READ_TIMEOUT_MS)
                .setResetTimeoutOnRedirects(true)
        } else {
            DefaultHttpDataSource.Factory()
                .setUserAgent(AppCronet.userAgent)
                .setConnectTimeoutMs(CONNECT_TIMEOUT_MS)
                .setReadTimeoutMs(READ_TIMEOUT_MS)
                .setAllowCrossProtocolRedirects(true)
        }
        val cache = PodcastCache.get(this)
        val cacheSinkFactory = CacheDataSink.Factory()
            .setCache(cache)
            .setFragmentSize(CACHE_FRAGMENT_BYTES)
        val cachingDataSourceFactory = CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(upstreamFactory)
            .setCacheWriteDataSinkFactory(cacheSinkFactory)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
        val mediaSourceFactory = DefaultMediaSourceFactory(cachingDataSourceFactory)

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
            .build()

        val exoPlayer = ExoPlayer.Builder(this)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(audioAttributes, /* handleAudioFocus= */ true)
            .setHandleAudioBecomingNoisy(true)
            .setSeekBackIncrementMs(SEEK_INCREMENT_MS)
            .setSeekForwardIncrementMs(SEEK_INCREMENT_MS)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        exoPlayer.skipSilenceEnabled = skipSilenceEnabled
        exoPlayer.addListener(playerListener)
        player = exoPlayer

        val notificationProvider = DefaultMediaNotificationProvider.Builder(this).build().apply {
            setSmallIcon(R.drawable.ic_stat_feedoverflow)
        }
        setMediaNotificationProvider(notificationProvider)

        customLayout = listOf(
            CommandButton.Builder(CommandButton.ICON_SKIP_BACK_15)
                .setCustomIconResId(R.drawable.ic_replay_15)
                .setDisplayName(getString(R.string.action_replay_15))
                .setSessionCommand(SESSION_CMD_SEEK_BACK_15)
                .build(),
            CommandButton.Builder(CommandButton.ICON_SKIP_FORWARD_15)
                .setCustomIconResId(R.drawable.ic_forward_15)
                .setDisplayName(getString(R.string.action_forward_15))
                .setSessionCommand(SESSION_CMD_SEEK_FORWARD_15)
                .build(),
        )

        mediaSession = MediaSession.Builder(this, exoPlayer)
            .setCallback(sessionCallback)
            .setSessionActivity(buildSessionActivityIntent(null))
            .setCustomLayout(customLayout)
            .setExtras(buildSessionExtras())
            .build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val activePlayer = mediaSession?.player
        if (
            activePlayer == null ||
            !activePlayer.playWhenReady ||
            activePlayer.mediaItemCount == 0 ||
            activePlayer.playbackState == Player.STATE_ENDED
        ) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        stopProgressTicker()
        mainHandler.removeCallbacks(sleepTimerRunnable)
        if (wasPlaying) {
            flushCurrentProgress()
        }
        mediaSession?.run {
            player.removeListener(playerListener)
            player.release()
            release()
        }
        mediaSession = null
        player = null
        cronetExecutor?.shutdown()
        cronetExecutor = null
        progressReporter.shutdown()
        super.onDestroy()
    }

    private fun handlePlayEpisodeCommand(activePlayer: ExoPlayer, args: Bundle) {
        val episode = EpisodeMeta.fromBundle(args) ?: return
        val startAtSec = args.getDouble(ARG_START_AT_SEC, 0.0)
            .takeIf { it.isFinite() && it >= 0.0 } ?: 0.0
        val speed = args.getDouble(ARG_SPEED, 1.0)
            .takeIf { it.isFinite() && it > 0.0 }?.toFloat()?.coerceIn(0.5f, 3.0f) ?: 1.0f
        args.getString(ARG_SERVER_ORIGIN)?.let { origin ->
            ServerPrefs.extractOrigin(origin)?.let { serverOrigin = it }
        }

        restoreFullVolume(activePlayer)
        val startPosMs = (startAtSec * 1000.0).toLong().coerceAtLeast(0L)
        val sameEpisodeLoaded =
            currentEpisode?.id == episode.id &&
                activePlayer.currentMediaItem?.mediaId == episode.id &&
                activePlayer.playbackState != Player.STATE_IDLE

        if (sameEpisodeLoaded) {
            activePlayer.seekTo(startPosMs)
            activePlayer.setPlaybackSpeed(speed)
            activePlayer.play()
            return
        }

        if (currentEpisode != null && activePlayer.playbackState != Player.STATE_ENDED) {
            flushCurrentProgress()
        }

        currentEpisode = episode
        progressReporter.resetClearedState()
        mediaSession?.setSessionActivity(buildSessionActivityIntent(episode.id))

        activePlayer.setMediaItem(episode.toMediaItem(defaultArtworkData), startPosMs)
        activePlayer.setPlaybackSpeed(speed)
        activePlayer.prepare()
        activePlayer.play()
    }

    private fun handleStopAndClearCommand(activePlayer: ExoPlayer) {
        stopProgressTicker()
        clearSleepTimer()
        restoreFullVolume(activePlayer)
        if (currentEpisode != null && activePlayer.playbackState != Player.STATE_ENDED) {
            flushCurrentProgress()
        }
        activePlayer.stop()
        activePlayer.clearMediaItems()
        currentEpisode = null
        wasPlaying = false
        progressReporter.resetClearedState()
        mediaSession?.setSessionActivity(buildSessionActivityIntent(null))
    }

    private fun handleSetSkipSilenceCommand(activePlayer: ExoPlayer, enabled: Boolean) {
        skipSilenceEnabled = enabled
        PodcastPrefs.setSkipSilenceEnabled(this, enabled)
        activePlayer.skipSilenceEnabled = enabled
        publishSessionExtras()
    }

    private fun handleSetSleepTimerCommand(activePlayer: ExoPlayer, minutes: Int) {
        mainHandler.removeCallbacks(sleepTimerRunnable)
        restoreFullVolume(activePlayer)
        sleepTimerState = SleepTimerState.fromMinutes(minutes, SystemClock.elapsedRealtime())
        if (sleepTimerState.mode == SleepTimerMode.DURATION) {
            mainHandler.post(sleepTimerRunnable)
        }
        publishSessionExtras()
    }

    private fun clearSleepTimer() {
        mainHandler.removeCallbacks(sleepTimerRunnable)
        player?.let(::restoreFullVolume)
        if (sleepTimerState != SleepTimerState.OFF) {
            sleepTimerState = SleepTimerState.OFF
            publishSessionExtras()
        }
    }

    private fun restoreFullVolume(activePlayer: ExoPlayer) {
        if (activePlayer.volume != 1.0f) {
            activePlayer.volume = 1.0f
        }
    }

    private fun buildSessionExtras(): Bundle = Bundle().apply {
        putBoolean(EXTRA_SKIP_SILENCE, skipSilenceEnabled)
        putString(EXTRA_SLEEP_TIMER_MODE, sleepTimerState.mode.wireValue)
        putLong(EXTRA_SLEEP_TIMER_END_ELAPSED_MS, sleepTimerState.endElapsedMs)
    }

    private fun publishSessionExtras() {
        mediaSession?.setSessionExtras(buildSessionExtras())
    }

    private fun startProgressTicker() {
        mainHandler.removeCallbacks(progressTickRunnable)
        mainHandler.postDelayed(progressTickRunnable, PROGRESS_REPORT_INTERVAL_MS)
    }

    private fun stopProgressTicker() {
        mainHandler.removeCallbacks(progressTickRunnable)
    }

    private fun flushCurrentProgress() {
        val activePlayer = player ?: return
        val episode = currentEpisode ?: EpisodeMeta.fromMediaItem(activePlayer.currentMediaItem) ?: return
        val posSec = activePlayer.currentPosition.coerceAtLeast(0L) / 1000.0
        val rawDuration = activePlayer.duration
        val durSec = if (rawDuration == C.TIME_UNSET || rawDuration < 0L) 0.0 else rawDuration / 1000.0
        progressReporter.report(resolveServerOrigin(), episode.id, posSec, durSec)
    }

    private fun loadAppArtworkPng(): ByteArray? = runCatching {
        val bg = ContextCompat.getDrawable(this, R.drawable.ic_launcher_background)
        val fg = ContextCompat.getDrawable(this, R.drawable.ic_launcher_foreground)
        if (bg == null && fg == null) return@runCatching null
        val bitmap = Bitmap.createBitmap(ARTWORK_SIZE_PX, ARTWORK_SIZE_PX, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        bg?.apply {
            setBounds(0, 0, ARTWORK_SIZE_PX, ARTWORK_SIZE_PX)
            draw(canvas)
        }
        fg?.apply {
            setBounds(0, 0, ARTWORK_SIZE_PX, ARTWORK_SIZE_PX)
            draw(canvas)
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        bitmap.recycle()
        out.toByteArray()
    }.onFailure { err ->
        Log.w(TAG, "Failed to render default podcast artwork", err)
    }.getOrNull()

    private fun resolveServerOrigin(): String? {
        return serverOrigin ?: ServerPrefs.extractOrigin(ServerPrefs.getServerUrl(this)).also {
            serverOrigin = it
        }
    }

    private fun buildSessionActivityIntent(articleId: String?): PendingIntent {
        val intent = Intent(this, MainActivity::class.java).apply {
            action = ACTION_OPEN_ARTICLE
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (!articleId.isNullOrBlank()) {
                putExtra(EXTRA_ARTICLE_ID, articleId)
            }
        }
        return PendingIntent.getActivity(
            this,
            REQUEST_CODE_SESSION_ACTIVITY,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    companion object {
        const val ACTION_OPEN_ARTICLE = "com.feedoverflow.app.action.OPEN_ARTICLE"
        const val EXTRA_ARTICLE_ID = "extra_article_id"

        const val EXTRA_SKIP_SILENCE = "extra_skip_silence"
        const val EXTRA_SLEEP_TIMER_MODE = "extra_sleep_timer_mode"
        const val EXTRA_SLEEP_TIMER_END_ELAPSED_MS = "extra_sleep_timer_end_elapsed_ms"

        const val CMD_PLAY_EPISODE = "com.feedoverflow.app.cmd.PLAY_EPISODE"
        const val CMD_STOP_AND_CLEAR = "com.feedoverflow.app.cmd.STOP_AND_CLEAR"
        const val CMD_SEEK_BACK_15 = "com.feedoverflow.app.cmd.SEEK_BACK_15"
        const val CMD_SEEK_FORWARD_15 = "com.feedoverflow.app.cmd.SEEK_FORWARD_15"
        const val CMD_SET_SKIP_SILENCE = "com.feedoverflow.app.cmd.SET_SKIP_SILENCE"
        const val CMD_SET_SLEEP_TIMER = "com.feedoverflow.app.cmd.SET_SLEEP_TIMER"

        const val ARG_START_AT_SEC = "start_at_sec"
        const val ARG_SPEED = "speed"
        const val ARG_SERVER_ORIGIN = "server_origin"
        const val ARG_SKIP_SILENCE = "skip_silence"
        const val ARG_SLEEP_TIMER_MINUTES = "sleep_timer_minutes"

        val SESSION_CMD_PLAY_EPISODE = SessionCommand(CMD_PLAY_EPISODE, Bundle.EMPTY)
        val SESSION_CMD_STOP_AND_CLEAR = SessionCommand(CMD_STOP_AND_CLEAR, Bundle.EMPTY)
        val SESSION_CMD_SEEK_BACK_15 = SessionCommand(CMD_SEEK_BACK_15, Bundle.EMPTY)
        val SESSION_CMD_SEEK_FORWARD_15 = SessionCommand(CMD_SEEK_FORWARD_15, Bundle.EMPTY)
        val SESSION_CMD_SET_SKIP_SILENCE = SessionCommand(CMD_SET_SKIP_SILENCE, Bundle.EMPTY)
        val SESSION_CMD_SET_SLEEP_TIMER = SessionCommand(CMD_SET_SLEEP_TIMER, Bundle.EMPTY)

        private const val TAG = "PodcastPlayback"
        private const val ARTWORK_SIZE_PX = 256
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 30_000
        private const val REQUEST_CODE_SESSION_ACTIVITY = 1001
        private const val SEEK_INCREMENT_MS = 15_000L
        private const val PROGRESS_REPORT_INTERVAL_MS = 15_000L
        private const val CACHE_FRAGMENT_BYTES = 2L * 1024L * 1024L
        private const val SLEEP_POLL_MS = 1_000L
        private const val FADE_STEP_MS = 100L
    }
}
