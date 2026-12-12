package com.feedoverflow.app

import android.content.Context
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

    fun enable(context: Context) {
        NativePushPrefs.enable(context)
        NotificationPollWorker.ensureChannel(context)
        schedulePeriodic(context, ExistingPeriodicWorkPolicy.UPDATE)
    }

    fun disable(context: Context) {
        NativePushPrefs.disable(context)
        WorkManager.getInstance(context.applicationContext)
            .cancelUniqueWork(UNIQUE_WORK_NAME)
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
