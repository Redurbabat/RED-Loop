package com.bbtred.redloop.hub

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.view.View
import android.widget.RemoteViews
import kotlin.concurrent.thread

private fun page(c: Context, i: Intent) = PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
private fun open(c: Context) = page(c, Intent(c, MainActivity::class.java))
/** Die Adresse unterscheidet die Knöpfe, sonst hält Android alle für denselben. */
private fun order(c: Context, id: String, approve: Boolean = false) = page(c, Intent(c, OrderActivity::class.java).setData(Uri.parse("auftrag:$id/$approve")).putExtra("id", id).putExtra("freigeben", approve))

class StandWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) { draw(c, Memory(c).seen?.first, "Wird geladen"); val wait = goAsync(); thread { try { LookJob.look(c) } finally { wait.finish() } } }
    companion object {
        fun draw(c: Context, s: Status?, note: String?) {
            val v = RemoteViews(c.packageName, R.layout.stand).apply {
                setTextViewText(R.id.kurz, s?.short ?: "RED Loop"); setTextViewText(R.id.titel, note ?: s?.orders?.firstOrNull()?.title ?: "Nichts zu tun"); setOnClickPendingIntent(R.id.box, open(c))
                val part = s?.percent ?: 0; setProgressBar(R.id.fortschritt, 100, part, false); setViewVisibility(R.id.fortschritt, if (part in 1..99) View.VISIBLE else View.GONE)
                setViewVisibility(R.id.knoepfe, if (s == null) View.GONE else View.VISIBLE); setTextViewText(R.id.pause, if (s?.pause == true) "Weiter" else "Pause"); setOnClickPendingIntent(R.id.pause, PendingIntent.getBroadcast(c, 2, Intent(c, Buttons::class.java).setAction("pause").putExtra("an", s?.pause != true), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
                setOnClickPendingIntent(R.id.neu, page(c, Intent(c, MainActivity::class.java).setAction("neu")))
            }; AppWidgetManager.getInstance(c).updateAppWidget(ComponentName(c, StandWidget::class.java), v)
        }
    }
}
/** Knöpfe in Widget und Mitteilung, ohne die App zu öffnen. Freigeben ist nicht dabei, das braucht den Fingerabdruck. */
class Buttons : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val access = Access.load(c) ?: return; val wait = goAsync(); val id = i.getStringExtra("id") ?: ""; val said = RemoteInput.getResultsFromIntent(i)?.getCharSequence("antwort")?.toString()?.trim() ?: ""; val m = c.getSystemService(NotificationManager::class.java)
        thread { try { when (i.action) { "pause" -> Hub(access).pause(i.getBooleanExtra("an", true)); "antworten", "aendern" -> { val text = if (said.isEmpty()) "Bitte schreib etwas" else Hub(access).decide(i.action!!, id, "", said); m.notify(id, 1, LookJob.note(c, "RED Loop", text).setTimeoutAfter(8000).build()) } }; LookJob.look(c) } catch (e: Exception) { m.notify(id, 1, LookJob.note(c, "Nicht angekommen", e.message ?: "Bitte in der App versuchen").build()) } finally { wait.finish() } }
    }
}
/** Schnellknopf: zeigt den Stand, ein Tipp hält an oder macht weiter. Lang drücken öffnet die App. */
class PauseTile : TileService() {
    override fun onStartListening() { show(Memory(this).seen?.first); val access = Access.load(this) ?: return; thread { val s = try { Hub(access).status() } catch (_: Exception) { null }; mainExecutor.execute { if (s != null) { Memory(this).keep(s.second); show(s.first) } else show(null) } } }
    override fun onClick() { val access = Access.load(this) ?: return; if (isLocked) unlockAndRun { turn(access) } else turn(access) }
    private fun turn(access: Access) = thread { val s = try { val hub = Hub(access); hub.pause(hub.status().first.pause.not()); hub.status() } catch (_: Exception) { null }; mainExecutor.execute { show(s?.first) }; s?.let { Memory(this).keep(it.second); StandWidget.draw(this, it.first, null) } }
    private fun show(s: Status?) { qsTile?.apply { state = when { s == null -> Tile.STATE_UNAVAILABLE; s.pause -> Tile.STATE_INACTIVE; else -> Tile.STATE_ACTIVE }; subtitle = s?.short ?: "Nicht erreichbar"; updateTile() } }
}

