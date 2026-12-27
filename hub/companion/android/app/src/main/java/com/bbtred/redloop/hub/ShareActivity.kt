package com.bbtred.redloop.hub

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.ArrayAdapter
import android.widget.ImageView
import android.widget.Spinner
import android.widget.Toast
import java.io.ByteArrayOutputStream

/** «Teilen, An RED Loop»: Bildschirmfoto oder Text wird ein Auftrag. */
class ShareActivity : Activity() {
    private var image: ByteArray? = null
    override fun onCreate(state: Bundle?) {
        super.onCreate(state); tint(); val access = Access.load(this); if (access == null) { Toast.makeText(this, "Bitte zuerst RED Loop verbinden", Toast.LENGTH_LONG).show(); startActivity(Intent(this, MainActivity::class.java)); finish(); return }
        val uri = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") (intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
        val picture = ImageView(this).apply { adjustViewBounds = true; maxHeight = dp(260); contentDescription = "Geteiltes Bild"; visibility = View.GONE }; val wish = field(if (uri == null) "Was soll gebaut werden?" else "Was soll anders sein? (freiwillig)", 3); val project = Spinner(this).apply { minimumHeight = dp(48); contentDescription = "Projekt"; visibility = View.GONE }; val note = words("", color = R.color.rot).apply { visibility = View.GONE }; val fail = { e: Throwable -> note.text = e.said(); note.visibility = View.VISIBLE }
        intent.getStringExtra(Intent.EXTRA_TEXT)?.let { wish.setText(it.take(6000)) }; val go = push("Senden", true) {}
        go.setOnClickListener { val t = wish.text.toString().trim(); val data = image; if (data == null && t.isEmpty()) { wish.error = "Bitte zuerst etwas schreiben"; return@setOnClickListener }; go.isEnabled = false; val p = project.selectedItem?.toString() ?: ""; later({ if (data != null) Hub(access).share(data, t, p) else Hub(access).order(t, p) }) { r -> go.isEnabled = true; r.onSuccess { Toast.makeText(this, it, Toast.LENGTH_LONG).show(); finish() }.onFailure { if (it is HubOffline && data == null) { Memory(this).run { waiting = waiting + Memory.Waiting(t, p) }; Toast.makeText(this, "Kein Netz. Der Auftrag geht später los.", Toast.LENGTH_LONG).show(); finish() } else fail(it) } } }
        setContentView(page(column(16).apply { addView(words("An RED Loop", 24f, true)); addView(card(picture, wish, project, note, go, push("Abbrechen") { finish() })) }))
        if (uri?.scheme == "content") { go.isEnabled = false; later({ small(uri) }) { r -> go.isEnabled = true; r.onSuccess { image = it; picture.setImageBitmap(BitmapFactory.decodeByteArray(it, 0, it.size)); picture.visibility = View.VISIBLE }.onFailure { fail(HubProblem("Das Bild lässt sich nicht öffnen")) } } }
        later({ Hub(access).status().first.projects }) { r -> r.onSuccess { project.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, it); project.visibility = if (it.size > 1) View.VISIBLE else View.GONE }.onFailure { if (it !is HubOffline) fail(it) } }
    }
    private fun small(uri: Uri): ByteArray {
        val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(contentResolver, uri)) { d, info, _ -> d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE; val big = maxOf(info.size.width, info.size.height); if (big > 2600) d.setTargetSize(maxOf(1, info.size.width * 2600 / big), maxOf(1, info.size.height * 2600 / big)) }
        return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray()
    }
}
