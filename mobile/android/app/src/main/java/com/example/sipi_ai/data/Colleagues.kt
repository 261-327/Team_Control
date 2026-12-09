package com.example.sipi_ai.data

import org.json.JSONArray
import org.json.JSONObject

/** Связь с коллегой. state: "accepted" | "incoming" | "outgoing" */
data class Colleague(
    val connectionId: Long,
    val userId: Long,
    val username: String,
    val name: String,
    val state: String,
    val projectIds: List<Long>,
    val pendingProjectIds: List<Long>,
)

data class ColleagueProject(val id: Long, val name: String)

data class ColleagueList(
    val colleagues: List<Colleague>,
    /** Проекты, которыми текущий пользователь может управлять (куда можно пригласить коллегу). */
    val projects: List<ColleagueProject>,
)

fun JSONObject.toColleagueList(): ColleagueList {
    val rows = optJSONArray("colleagues") ?: JSONArray()
    val projectRows = optJSONArray("projects") ?: JSONArray()
    return ColleagueList(
        colleagues = (0 until rows.length()).map { i ->
            val c = rows.getJSONObject(i)
            Colleague(
                connectionId = c.getLong("id"),
                userId = c.getLong("userId"),
                username = c.optString("username"),
                name = c.optString("name"),
                state = c.optString("state"),
                projectIds = c.longList("projectIds"),
                pendingProjectIds = c.longList("pendingProjectIds"),
            )
        },
        projects = (0 until projectRows.length()).map { i ->
            val p = projectRows.getJSONObject(i)
            ColleagueProject(p.getLong("id"), p.optString("name"))
        },
    )
}

private fun JSONObject.longList(key: String): List<Long> {
    val array = optJSONArray(key) ?: return emptyList()
    return (0 until array.length()).map { array.getLong(it) }
}