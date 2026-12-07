package com.example.sipi_ai.data



import org.json.JSONArray
import org.json.JSONObject
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Запись встречи в формате серверного API (backend/tasks/speech_api.py). */
data class MeetingRecording(
    val id: String,
    val title: String,
    val status: String,
    val createdAt: String,
    val error: String,
    val canEdit: Boolean,
    val revision: Int,
    val transcript: String,
)

data class MeetingRecordings(
    val ready: Boolean,
    val dailyLimit: Int?,
    val recordings: List<MeetingRecording>,
)

/** optString отдаёт "null" для JSON null, поэтому читаем строки через эту функцию. */
private fun JSONObject.text(key: String): String = if (isNull(key)) "" else optString(key)

fun JSONObject.toMeetingRecording(): MeetingRecording = MeetingRecording(
    id = text("id"),
    title = text("title"),
    status = text("status"),
    createdAt = text("createdAt"),
    error = text("error"),
    canEdit = optBoolean("canEdit", false),
    revision = optInt("revision", 0),
    transcript = text("transcript"),
)

fun JSONObject.toMeetingRecordings(): MeetingRecordings {
    val items = optJSONArray("recordings") ?: JSONArray()
    return MeetingRecordings(
        ready = optBoolean("ready", false),
        dailyLimit = optInt("dailyLimit", 0).takeIf { it > 0 },
        recordings = (0 until items.length()).mapNotNull { items.optJSONObject(it)?.toMeetingRecording() },
    )
}

/** Дата создания в локальном часовом поясе, например 07.12.2026. */
fun MeetingRecording.dateLabel(): String = try {
    OffsetDateTime.parse(createdAt)
        .atZoneSameInstant(ZoneId.systemDefault())
        .format(DateTimeFormatter.ofPattern("dd.MM.yyyy"))
} catch (_: Exception) {
    ""
}