/** Schaut alle 15 Minuten nach. Öfter lässt Android es nicht zu. */
class LookJob : JobService() {
    override fun onStartJob(p: JobParameters): Boolean { thread { look(this); jobFinished(p, false) }; return true }
    override fun onStopJob(p: JobParameters) = false
    companion object {
        fun plan(c: Context) { c.getSystemService(JobScheduler::class.java).schedule(JobInfo.Builder(1, ComponentName(c, LookJob::class.java)).setPeriodic(15 * 60_000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build()) }
        fun stop(c: Context) { c.getSystemService(JobScheduler::class.java).cancel(1); c.getSystemService(NotificationManager::class.java).cancelAll() }
        fun note(c: Context, title: String, text: String): Notification.Builder { c.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("wartet", "Wartet auf dich", NotificationManager.IMPORTANCE_DEFAULT)); return Notification.Builder(c, "wartet").setSmallIcon(R.drawable.glocke).setContentTitle(title).setContentText(text).setAutoCancel(true) }
        fun look(c: Context) {
            val access = Access.load(c) ?: return StandWidget.draw(c, null, "Öffne die App zum Verbinden"); val memory = Memory(c); val hub = Hub(access)
            val (s, raw) = try { hub.status() } catch (_: Exception) { return StandWidget.draw(c, memory.seen?.first, "Nicht erreichbar") }
            memory.keep(raw); memory.flush(hub)?.let { c.getSystemService(NotificationManager::class.java).notify("liegen", 1, note(c, "Auftrag nicht angenommen", it).setContentIntent(open(c)).build()) }; StandWidget.draw(c, s, null); tell(c, s)
        }
        /** Eine Mitteilung pro wartenden Auftrag, jede nur einmal. Erledigte verschwinden. */
        fun tell(c: Context, s: Status) {
            val memory = Memory(c); val before = memory.told; val now = s.orders.filter { it.waits }; val m = c.getSystemService(NotificationManager::class.java); for (id in before - now.map { it.id }.toSet()) m.cancel(id, 1); memory.told = now.map { it.id }.toSet()
            for (o in now) if (o.id !in before) m.notify(o.id, 1, note(c, if (o.kind == "frage") "Frage: ${o.title}" else "Bereit: ${o.title}", o.project).setContentIntent(order(c, o.id)).apply { if (s.may) { if (o.kind == "freigabe") addAction(button(c, "Freigeben", order(c, o.id, true))); addAction(write(c, o)) } else addAction(button(c, "Ansehen", order(c, o.id))) }.build())
        }
        private fun button(c: Context, text: String, go: PendingIntent) = Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(c, R.drawable.glocke), text, go).apply { if (Build.VERSION.SDK_INT >= 31) setAuthenticationRequired(true) }.build()
        private fun write(c: Context, o: Order): Notification.Action {
            val what = if (o.kind == "frage") "antworten" else "aendern"; val go = PendingIntent.getBroadcast(c, 3, Intent(c, Buttons::class.java).setAction(what).setData(Uri.parse("auftrag:${o.id}")).putExtra("id", o.id), PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            return Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(c, R.drawable.glocke), if (what == "antworten") "Antworten" else "Ändern", go).addRemoteInput(RemoteInput.Builder("antwort").setLabel(if (what == "antworten") "Deine Antwort" else "Was soll anders sein?").build()).apply { if (Build.VERSION.SDK_INT >= 31) setAuthenticationRequired(true) }.build()
        }
    }
}
