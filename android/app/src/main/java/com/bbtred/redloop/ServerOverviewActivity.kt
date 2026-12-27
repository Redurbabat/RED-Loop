package com.bbtred.redloop

import android.os.Bundle
import android.text.InputType
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.util.concurrent.Executors
import java.util.concurrent.Future

/** Foreground-only private server reader. Credentials are never saved. */
class ServerOverviewActivity : AppCompatActivity() {
    private val worker = Executors.newSingleThreadExecutor()
    private var generation = 0L
    private var pending: Future<*>? = null
    private lateinit var address: EditText
    private lateinit var token: EditText
    private lateinit var result: LinearLayout
    private lateinit var status: TextView
    private lateinit var refresh: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(24))
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        }
        setContentView(ScrollView(this).apply { fitsSystemWindows = true; addView(root) })
        root.addView(Button(this).apply {
            text = "Zurück zu Chats"; isAllCaps = false
            setOnClickListener { finish() }
        })
        root.addView(label("RED LOOP · Server", 24f))
        root.addView(label("Private HTTPS-Verbindung zum Mini-PC. Nur lesen; keine Aufträge starten oder freigeben.", 14f))
        root.addView(label("HTTPS-Adresse", 14f))
        address = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            hint = "https://dein-server.example"
            setSingleLine(true); isSaveEnabled = false
        }
        root.addView(address)
        root.addView(label("Separater RED_LOOP_READ_TOKEN", 14f))
        token = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine(true); isSaveEnabled = false
        }
        root.addView(token)
        root.addView(label("Der Lesetoken wird beim Verlassen verworfen und nicht gespeichert.", 13f))
        refresh = Button(this).apply {
            text = "Serverstatus abrufen"; isAllCaps = false; minimumHeight = dp(48)
            setOnClickListener { load() }
        }
        root.addView(refresh)
        status = label("Noch nicht verbunden.", 14f)
        root.addView(status)
        result = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(result)
    }

    private fun load() {
        if (pending != null) return
        val host = address.text.toString()
        val key = token.text.toString()
        if (runCatching { ServerStatusClient.endpoint(host) }.isFailure || !ServerStatusClient.validToken(key)) {
            status.text = "Gültige HTTPS-Adresse und separaten Lesetoken eingeben."
            return
        }
        val current = ++generation
        result.removeAllViews()
        refresh.isEnabled = false; address.isEnabled = false; token.isEnabled = false
        status.text = "Verbindung wird geprüft …"
        pending = worker.submit {
            val response = runCatching { ServerStatusClient.read(host, key) }
            runOnUiThread {
                if (current != generation || isFinishing || isDestroyed) return@runOnUiThread
                pending = null
                refresh.isEnabled = true; address.isEnabled = true; token.isEnabled = true
                response.onSuccess { render(it) }.onFailure {
                    status.text = "Keine gültige Serverantwort. HTTPS, VPN, Lesetoken und Server-Version prüfen."
                }
            }
        }
    }

    private fun render(s: ServerSnapshot) {
        status.text = "Abgerufen: " + s.observedAt
        result.removeAllViews()
        fun section(title: String, value: String) {
            result.addView(label(title, 19f)); result.addView(label(value, 15f))
        }
        fun counts(values: Map<String, Int>) =
            if (values.isEmpty()) "Keine" else values.entries.sortedBy { it.key }.joinToString(" · ") { it.key + ": " + it.value }
        val health = mapOf("healthy" to "Beobachtete Prüfungen in Ordnung", "unknown" to "Nicht beobachtet",
            "stale" to "Watchdog-Signal veraltet", "critical" to "Kritisch", "warning" to "Warnung")
        section("Mini-PC", (health[s.hostState] ?: "Unbekannt") +
            "\nWatchdog: " + (s.hostObservedAt ?: "Nicht beobachtet") +
            "\nRAM frei: " + s.memory + "\nSpeicher frei: " + s.storage +
            "\nLogische CPUs: " + (s.cpuCount?.toString() ?: "Unbekannt"))
        section("Always-on", (if (s.wakeEnabled) "Aktiviert" else "Deaktiviert") +
            " · " + s.schedulerState + "\nRegeln: " + counts(s.rules) + "\nArchiv-Ereignisse: " + s.eventCount)
        section("Agenten", counts(s.agents))
        section("Ausführungen", counts(s.runs))
        result.addView(label("Projekte (" + s.projects.size + ")", 19f))
        for (p in s.projects) result.addView(label(p.title + "\n" + p.state + " · " + p.done + "/" + p.total + " Aufgaben freigegeben", 15f))
        result.addView(label("Momentaufnahme; nicht automatisch aktualisiert. Keine unabhängige Bestätigung des Dauerbetriebs.", 13f))
    }

    private fun label(value: String, size: Float) = TextView(this).apply {
        text = value; textSize = size; setPadding(0, dp(8), 0, dp(6))
    }

    override fun onStop() {
        generation++
        pending?.cancel(true); pending = null
        token.text.clear(); result.removeAllViews()
        refresh.isEnabled = true; address.isEnabled = true; token.isEnabled = true
        status.text = "Getrennt. Lesetoken erneut eingeben."
        super.onStop()
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}
