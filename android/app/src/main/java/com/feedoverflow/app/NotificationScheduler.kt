package com.feedoverflow.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

object AppVisibility {
    @Volatile
    var isForeground: Boolean = false
}

object NotificationScheduler {
    private const val UNIQUE_WORK_NAME = "feedoverflow_notification_poll"
    private const val POLL_INTERVAL_MINUTES = 15L

    fun canPostNotifications(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    fun enable(context: Context) {
        NativePushPrefs.enable(context)
        NotificationPollWorker.ensureChannel(context)
        schedulePeriodic(context, ExistingPeriodicWorkPolicy.UPDATE)
    }

    fun disable(context: Context, explicit: Boolean = false) {
        NativePushPrefs.disable(context, explicit = explicit)
        WorkManager.getInstance(context.applicationContext)
            .cancelUniqueWork(UNIQUE_WORK_NAME)
    }

    /**
     * Enables native push by default whenever notifications are permitted and
     * the user has not explicitly opted out, and self-heals the periodic worker.
     */
    fun syncDefaultState(context: Context) {
        if (NativePushPrefs.isExplicitlyDisabled(context)) return
        if (NativePushPrefs.isEnabled(context)) {
            ensureScheduledIfEnabled(context)
            return
        }
        if (canPostNotifications(context)) {
            enable(context)
        }
    }

    /** Re-ensures the periodic job exists on app launch if the user enabled native push. */
    fun ensureScheduledIfEnabled(context: Context) {
        if (!NativePushPrefs.isEnabled(context)) return
        NotificationPollWorker.ensureChannel(context)
        schedulePeriodic(context, ExistingPeriodicWorkPolicy.KEEP)
    }

    private fun schedulePeriodic(context: Context, policy: ExistingPeriodicWorkPolicy) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = PeriodicWorkRequestBuilder<NotificationPollWorker>(
            POLL_INTERVAL_MINUTES,
            TimeUnit.MINUTES,
        )
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(context.applicationContext)
            .enqueueUniquePeriodicWork(UNIQUE_WORK_NAME, policy, request)
    }
}
