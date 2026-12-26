package com.bbtred.redloop.hub

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLEncoder
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Order(val title: String, val project: String, val status: String, val percent: Int)
data class Status(val text: String, val pause: Boolean, val running: Int, val waiting: Int, val failed: Int, val orders: List<Order>, val projects: List<String>) {
    val short get() = when {
        pause -> "Pause"
        waiting > 0 -> if (waiting == 1) "1 wartet auf dich" else "$waiting warten auf dich"
        running > 0 -> if (running == 1) "1 läuft" else "$running laufen"
        failed > 0 -> "$failed mit Fehler"
        else -> "Alles ruhig"
    }
    companion object {
        fun read(text: String): Status {
            val o = JSONObject(text); val list = o.getJSONArray("auftraege"); val names = o.getJSONArray("projekte")
            return Status(o.getString("text"), o.getBoolean("pause"), o.getInt("laufen"), o.getInt("warten"), o.getInt("fehler"),
                (0 until list.length()).map { list.getJSONObject(it).let { t -> Order(t.getString("titel"), t.getString("projekt"), t.getString("status"), t.getInt("prozent")) } },
                (0 until names.length()).map { names.getJSONObject(it).getString("name") })
        }
    }
}

/** Der Zugang liegt verschlüsselt. Der Schlüssel dazu verlässt den sicheren Speicher von Android nie. */
class Access(val address: String, val key: String) {
    companion object {
        private const val ALIAS = "red-loop"
        private fun prefs(c: Context) = c.getSharedPreferences("zugang", Context.MODE_PRIVATE)
        private fun secret(): SecretKey {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()) }.generateKey()
        }
        fun load(c: Context): Access? = try {
            val box = Base64.decode(prefs(c).getString("schluessel", null) ?: return null, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, box, 0, 12)) }
            Access(prefs(c).getString("adresse", "")!!, String(cipher.doFinal(box, 12, box.size - 12)))
        } catch (_: Exception) { null }
        fun save(c: Context, a: Access) { val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secret()) }; prefs(c).edit().putString("adresse", a.address).putString("schluessel", Base64.encodeToString(cipher.iv + cipher.doFinal(a.key.toByteArray()), Base64.NO_WRAP)).apply() }
        fun remove(c: Context) = prefs(c).edit().clear().apply()
        /** Nur https. Der Schlüssel darf nie offen durchs Netz. */
        fun clean(address: String, key: String): Access {
            val text = address.trim().let { if ("://" in it) it else "https://$it" }
            val url = try { URI(text) } catch (_: Exception) { null }
            require(url?.scheme == "https" && !url.host.isNullOrEmpty()) { "Bitte die private Adresse eingeben, zum Beispiel macbook.beispiel.ts.net" }
            val secret = key.trim().removePrefix("Bearer ").trim()
            require(secret.length >= 32) { "Der Schlüssel ist zu kurz. Er steht in RED Loop unter Einstellungen, Siri und Kurzbefehle" }
            return Access("https://${url!!.host}${if (url.port > 0) ":${url.port}" else ""}", secret)
        }
    }
}

class Hub(private val access: Access) {
    private fun send(path: String, method: String, body: ByteArray? = null, type: String = "application/json"): String {
        val line = URL("${access.address}/kurz/$path").openConnection() as HttpURLConnection
        try {
            line.requestMethod = method; line.connectTimeout = 10_000; line.readTimeout = 30_000; line.instanceFollowRedirects = false; line.setRequestProperty("Authorization", "Bearer ${access.key}")
            if (body != null) { line.doOutput = true; line.setFixedLengthStreamingMode(body.size); line.setRequestProperty("Content-Type", type); line.outputStream.use { it.write(body) } }
            val code = line.responseCode; val text = (if (code < 400) line.inputStream else line.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401) throw HubProblem("Der Schlüssel stimmt nicht mehr")
            if (code != 200) throw HubProblem(try { JSONObject(text).getString("error") } catch (_: Exception) { "RED Loop antwortet mit $code" })
            return text
        } catch (e: HubProblem) { throw e } catch (_: IOException) { throw HubProblem("RED Loop ist nicht erreichbar. Läuft der Rechner, und ist das private Netz an?") } finally { line.disconnect() }
    }
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
    fun status() = Status.read(send("status", "GET"))
    fun order(text: String, project: String): String = JSONObject(send("auftrag", "POST", JSONObject().put("text", text).put("projekt", project).toString().toByteArray())).getString("text")
    fun share(image: ByteArray, text: String, project: String): String = JSONObject(send("bild?text=${enc(text)}&projekt=${enc(project)}", "POST", image, "application/octet-stream")).getString("text")
    fun pause(on: Boolean): String = JSONObject(send("pause", "POST", JSONObject().put("an", on).toString().toByteArray())).getString("text")
    fun stop(): String = JSONObject(send("stopp", "POST", "{}".toByteArray())).getString("text")
}
class HubProblem(text: String) : Exception(text)
