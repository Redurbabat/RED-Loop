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

    private lateinit var problem: TextView; private lateinit var short: TextView; private lateinit var text: TextView; private lateinit var pause: android.widget.Button; private lateinit var orders: LinearLayout; private lateinit var project: Spinner

    override fun onCreate(state: Bundle?) { super.onCreate(state); access = if (demo) Access("https://demo.invalid", "") else Access.load(this); if (access == null) setup() else home() }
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
        val wish = field("Was soll gebaut werden?", 3); val send = push("Abschicken", true) { val t = wish.text.toString().trim(); if (t.isEmpty()) { wish.requestFocus(); wish.error = "Bitte zuerst etwas schreiben" } else { val p = project.selectedItem?.toString() ?: ""; act({ wish.text.clear() }) { Hub(access!!).order(t, p) } } }
        val row = LinearLayout(this).apply { addView(pause, LinearLayout.LayoutParams(0, -2, 1f).apply { marginEnd = dp(8) }); addView(stop, LinearLayout.LayoutParams(0, -2, 1f)) }
        val leave = push("Verbindung trennen") { AlertDialog.Builder(this).setTitle("Verbindung trennen?").setMessage("Der Schlüssel wird von diesem Gerät gelöscht.").setPositiveButton("Trennen") { _, _ -> Access.remove(this); LookJob.stop(this); access = null; shown = null; clock.removeCallbacks(tick); StandWidget.draw(this, null, "Öffne die App zum Verbinden"); setup() }.setNegativeButton("Abbrechen", null).show() }
        setContentView(page(column(16).apply { addView(words("RED Loop", 28f, true)); addView(problem); addView(card(short, text, row)); addView(card(words("Neuer Auftrag", 18f, true), wish, project, send)); addView(orders); addView(leave) })); shown?.let { show(it) }
        if (demo) show(Status("Ein Auftrag läuft: Kalender bauen.", false, 1, 1, 0, listOf(Order("Kalender bauen", "Redion", "Läuft", 60), Order("Export als PDF schneidet lange Tabellen ab", "RED-Bit", "Wartet auf Freigabe", 100)), listOf("Redion", "RED-Bit")))
    }
    private fun act(after: () -> Unit = {}, work: () -> String) = later(work) { r -> r.onSuccess { Toast.makeText(this, it, Toast.LENGTH_LONG).show(); after(); look() }.onFailure { fail(it) } }
    private fun fail(e: Throwable) { problem.text = e.said(); problem.visibility = View.VISIBLE }
    private fun look() { val a = access ?: return; if (asking || demo) return; asking = true; later({ Hub(a).status() }) { r -> asking = false; if (access == null) return@later; r.onSuccess { problem.visibility = View.GONE; show(it); StandWidget.draw(this, it, null) }.onFailure { fail(it) } } }
    private fun show(s: Status) {
        if (shown?.projects != s.projects || project.adapter == null) { project.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, s.projects); project.visibility = if (s.projects.size > 1) View.VISIBLE else View.GONE }
        if (shown == s && orders.childCount > 0) return; shown = s; short.text = s.short; text.text = s.text; pause.text = if (s.pause) "Weiter" else "Pause"; orders.removeAllViews()
        for (o in s.orders) orders.addView(card(words(o.title, 16f, true), words("${o.project} · ${o.status}", 14f, color = R.color.leise)).apply { if (o.percent in 1..99) addView(ProgressBar(this@MainActivity, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; progress = o.percent; contentDescription = "Fortschritt" }) })
    }
}
