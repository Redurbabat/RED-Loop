package com.bbtred.redloop

import org.junit.Test
import org.junit.Assert.*
import org.json.JSONObject

class ServerStatusClientTest {
    private fun fixture() = JSONObject("""
      {"service":"red-loop-mobile","version":1,"role":"reader","observedAt":"2026-12-05T10:00:00Z",
      "projects":[{"title":"Fixture","state":"ready","done":1,"total":2}],
      "agents":{"ready":2},"runs":{"queued":1},
      "alwaysOn":{"enabled":true,"schedulerState":"ready","rules":{"active":1},"eventCount":4},
      "host":{"state":"stale","ageMs":50000,"observedAt":"2026-12-05T09:59:10Z","memory":null,"storage":null,"cpuCount":8}}
    """.trimIndent())

    @Test fun onlyExplicitHttpsOriginAccepted() {
        assertEquals("https://host.example:8443/api/v1/mobile-summary",
            ServerStatusClient.endpoint("https://host.example:8443/").toString())
        for (bad in listOf("http://host.example","https://u@host.example","https://host.example/path",
            "https://host.example?token=x","https://host.example/#x","file:///tmp/x","https://host.example:0")) {
            assertTrue(bad, runCatching { ServerStatusClient.endpoint(bad) }.isFailure)
        }
        assertTrue(ServerStatusClient.validToken("x".repeat(64)))
        assertFalse(ServerStatusClient.validToken("x".repeat(31)))
        assertFalse(ServerStatusClient.validToken("x".repeat(40)+"\n"))
    }

    @Test fun snapshotPreservesStaleHostAndReviewCounts() {
        val s = ServerSnapshot.parse(fixture().toString())
        assertEquals("stale",s.hostState)
        assertEquals(1,s.projects.single().done)
        assertEquals("Nicht beobachtet",s.memory)
        assertEquals(2,s.agents["ready"])
        assertEquals(4,s.eventCount)
    }

    @Test fun incompatibleOrOversizedResponsesFailClosed() {
        for (value in listOf(fixture().put("role","owner"),fixture().put("version",2),
            fixture().put("agents",JSONObject().put("wrong state",1)),
            fixture().put("runs",JSONObject().put("queued",-1)),
            fixture().put("projects",org.json.JSONArray().put(JSONObject().put("title","X").put("state","ready").put("total",1).put("done",2))))) {
            assertTrue(runCatching { ServerSnapshot.parse(value.toString()) }.isFailure)
        }
        assertTrue(runCatching { ServerSnapshot.parse(" ".repeat(ServerStatusClient.MAX_BODY+1)) }.isFailure)
    }
}
