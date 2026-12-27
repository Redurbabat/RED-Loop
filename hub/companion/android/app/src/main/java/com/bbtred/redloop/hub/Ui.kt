package com.bbtred.redloop.hub

import android.app.Activity
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.os.Build
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.concurrent.thread

/** Auf Wunsch die Farben des Geräts (ab Android 12), sonst die von RED Loop. Die Stufen sind so gewählt, dass Text überall lesbar bleibt. */
fun Activity.tone(id: Int): Int {
    if (Build.VERSION.SDK_INT < 31 || !Memory(this).deviceColors) return getColor(id); val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    return getColor(when (id) {
        R.color.seite -> if (night) android.R.color.system_neutral1_900 else android.R.color.system_neutral1_50; R.color.karte -> if (night) android.R.color.system_neutral2_800 else android.R.color.system_neutral1_10; R.color.linie -> if (night) android.R.color.system_neutral2_700 else android.R.color.system_neutral2_200
        R.color.text -> if (night) android.R.color.system_neutral1_50 else android.R.color.system_neutral1_900; R.color.leise -> if (night) android.R.color.system_neutral2_200 else android.R.color.system_neutral2_700; R.color.rot -> if (night) android.R.color.system_accent1_200 else android.R.color.system_accent1_600; R.color.aufrot -> if (night) android.R.color.system_accent1_900 else android.R.color.system_accent1_0; else -> id
    })
}
fun Activity.tint() { @Suppress("DEPRECATION") if (Build.VERSION.SDK_INT < 35) { window.statusBarColor = tone(R.color.seite); window.navigationBarColor = tone(R.color.seite) } }
/** Kleine Bausteine, damit alle Seiten gleich aussehen. */
fun Activity.dp(n: Int) = (n * resources.displayMetrics.density).toInt()
fun Activity.column(gap: Int = 12) = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; showDividers = LinearLayout.SHOW_DIVIDER_MIDDLE; dividerDrawable = GradientDrawable().apply { setSize(dp(gap), dp(gap)); setColor(0) } }
fun Activity.words(text: String, size: Float = 16f, bold: Boolean = false, color: Int = R.color.text) = TextView(this).apply { this.text = text; textSize = size; setTextColor(tone(color)); if (bold) typeface = Typeface.DEFAULT_BOLD }
fun Activity.card(vararg views: View) = column().apply { background = GradientDrawable().apply { cornerRadius = dp(16).toFloat(); setColor(tone(R.color.karte)); setStroke(dp(1), tone(R.color.linie)) }; setPadding(dp(16), dp(16), dp(16), dp(16)); views.forEach { addView(it) } }
fun Activity.push(text: String, main: Boolean = false, action: () -> Unit) = Button(this).apply {
    this.text = text; isAllCaps = false; textSize = 16f; minHeight = dp(48); stateListAnimator = null; setTextColor(tone(if (main) R.color.aufrot else R.color.text))
    val shape = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(tone(if (main) R.color.rot else R.color.karte)); if (!main) setStroke(dp(1), tone(R.color.linie)) }
    background = RippleDrawable(ColorStateList.valueOf(tone(R.color.leise) and 0x40FFFFFF), shape, null); setPadding(dp(16), dp(8), dp(16), dp(8)); setOnClickListener { action() }
}
fun Activity.field(hint: String, lines: Int = 1) = EditText(this).apply {
    this.hint = hint; textSize = 16f; minHeight = dp(48); setTextColor(tone(R.color.text)); setHintTextColor(tone(R.color.leise)); setPadding(dp(14), dp(12), dp(14), dp(12)); if (lines > 1) { minLines = lines; gravity = Gravity.TOP } else isSingleLine = true
    background = GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setColor(tone(R.color.seite)); setStroke(dp(1), tone(R.color.leise)) }
}
/** Seite mit Platz für Kamera, Leisten und Tastatur. */
fun Activity.page(content: View) = ScrollView(this).apply {
    isFillViewport = true; setBackgroundColor(tone(R.color.seite)); addView(content); content.setPadding(dp(16), dp(16), dp(16), dp(24)); clipToPadding = false
    setOnApplyWindowInsetsListener { v, i ->
        if (Build.VERSION.SDK_INT >= 30) { val b = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()); v.setPadding(b.left, b.top, b.right, b.bottom) } else @Suppress("DEPRECATION") v.setPadding(i.systemWindowInsetLeft, i.systemWindowInsetTop, i.systemWindowInsetRight, i.systemWindowInsetBottom)
        i
    }
}
/** Netz im Hintergrund, Ergebnis zurück auf der Seite. */
fun <T> Activity.later(work: () -> T, done: (Result<T>) -> Unit) { thread { val r = runCatching(work); runOnUiThread { if (!isDestroyed) done(r) } } }
fun Throwable.said() = if (this is HubProblem || this is IllegalArgumentException) message ?: "Das ging nicht" else "Das ging nicht"
