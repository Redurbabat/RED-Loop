package com.bbtred.redloop

import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.URI
import java.time.Instant
import java.util.Locale
import javax.net.ssl.HttpsURLConnection

/** Isolated HTTPS reader. No WebView, no redirect, no custom trust manager. */
object ServerStatusClient {
    const val MAX_BODY = 256 * 1024

    fun endpoint(origin: String): URI {
        val uri = URI(origin.trim())
        require(uri.scheme.equals("https", ignoreCase = true) && !uri.host.isNullOrBlank())
        require(uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null &&
            (uri.rawPath.isNullOrEmpty() || uri.rawPath == "/") &&
            (uri.port == -1 || uri.port in 1..65535))
        return URI("https", null, uri.host, uri.port, "/api/v1/mobile-summary", null, null)
    }

    fun validToken(token: String): Boolean =
        token.length in 32..512 && token.all { it.code in 33..126 }

    fun read(origin: String, token: String): ServerSnapshot {
        require(validToken(token))
        val connection = endpoint(origin).toURL().openConnection() as HttpsURLConnection
        try {
            connection.requestMethod = "GET"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 8000
            connection.readTimeout = 8000
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Authorization", "Bearer " + token)
            connection.setRequestProperty("Cache-Control", "no-store")
            val started = System.nanoTime()
            if (connection.responseCode != 200) throw IOException("Serverabfrage fehlgeschlagen.")
            if (connection.contentLengthLong > MAX_BODY) throw IOException("Antwort zu gross.")
            if (connection.contentType.orEmpty().substringBefore(';').trim().lowercase(Locale.ROOT) != "application/json")
                throw IOException("Unerwartetes Serverformat.")
            val bytes = ByteArrayOutputStream()
            connection.inputStream.use { input ->
                val buffer = ByteArray(4096)
                while (true) {
                    if (Thread.currentThread().isInterrupted || System.nanoTime() - started > 20_000_000_000L)
                        throw IOException("Abfrage abgebrochen.")
                    val size = input.read(buffer)
                    if (size < 0) break
                    if (bytes.size() + size > MAX_BODY) throw IOException("Antwort zu gross.")
                    bytes.write(buffer, 0, size)
                }
            }
            return ServerSnapshot.parse(bytes.toString(Charsets.UTF_8.name()))
        } finally {
            connection.disconnect()
        }
    }
}

data class ServerProject(val title: String, val state: String, val done: Int, val total: Int)
data class ServerSnapshot(
    val observedAt: String, val hostState: String, val hostObservedAt: String?,
    val memory: String, val storage: String, val cpuCount: Int?,
    val agents: Map<String, Int>, val runs: Map<String, Int>,
    val wakeEnabled: Boolean, val schedulerState: String, val rules: Map<String, Int>,
    val eventCount: Int, val projects: List<ServerProject>
) {
    companion object {
        private fun count(o: JSONObject, key: String, limit: Int = 100000): Int {
            val n = (o.get(key) as? Number)?.toDouble() ?: throw IllegalArgumentException()
            require(n.isFinite() && n % 1.0 == 0.0 && n in 0.0..limit.toDouble())
            return n.toInt()
        }
        private fun text(o: JSONObject, key: String, limit: Int = 200): String =
            o.getString(key).also { require(it.length in 1..limit && it.none { c -> c.code < 32 || c.code == 127 }) }
        private fun timestamp(o: JSONObject, key: String): String =
            text(o, key, 40).also { Instant.parse(it) }
        private fun states(o: JSONObject): Map<String, Int> {
            require(o.length() <= 32)
            return o.keys().asSequence().associateWith { key ->
                require(key.matches(Regex("[a-z_]{1,32}")))
                count(o, key)
            }
        }
        private fun capacity(o: JSONObject?): String {
            if (o == null) return "Nicht beobachtet"
            fun bytes(key: String): Double {
                val n = (o.get(key) as? Number)?.toDouble() ?: throw IllegalArgumentException()
                require(n.isFinite() && n >= 0 && n <= 9_007_199_254_740_991.0 && n % 1.0 == 0.0)
                return n
            }
            val free = bytes("availableBytes")
            val total = bytes("totalBytes")
            require(total > 0 && free <= total)
            return String.format(Locale.ROOT, "%.1f / %.1f GiB", free / 1073741824, total / 1073741824)
        }
        fun parse(body: String): ServerSnapshot {
            require(body.length <= ServerStatusClient.MAX_BODY)
            val v = JSONObject(body)
            require(v.getString("service") == "red-loop-mobile" &&
                count(v,"version",1) == 1 && v.getString("role") == "reader")
            val h = v.getJSONObject("host")
            val w = v.getJSONObject("alwaysOn")
            val hostState = text(h,"state")
            require(hostState in setOf("unknown","stale","critical","warning","healthy"))
            val scheduler = text(w,"schedulerState")
            require(scheduler in setOf("disabled","starting","stale","degraded","ready"))
            val rows = v.getJSONArray("projects")
            require(rows.length() <= 100)
            val projects = (0 until rows.length()).map { i ->
                val p = rows.getJSONObject(i)
                val state = text(p,"state")
                require(state in setOf("paused","ready","completed","stopped"))
                val total = count(p,"total",1000)
                ServerProject(text(p,"title"),state,count(p,"done",total),total)
            }
            return ServerSnapshot(timestamp(v,"observedAt"),hostState,
                if (h.isNull("observedAt")) null else timestamp(h,"observedAt"),
                capacity(h.optJSONObject("memory")),capacity(h.optJSONObject("storage")),
                if (h.isNull("cpuCount")) null else count(h,"cpuCount",65536),
                states(v.getJSONObject("agents")),states(v.getJSONObject("runs")),
                w.getBoolean("enabled"),scheduler,states(w.getJSONObject("rules")),
                count(w,"eventCount"),projects)
        }
    }
}
