package com.bbtred.redloop.hub

import android.app.Activity
import android.os.Bundle
import android.graphics.Typeface
import android.view.View
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

/** Ein Auftrag im Detail. Auf dem Handy eine eigene Seite, auf dem Tablet die rechte Hälfte. */
class OrderPane(private val a: Activity, private val access: Access, private val id: String, private val demo: Boolean, private val done: () -> Unit) {
    val view: LinearLayout = a.column(16)
    private val note = a.words("", color = R.color.rot).apply { visibility = View.GONE; accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
    private var busy = false

    fun load(approveNow: Boolean = false) {
        if (demo) return draw(Detail.sample)
        view.removeAllViews(); view.addView(a.words("Wird geladen", color = R.color.leise))
        a.later({ Hub(access).detail(id) }) { r -> r.onSuccess { draw(it); if (approveNow) { if (it.approve) approve(it) else problem("Dieser Auftrag wartet nicht mehr auf dein Ja") } }.onFailure { view.removeAllViews(); view.addView(a.card(a.words(it.said()), a.push("Nochmals") { load() })) } }
    }
    private fun problem(text: String) { note.text = text; note.visibility = View.VISIBLE }
    private fun send(what: String, d: Detail, text: String = "") { if (busy) return; busy = true; note.visibility = View.GONE; a.later({ Hub(access).decide(what, d.id, d.state, text) }) { r -> busy = false; r.onSuccess { Toast.makeText(a, it, Toast.LENGTH_LONG).show(); done() }.onFailure { problem(it.said()) } } }
    private fun approve(d: Detail) = a.finger(d.title, ::problem) { send("freigeben", d) }
    private fun text(title: String, body: String) = a.card(a.words(title, 18f, true), a.words(body).apply { setTextIsSelectable(true) })

    private fun draw(d: Detail) {
        view.removeAllViews(); view.addView(note)
        view.addView(a.card(a.words(d.title, 22f, true), a.words(listOf(d.project, d.status, d.tests).filter { it.isNotEmpty() }.joinToString(" · "), 15f, color = R.color.leise)).apply {
            if (d.running) { addView(ProgressBar(a, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100; progress = d.percent; contentDescription = "Fortschritt" }); addView(a.push("Stoppen") { send("anhalten", d) }) }
            if (d.error.isNotEmpty()) addView(a.words(d.error, color = R.color.rot)); if (d.approve) { addView(a.push("Freigeben", true) { approve(d) }); addView(a.push("Verwerfen") { android.app.AlertDialog.Builder(a).setTitle("Auftrag verwerfen?").setMessage("Die Änderungen sind danach weg.").setPositiveButton("Verwerfen") { _, _ -> send("verwerfen", d) }.setNegativeButton("Abbrechen", null).show() }) }
        })
        if (d.change || d.answer) { val wish = a.field(if (d.answer) "Deine Antwort" else "Was soll anders sein?", 2); view.addView(a.card(a.words(if (d.answer) d.questions.joinToString("\n").ifEmpty { "Frage" } else "Etwas ändern lassen", 18f, true), wish, a.push("Senden") { val t = wish.text.toString().trim(); if (t.isEmpty()) wish.error = "Bitte zuerst etwas schreiben" else send(if (d.answer) "antworten" else "aendern", d, t) })) }
        if (d.simple.isNotEmpty()) view.addView(text("Einfach erklärt", d.simple)); if (d.report.isNotEmpty()) view.addView(text("Bericht", d.report))
        if (d.files.isNotEmpty()) view.addView(a.card(a.words("Änderungen", 18f, true)).apply { for (f in d.files) addView(file(f, d.files.size <= 3)); if (d.more > 0) addView(a.words("Dazu ${d.more} weitere Dateien. Am Rechner siehst du alle.", 14f, color = R.color.leise)) })
        view.addView(text("Auftrag", d.text))
    }
    private fun file(f: Changed, open: Boolean): View {
        val body = a.column(0).apply { visibility = if (open) View.VISIBLE else View.GONE }; var filled = false
        fun fill() {
            if (filled) return; filled = true; if (f.lines.isEmpty()) body.addView(a.words("Keine Textdatei", 14f, color = R.color.leise))
            for (l in f.lines) body.addView(TextView(a).apply {
                text = if (l.kind == '@') l.text else "${if (l.kind == '-') '−' else l.kind} ${l.text}"; textSize = 13f; typeface = if (l.kind == '@') Typeface.DEFAULT else Typeface.MONOSPACE; setPadding(a.dp(8), a.dp(if (l.kind == '@') 6 else 2), a.dp(8), a.dp(if (l.kind == '@') 6 else 2)); setTextColor(a.tone(if (l.kind == '@') R.color.leise else R.color.text))
                when (l.kind) { '+' -> { setBackgroundColor(a.getColor(R.color.dazu)); contentDescription = "Dazu: ${l.text}" }; '-' -> { setBackgroundColor(a.getColor(R.color.weg)); contentDescription = "Weg: ${l.text}" }; '@' -> setBackgroundColor(a.tone(R.color.seite)) }
            }); if (f.cut) body.addView(a.words("Gekürzt. Am Rechner siehst du alles.", 14f, color = R.color.leise))
        }
        if (open) fill(); val head = a.push("${f.name.substringAfterLast('/')}\n${f.was}, +${f.plus} −${f.minus}") { fill(); body.visibility = if (body.visibility == View.VISIBLE) View.GONE else View.VISIBLE }.apply { textSize = 15f; gravity = android.view.Gravity.START or android.view.Gravity.CENTER_VERTICAL; contentDescription = "${f.name}, ${f.was}, ${f.plus} Zeilen dazu, ${f.minus} weg. Zeilen zeigen oder verbergen" }
        return a.column(6).apply { addView(head); addView(body) }
    }
}
class OrderActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state); tint(); val access = Access.load(this); val id = intent.getStringExtra("id"); if (access == null || id == null) return finish()
        val pane = OrderPane(this, access, id, false) { finish() }; setContentView(page(column(16).apply { addView(push("Zurück") { finish() }, LinearLayout.LayoutParams(-2, -2)); addView(pane.view) })); pane.load(state == null && intent.getBooleanExtra("freigeben", false))
    }
}
