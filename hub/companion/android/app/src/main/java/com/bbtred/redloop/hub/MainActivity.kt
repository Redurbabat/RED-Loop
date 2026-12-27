package com.bbtred.redloop.hub

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.View
import android.widget.ArrayAdapter
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private val clock = Handler(Looper.getMainLooper())
    private var access: Access? = null
    private var shown: Status? = null
    private var asking = false
    private val demo by lazy { applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0 && intent.getBooleanExtra("demo", false) }
    private val tick = object : Runnable { override fun run() { look(); clock.postDelayed(this, 8000) } }

    private lateinit var problem: TextView; private lateinit var short: TextView; private lateinit var text: TextView; private lateinit var pause: android.widget.Button; private lateinit var orders: LinearLayout; private lateinit var project: Spinner; private lateinit var wish: android.widget.EditText; private lateinit var liegen: LinearLayout
    /** Auf dem Tablet liegt der gewählte Auftrag rechts daneben. */
    private var side: LinearLayout? = null; private var chosen: String? = null

    override fun onCreate(state: Bundle?) { super.onCreate(state); tint(); chosen = state?.getString("auftrag"); access = if (demo) Access("https://demo.invalid", "") else Access.load(this); if (access == null) setup() else home() }
    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); out.putString("auftrag", chosen) }
    override fun onNewIntent(i: android.content.Intent) { super.onNewIntent(i); setIntent(i); fresh() }
    /** «Neuer Auftrag» im Widget: gleich ins Feld. */
    private fun fresh() { if (intent.action == "neu" && access != null) { intent.action = null; wish.requestFocus(); wish.postDelayed({ getSystemService(android.view.inputmethod.InputMethodManager::class.java).showSoftInput(wish, 0) }, 300) } }
    override fun onResume() { super.onResume(); if (access != null) tick.run() }
    override fun onPause() { super.onPause(); clock.removeCallbacks(tick) }

    private fun setup() {
        val address = field("macbook.beispiel.ts.net").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI }; val key = field("Schlüssel").apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD; typeface = android.graphics.Typeface.DEFAULT }; val note = words("", color = R.color.rot).apply { visibility = View.GONE }
        val go = push("Verbinden", true) {}
        go.setOnClickListener {
            go.isEnabled = false; note.visibility = View.GONE
            later({ Access.clean(address.text.toString(), key.text.toString()).also { Hub(it).status() } }) { r -> go.isEnabled = true; r.onSuccess { Access.save(this, it); access = it; home(); tick.run(); LookJob.plan(this); if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1) }.onFailure { note.text = it.said(); note.visibility = View.VISIBLE } }
        }
        setContentView(page(column(16).apply { addView(words("RED Loop", 28f, true)); addView(card(words("Dein Rechner", 18f, true), address, key, note, go, words("Beides steht in RED Loop unter Einstellungen: «Privates Netz» und «Siri, Kurzbefehle und Widget». Der Schlüssel kann Aufträge anlegen und anhalten, aber nichts freigeben.", 14f, color = R.color.leise))) }))
    }

    private fun home() {
        problem = words("", color = R.color.rot).apply { visibility = View.GONE; accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }; short = words("Wird geladen", 22f, true); text = words("", 15f, color = R.color.leise); orders = column(12); project = Spinner(this).apply { minimumHeight = dp(48); contentDescription = "Projekt"; visibility = View.GONE }
        pause = push("Pause") { act { Hub(access!!).pause(shown?.pause != true) } }
        val stop = push("Not-Stopp") { AlertDialog.Builder(this).setTitle("Sofort alles anhalten?").setPositiveButton("Anhalten") { _, _ -> act { Hub(access!!).stop() } }.setNegativeButton("Abbrechen", null).show() }.apply { setTextColor(getColor(R.color.rot)) }
        wish = field("Was soll gebaut werden?", 3); liegen = column(8); val send = push("Abschicken", true) { val t = wish.text.toString().trim(); if (t.isEmpty()) { wish.requestFocus(); wish.error = "Bitte zuerst etwas schreiben" } else { val p = project.selectedItem?.toString() ?: ""; act({ wish.text.clear() }) { try { Hub(access!!).order(t, p) } catch (_: HubOffline) { Memory(this).run { waiting = waiting + Memory.Waiting(t, p) }; "Kein Netz. Der Auftrag geht los, sobald RED Loop erreichbar ist." } } } }
        val row = LinearLayout(this).apply { addView(pause, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(8) }); addView(stop, LinearLayout.LayoutParams(0, -2, 1f)) }
        val leave = push("Verbindung trennen") { AlertDialog.Builder(this).setTitle("Verbindung trennen?").setMessage("Der Schlüssel wird von diesem Gerät gelöscht.").setPositiveButton("Trennen") { _, _ -> Access.remove(this); Memory(this).clear(); LookJob.stop(this); chosen = null; side = null; access = null; shown = null; clock.removeCallbacks(tick); StandWidget.draw(this, null, "Öffne die App zum Verbinden"); setup() }.setNegativeButton("Abbrechen", null).show() }
        val look = push(if (Memory(this).deviceColors) "Farben von RED Loop" else "Farben vom Gerät") { Memory(this).run { deviceColors = !deviceColors }; recreate() }
        val list = column(16).apply { addView(words("RED Loop", 28f, true)); addView(problem); addView(card(short, text, row)); addView(card(words("Neuer Auftrag", 18f, true), wish, project, send)); addView(liegen); addView(orders); if (Build.VERSION.SDK_INT >= 31) addView(look); addView(leave) }
        if (resources.configuration.screenWidthDp >= 720) { val right = column(16); side = right; setContentView(LinearLayout(this).apply { setBackgroundColor(tone(R.color.seite)); addView(page(list), LinearLayout.LayoutParams(0, -1, 2f)); addView(page(right), LinearLayout.LayoutParams(0, -1, 3f)) }); choose(chosen) } else { side = null; setContentView(page(list)) }
        val old = shown; if (old != null) show(old) else if (!demo) Memory(this).seen?.let { show(it.first) }; fresh()
        if (demo) { if (side != null) choose("2"); show(Status("Ein Auftrag läuft: Kalender bauen.", false, 1, 1, 0, listOf(Order("1", "Kalender bauen", "Redion", "Läuft", 60, "laeuft"), Order("2", "Export als PDF schneidet lange Tabellen ab", "RED-Bit", "Freigabe nötig", 100, "freigabe")), listOf("Redion", "RED-Bit"), true)); if (intent.getStringExtra("seite") == "auftrag") { val pane = OrderPane(this, access!!, "2", true) {}; setContentView(page(pane.view)); pane.load() } }
    }
    private fun choose(id: String?) { val box = side ?: return; chosen = id; box.removeAllViews(); if (id == null) box.addView(card(words("Kein Auftrag gewählt", 18f, true), words("Tippe links auf einen Auftrag. Dann siehst du, was sich ändert.", color = R.color.leise))) else { val pane = OrderPane(this, access!!, id, demo) { choose(null); look() }; box.addView(pane.view); pane.load() } }
    private fun act(after: () -> Unit = {}, work: () -> String) = later(work) { r -> r.onSuccess { Toast.makeText(this, it, Toast.LENGTH_LONG).show(); after(); look() }.onFailure { fail(it) } }
    private fun fail(e: Throwable) { problem.text = e.said(); problem.visibility = View.VISIBLE }
    private fun look() { val a = access ?: return; if (asking || demo) return; asking = true; later({ val hub = Hub(a); val memory = Memory(this); hub.status().also { memory.keep(it.second) }.let { if (memory.waiting.isEmpty()) it.first to null else { val said = memory.flush(hub); hub.status().first to said } } }) { r -> asking = false; if (access == null) return@later; r.onSuccess { (s, said) -> if (said == null) problem.visibility = View.GONE else fail(HubProblem(said)); show(s); StandWidget.draw(this, s, null) }.onFailure { fail(it); Memory(this).seen?.let { old -> problem.append("\nStand von ${android.text.format.DateUtils.formatDateTime(this, old.second, android.text.format.DateUtils.FORMAT_SHOW_TIME or android.text.format.DateUtils.FORMAT_SHOW_DATE)}") }; rest() } } }
    private fun rest() { val w = Memory(this).waiting; liegen.removeAllViews(); if (w.isNotEmpty()) liegen.addView(card(words("Wartet auf Netz", 18f, true)).apply { for (o in w) addView(words(o.text.take(200), 15f)); addView(push("Alle löschen") { AlertDialog.Builder(this@MainActivity).setTitle("Wartende Aufträge löschen?").setPositiveButton("Löschen") { _, _ -> Memory(this@MainActivity).waiting = emptyList(); rest() }.setNegativeButton("Abbrechen", null).show() }) }) }
    private fun show(s: Status) {
        rest()
        if (shown?.projects != s.projects || project.adapter == null) { project.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, s.projects); project.visibility = if (s.projects.size > 1) View.VISIBLE else View.GONE }
        if (shown == s && orders.childCount > 0) return; shown = s; short.text = s.short; text.text = s.text; pause.text = if (s.pause) "Weiter" else "Pause"; orders.removeAllViews()
        for (o in s.orders) orders.addView(card(words(o.title, 16f, true), words("${o.project} · ${o.status}", 14f, color = R.color.leise)).apply { if (o.percent in 1..99) addView(ProgressBar(this@MainActivity, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; progress = o.percent; contentDescription = "Fortschritt" }); isFocusable = true; foreground = getDrawable(android.util.TypedValue().also { theme.resolveAttribute(android.R.attr.selectableItemBackground, it, true) }.resourceId); setOnClickListener { if (side != null) choose(o.id) else if (!demo) startActivity(android.content.Intent(this@MainActivity, OrderActivity::class.java).putExtra("id", o.id)) } })
    }
}
