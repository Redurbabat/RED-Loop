package com.bbtred.redloop.hub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class HubTest {
    @Test fun readsStatus() {
        val s = Status.read("""{"text":"x","pause":false,"laufen":1,"warten":2,"fehler":0,"schlange":0,"kontingent":null,"auftraege":[{"id":"1","titel":"Bauen","projekt":"Redion","status":"Läuft","prozent":50}],"projekte":[{"name":"Redion","tests":null}]}""")
        assertEquals("2 warten auf dich", s.short); assertEquals("Bauen", s.orders[0].title); assertEquals(listOf("Redion"), s.projects)
    }
    @Test fun onlyHttps() {
        assertEquals("https://mac.ts.net", Access.clean(" mac.ts.net/x ", "Bearer " + "a".repeat(48)).address)
        assertThrows(IllegalArgumentException::class.java) { Access.clean("http://mac.ts.net", "a".repeat(48)) }
        assertThrows(IllegalArgumentException::class.java) { Access.clean("mac.ts.net", "kurz") }
    }
}
