package com.bbtred.redloop.hub

import org.json.JSONObject

data class Line(val kind: Char, val text: String)
data class Changed(val name: String, val was: String, val plus: Int, val minus: Int, val lines: List<Line>, val cut: Boolean)
data class Detail(val id: String, val title: String, val project: String, val status: String, val text: String, val report: String, val simple: String, val tests: String, val questions: List<String>, val error: String, val state: String, val running: Boolean, val percent: Int, val approve: Boolean, val change: Boolean, val answer: Boolean, val files: List<Changed>, val more: Int) {
    companion object {
        fun read(text: String): Detail {
            val o = JSONObject(text); val asked = o.getJSONArray("fragen")
            return Detail(o.getString("id"), o.getString("titel"), o.getString("projekt"), o.getString("status"), o.getString("text"), o.getString("bericht"), o.getString("einfach"), o.getString("tests"), (0 until asked.length()).map { asked.getString(it) }, o.getString("fehler"), o.getString("stand"), o.getBoolean("laeuft"), o.getInt("prozent"), o.getBoolean("freigeben"), o.getBoolean("aendern"), o.getBoolean("antworten"),
                o.getJSONArray("dateien").each { f -> Changed(f.getString("name"), f.getString("was"), f.getInt("plus"), f.getInt("minus"), f.getJSONArray("zeilen").each { Line(it.getString("art").firstOrNull() ?: ' ', it.getString("text")) }, f.getBoolean("gekuerzt")) }, o.getInt("mehr"))
        }
        val sample = Detail("2", "Suche findet Umlaute", "Redion", "Freigabe nötig", "Die Suche soll «Zurich» finden, wenn «Zürich» gemeint ist.", "Vor dem Vergleich werden Akzente entfernt. Ein Test prüft acht Schreibweisen.", "", "Tests bestanden", emptyList(), "", "abc", false, 100, true, true, false,
            listOf(Changed("src/suche.ts", "geändert", 2, 1, listOf(Line('@', "Ab Zeile 12  function finde(text)"), Line(' ', "  const alle = notizen.lesen();"), Line('-', "  return alle.filter(n => n.titel.includes(text));"), Line('+', "  const gesucht = ohneAkzente(text).toLowerCase();"), Line('+', "  return alle.filter(n => ohneAkzente(n.titel).toLowerCase().includes(gesucht));"), Line(' ', "}")), false)), 0)
    }
}
