package com.bbtred.redloop.hub

import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.TaskCompletionSource
import com.google.android.gms.wearable.WearableListenerService
import kotlin.concurrent.thread

/** Die Uhr fragt das Handy. So bleibt der Schlüssel auf dem Handy. Google lässt hier nur dieselbe, gleich signierte App durch. */
class WearLink : WearableListenerService() {
    override fun onRequest(node: String, path: String, data: ByteArray): Task<ByteArray>? {
        val answer = TaskCompletionSource<ByteArray>(); val access = Access.load(this)
        thread { answer.trySetResult(try { val hub = Hub(access ?: throw HubProblem("Verbinde zuerst die App auf dem Handy")); when (path) { "/kurz/pause" -> hub.pause(true); "/kurz/weiter" -> hub.pause(false); "/kurz/stopp" -> hub.stop(); "/kurz/stand" -> {}; else -> throw HubProblem("Unbekannt") }; "+${hub.status().second}" } catch (e: Exception) { "-${e.said()}" }.toByteArray()) }
        return answer.task
    }
}
