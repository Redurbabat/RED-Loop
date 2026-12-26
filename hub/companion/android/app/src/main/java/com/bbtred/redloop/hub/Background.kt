package com.bbtred.redloop.hub

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import kotlin.concurrent.thread

private fun open(c: Context) = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

class StandWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) { draw(c, null, "Wird geladen"); val wait = goAsync(); thread { try { LookJob.look(c) } finally { wait.finish() } } }
    companion object {
        fun draw(c: Context, s: Status?, note: String?) { val v = RemoteViews(c.packageName, R.layout.stand).apply { setTextViewText(R.id.kurz, s?.short ?: "RED Loop"); setTextViewText(R.id.titel, s?.orders?.firstOrNull()?.title ?: note ?: "Nichts zu tun"); setOnClickPendingIntent(R.id.box, open(c)) }; AppWidgetManager.getInstance(c).updateAppWidget(ComponentName(c, StandWidget::class.java), v) }
    }
}

/** Schaut alle 15 Minuten nach. Öfter lässt Android es nicht zu. */
class LookJob : JobService() {
    override fun onStartJob(p: JobParameters): Boolean { thread { look(this); jobFinished(p, false) }; return true }
    override fun onStopJob(p: JobParameters) = false
    companion object {
        fun plan(c: Context) { c.getSystemService(JobScheduler::class.java).schedule(JobInfo.Builder(1, ComponentName(c, LookJob::class.java)).setPeriodic(15 * 60_000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build()) }
        fun stop(c: Context) { c.getSystemService(JobScheduler::class.java).cancel(1); c.getSystemService(NotificationManager::class.java).cancel(1) }
        fun look(c: Context) {
            val access = Access.load(c) ?: return StandWidget.draw(c, null, "Öffne die App zum Verbinden")
            val s = try { Hub(access).status() } catch (_: Exception) { return StandWidget.draw(c, null, "Nicht erreichbar") }
            StandWidget.draw(c, s, null); val memory = c.getSharedPreferences("stand", Context.MODE_PRIVATE); val before = memory.getInt("warten", 0); memory.edit().putInt("warten", s.waiting).apply(); val m = c.getSystemService(NotificationManager::class.java)
            if (s.waiting == 0) m.cancel(1) else if (s.waiting > before) { m.createNotificationChannel(NotificationChannel("wartet", "Wartet auf dich", NotificationManager.IMPORTANCE_DEFAULT)); m.notify(1, Notification.Builder(c, "wartet").setSmallIcon(R.drawable.glocke).setContentTitle(s.short).setContentText(s.orders.firstOrNull { "Freigabe" in it.status || "Frage" in it.status }?.title ?: s.text).setContentIntent(open(c)).setAutoCancel(true).build()) }
        }
    }
}
