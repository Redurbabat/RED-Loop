package com.bbtred.redloop.hub

import android.app.Activity
import android.app.AlertDialog
import android.content.pm.ApplicationInfo
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.Wearable
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Stand auf der Uhr, dazu Pause und Not-Stopp. Gefragt wird immer das Handy. */
class WatchActivity : Activity() {
    private val clock = Handler(Looper.getMainLooper()); private val tick = object : Runnable { override fun run() { ask("stand"); clock.postDelayed(this, 10_000) } }
    private val demo by lazy { applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 && intent.getBooleanExtra("demo", false) }
    private lateinit var short: TextView; private lateinit var text: TextView; private lateinit var bar: ProgressBar; private lateinit var pause: Button; private lateinit var stop: Button; private var shown: Status? = null; private var busy = false
    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state); fun words(size: Float, color: Int) = TextView(this).apply { textSize = size; setTextColor(color); gravity = Gravity.CENTER }
        fun push(label: String, back: Int, ink: Int, go: () -> Unit) = Button(this).apply { text = label; isAllCaps = false; textSize = 16f; minHeight = dp(52); stateListAnimator = null; setTextColor(ink); background = RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), GradientDrawable().apply { cornerRadius = dp(26).toFloat(); setColor(back) }, null); setOnClickListener { go() }; visibility = View.GONE }
        short = words(20f, Color.WHITE).apply { typeface = Typeface.DEFAULT_BOLD; text = "Wird geladen" }; text = words(14f, 0xFFC9C6D3.toInt()); bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; progressTintList = ColorStateList.valueOf(0xFFFF6B85.toInt()); contentDescription = "Fortschritt"; visibility = View.GONE }
        pause = push("Pause", 0xFF2C2E40.toInt(), Color.WHITE) { ask(if (shown?.pause == true) "weiter" else "pause") }; stop = push("Not-Stopp", 0xFFFF6B85.toInt(), 0xFF1A0509.toInt()) { AlertDialog.Builder(this).setMessage("Sofort alles anhalten?").setPositiveButton("Ja") { _, _ -> ask("stopp") }.setNegativeButton("Nein", null).show() }
        val gap = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) }; val wide = resources.displayMetrics.widthPixels; val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(wide / 9, wide / 6, wide / 9, wide / 5); addView(short); for (v in listOf(text, bar, pause, stop)) addView(v, LinearLayout.LayoutParams(gap)) }
        setContentView(ScrollView(this).apply { setBackgroundColor(Color.BLACK); isFillViewport = true; addView(box); requestFocus() }); if (demo) show(Status("Ein Auftrag läuft: Kalender bauen.", false, 1, 1, 0, listOf(Order("1", "Kalender bauen", "Redion", "Läuft", 60, "laeuft")), listOf("Redion"), true))
    }
    override fun onResume() { super.onResume(); if (!demo) tick.run() }
    override fun onPause() { super.onPause(); clock.removeCallbacks(tick) }
    private fun ask(what: String) {
        if (busy || demo) return; busy = true
        thread {
            val said = try { val near = Tasks.await(Wearable.getNodeClient(this).connectedNodes, 5, TimeUnit.SECONDS).let { all -> all.firstOrNull { it.isNearby } ?: all.firstOrNull() }; if (near == null) "-Das Handy ist nicht verbunden" else String(Tasks.await(Wearable.getMessageClient(this).sendRequest(near.id, "/kurz/$what", ByteArray(0)), 25, TimeUnit.SECONDS)) } catch (_: Exception) { "-Das Handy antwortet nicht" }
            val s = if (said.startsWith("+")) try { Status.read(said.drop(1)) } catch (_: Exception) { null } else null; runOnUiThread { busy = false; if (!isDestroyed) { if (s != null) show(s) else { text.text = said.drop(1).ifEmpty { "Das ging nicht" }; if (shown == null) short.text = "RED Loop" } } }
        }
    }
    private fun show(s: Status) { shown = s; short.text = s.short; text.text = s.orders.firstOrNull()?.title ?: "Nichts zu tun"; bar.progress = s.percent; bar.visibility = if (s.percent in 1..99) View.VISIBLE else View.GONE; pause.text = if (s.pause) "Weiter" else "Pause"; pause.visibility = View.VISIBLE; stop.visibility = View.VISIBLE }
}
