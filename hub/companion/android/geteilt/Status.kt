package com.bbtred.redloop.hub

import org.json.JSONArray
import org.json.JSONObject

data class Order(val id: String, val title: String, val project: String, val status: String, val percent: Int, val kind: String) { val waits get() = kind == "freigabe" || kind == "frage" }
data class Status(val text: String, val pause: Boolean, val running: Int, val waiting: Int, val failed: Int, val orders: List<Order>, val projects: List<String>, val may: Boolean) {
    val short get() = when {
        pause -> "Pause"
        waiting > 0 -> if (waiting == 1) "1 wartet auf dich" else "$waiting warten auf dich"
        running > 0 -> if (running == 1) "1 läuft" else "$running laufen"
        failed > 0 -> "$failed mit Fehler"
        else -> "Alles ruhig"
    }
    /** Fortschritt des laufenden Auftrags, 0 heisst: es läuft nichts. */
    val percent get() = orders.firstOrNull { it.kind == "laeuft" }?.percent ?: 0
    companion object {
        fun read(text: String): Status {
            val o = JSONObject(text)
            return Status(o.getString("text"), o.getBoolean("pause"), o.getInt("laufen"), o.getInt("warten"), o.getInt("fehler"), o.getJSONArray("auftraege").each { Order(it.getString("id"), it.getString("titel"), it.getString("projekt"), it.getString("status"), it.getInt("prozent"), it.optString("art")) }, o.getJSONArray("projekte").each { it.getString("name") }, o.optBoolean("darf"))
        }
    }
}
fun <T> JSONArray.each(read: (JSONObject) -> T) = (0 until length()).map { read(getJSONObject(it)) }
