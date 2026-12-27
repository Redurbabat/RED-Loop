package com.bbtred.redloop.hub

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Letzter Stand und Aufträge, die ohne Netz entstanden sind. Schlüssel liegen hier nie. */
class Memory(c: Context) {
    data class Waiting(val text: String, val project: String)
    private val box = c.getSharedPreferences("stand", Context.MODE_PRIVATE)
    fun keep(raw: String) = box.edit().putString("roh", raw).putLong("um", System.currentTimeMillis()).apply()
    val seen: Pair<Status, Long>? get() = box.getString("roh", null)?.let { raw -> try { Status.read(raw) to box.getLong("um", 0) } catch (_: Exception) { null } }
    var waiting: List<Waiting>
        get() = try { JSONArray(box.getString("wartend", "[]")).each { Waiting(it.getString("text"), it.getString("projekt")) } } catch (_: Exception) { emptyList() }
        set(v) = box.edit().putString("wartend", JSONArray(v.map { JSONObject().put("text", it.text).put("projekt", it.project) }).toString()).apply()
    /** Aufträge, für die schon eine Mitteilung kam. */
    var told: Set<String> get() = box.getStringSet("gemeldet", null)?.toSet() ?: emptySet(); set(v) = box.edit().putStringSet("gemeldet", v).apply()
    var deviceColors: Boolean get() = box.getBoolean("farben", false); set(v) = box.edit().putBoolean("farben", v).apply()
    fun clear() = box.edit().clear().apply()
    /** Schickt Liegengebliebenes. Nur Netzfehler lassen den Rest liegen, Abgelehntes kommt als Text zurück. */
    fun flush(hub: Hub): String? {
        var said: String? = null
        synchronized(lock) { for (w in waiting) { try { hub.order(w.text, w.project) } catch (_: HubOffline) { return said } catch (e: HubProblem) { said = "«${w.text.take(40)}» wurde nicht angenommen: ${e.message}" }; waiting = waiting - w } }
        return said
    }
    private companion object { val lock = Any() }
}
