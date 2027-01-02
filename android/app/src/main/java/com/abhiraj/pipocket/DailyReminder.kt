package com.abhiraj.pipocket

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.util.Calendar

/**
 * Schedules one warm Pi reminder each day, even while the app is closed.
 * Tapping the notification opens the chat.
 */
object DailyReminder {
    const val ACTION_REMINDER = "com.abhiraj.pipocket.DAILY_REMINDER"
    const val EXTRA_FROM_REMINDER = "from_reminder"
    private const val CHANNEL_ID = "pi_daily_reminder"
    private const val REMINDER_ID = 4201
    private const val PREFS = "pi_reminders"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_TIME = "time"
    private const val DEFAULT_TIME = "09:00"

    /** Saves the reminder setting from the web app and arms or clears the daily alarm. */
    fun setEnabled(context: Context, enabled: Boolean, time: String) {
        val clean = if (Regex("^([01]\\d|2[0-3]):[0-5]\\d$").matches(time)) time else DEFAULT_TIME
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putString(KEY_TIME, clean)
            .apply()
        if (enabled) scheduleNext(context) else cancel(context)
    }

    /** Re-arms the alarm after a reboot or when the notification permission is granted. */
    fun reschedule(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_ENABLED, false)) scheduleNext(context)
    }

    private fun scheduleNext(context: Context) {
        val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val time = prefs.getString(KEY_TIME, DEFAULT_TIME) ?: DEFAULT_TIME
        val parts = time.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: 9
        val minute = parts.getOrNull(1)?.toIntOrNull() ?: 0
        val next = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        // Inexact wake-up needs no extra permission and arrives within a few minutes of the set time.
        alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeInMillis, alarmIntent(context))
    }

    private fun cancel(context: Context) {
        val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        alarm.cancel(alarmIntent(context))
        NotificationManagerCompat.from(context).cancel(REMINDER_ID)
    }

    private fun alarmIntent(context: Context): PendingIntent {
        val intent = Intent(context, DailyReminderReceiver::class.java).setAction(ACTION_REMINDER)
        return PendingIntent.getBroadcast(
            context,
            REMINDER_ID,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    /** Shows one warm reminder notification that opens Pi when tapped. */
    fun show(context: Context) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.reminder_channel_name),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = context.getString(R.string.reminder_channel_desc)
            }
            manager.createNotificationChannel(channel)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        val open = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_FROM_REMINDER, true)
        }
        val content = PendingIntent.getActivity(
            context,
            REMINDER_ID,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(context.getString(R.string.reminder_title))
            .setContentText(context.getString(R.string.reminder_text))
            .setStyle(NotificationCompat.BigTextStyle().bigText(context.getString(R.string.reminder_text)))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setContentIntent(content)
            .setAutoCancel(true)
            .build()
        try {
            manager.notify(REMINDER_ID, notification)
        } catch (_: SecurityException) {
            // Permission was revoked; the in-app reminder still stays available.
        }
    }
}

/** Delivers the daily reminder and arms the next day's alarm, and restores it after a reboot. */
class DailyReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            DailyReminder.ACTION_REMINDER -> {
                DailyReminder.show(context)
                DailyReminder.reschedule(context)
            }
            Intent.ACTION_BOOT_COMPLETED -> DailyReminder.reschedule(context)
        }
    }
}
