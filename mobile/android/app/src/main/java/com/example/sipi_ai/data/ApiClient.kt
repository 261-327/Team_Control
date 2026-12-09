package com.example.sipi_ai.data

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.example.sipi_ai.BuildConfig
import com.example.sipi_ai.util.projectKey
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.io.File
import java.io.OutputStream
import java.util.UUID
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import com.example.sipi_ai.ui.register.LoginActivity

/** Тело запроса в готовом виде (например, multipart/form-data). */
class RawBody(val contentType: String, val length: Long, val write: (OutputStream) -> Unit)

/** Session and CSRF aware client for the Django API shared with the website. */
object ApiClient {
    val siteBaseUrl: String get() = BuildConfig.API_BASE_URL.removeSuffix("api/")
    private const val PREFS = "sipi_api_session"
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val sessionRedirectStarted = AtomicBoolean(false)
    private lateinit var app: Context
    private var csrf: String? = null

    fun initialize(context: Context) {
        app = context.applicationContext
        csrf = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("csrf", null)
    }

    fun warmUp(done: (Result<Unit>) -> Unit) = request("GET", "bootstrap/", null, done = { done(it.map { Unit }) })

    fun login(username: String, password: String, done: (Result<String>) -> Unit) = post(
        "auth/login/", JSONObject().put("username", username).put("password", password), done
    ) { it.optString("email", username) }

    fun register(name: String, username: String, email: String, password: String, done: (Result<String>) -> Unit) = post(
        "auth/register/", JSONObject().put("name", name).put("username", username)
            .put("email", email).put("password", password).put("passwordConfirm", password), done
    ) { it.optString("email", email) }

    fun verify(code: String, done: (Result<Unit>) -> Unit) = post(
        "auth/verify/", JSONObject().put("code", code), done
    ) { markSessionAuthenticated(); Unit }

    fun resendCode(done: (Result<Unit>) -> Unit) = post("auth/resend/", JSONObject(), done) { Unit }

    fun requestPasswordReset(email: String, done: (Result<Unit>) -> Unit) = post(
        "auth/password-reset/", JSONObject().put("email", email), done
    ) { Unit }

    fun logout(done: (Result<JSONObject>) -> Unit) = post("auth/logout/", JSONObject(), done) { it }

    fun updateProfile(name: String, bio: String, done: (Result<JSONObject>) -> Unit) = post(
        "profile/", JSONObject().put("name", name).put("bio", bio), done, "PATCH"
    ) { it }

    fun clearSession() {
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
        csrf = null
    }

    fun clearLocalAccountState() {
        clearSession()
        UserStore(app).clear()
        ProjectRepository.replaceFromServer(emptyList(), emptyList())
        TaskRepository.replaceFromServer(emptyList())
    }

    private fun markSessionAuthenticated() {
        sessionRedirectStarted.set(false)
    }

    fun hasAuthenticatedSession(snapshot: JSONObject): Boolean {
        val sessionValue = snapshot.opt("sessionId")
        if (sessionValue == null || sessionValue === JSONObject.NULL) return false
        val sessionId = sessionValue.toString().toLongOrNull() ?: return false
        val users = snapshot.optJSONArray("users") ?: return false
        return (0 until users.length()).any { index ->
            users.optJSONObject(index)?.optString("id")?.toLongOrNull() == sessionId
        }
    }

    private fun handleUnauthorized() {
        if (!sessionRedirectStarted.compareAndSet(false, true)) return
        clearLocalAccountState()
        main.post {
            app.startActivity(Intent(app, LoginActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
            })
        }
    }

    class SessionExpiredException(message: String) : IllegalStateException(message)

    fun loadSnapshot(done: (Result<JSONObject>) -> Unit) = request(
        "GET", "bootstrap/", null, done = { result ->
            result.onSuccess { if (hasAuthenticatedSession(it)) markSessionAuthenticated() }
            done(result)
        }
    )

    /** Обновление с сервера: тот же снимок, что загружается при открытии приложения. */
    fun refreshSnapshot(userStore: UserStore, done: (Result<Unit>) -> Unit) {
        loadSnapshot { result ->
            result.onSuccess { applySnapshot(it, userStore) }
            done(result.map { Unit })
        }
    }
    fun assistantHistory(projectId: Long?, done: (Result<JSONObject>) -> Unit) = request(
        "GET", "assistant" + (projectId?.let { "?projectId=$it" } ?: ""), null, done
    )

    fun askAssistant(message: String, mode: String, projectId: Long?, requestId: String, done: (Result<JSONObject>) -> Unit) = request(
        "POST", "assistant", JSONObject().put("message", message).put("mode", mode)
            .put("projectId", projectId?.toString()).put("requestId", requestId), done, 300_000
    )

    fun assistantTurn(turnId: String, done: (Result<JSONObject>) -> Unit) = request(
        "GET", "assistant/turns/$turnId", null, done
    )

    fun clearAssistantHistory(projectId: Long?, done: (Result<JSONObject>) -> Unit) = request(
        "DELETE", "assistant" + (projectId?.let { "?projectId=$it" } ?: ""), null, done
    )

    fun confirmAssistantTasks(turnId: String, tasks: JSONArray, done: (Result<JSONObject>) -> Unit) = post(
        "assistant/turns/$turnId/confirm/", JSONObject().put("tasks", tasks), done
    ) { it }

    fun loadAssistantImage(turnId: String, done: (Result<Bitmap>) -> Unit) {
        io.execute {
            val result = runCatching {
                val apiRoot = BuildConfig.API_BASE_URL.trimEnd('/')
                val url = URL("$apiRoot/assistant/turns/$turnId/image")
                val connection = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 20000
                    readTimeout = 60000
                    setRequestProperty("Accept", "image/png")
                    app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("cookies", null)
                        ?.takeIf { it.isNotBlank() }?.let { setRequestProperty("Cookie", it) }
                }
                val code = connection.responseCode
                if (code == 401) handleUnauthorized()
                if (code !in 200..299) {
                    val error = connection.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                    val message = runCatching { JSONObject(error).optJSONObject("error")?.optString("message") }.getOrNull()
                    val description = message?.takeIf { it.isNotBlank() } ?: "Не удалось загрузить изображение"
                    if (code == 401) throw SessionExpiredException(description)
                    throw IllegalStateException(description)
                }
                connection.inputStream.use { BitmapFactory.decodeStream(it) }
                    ?: error("Сервер вернул пустое изображение")
            }
            main.post { done(result) }
        }
    }

    fun applyMutation(response: JSONObject, userStore: UserStore) {
        applySnapshot(response.optJSONObject("snapshot") ?: response, userStore)
    }

    fun moveTask(
        taskId: Long,
        status: String,
        done: (Result<JSONObject>) -> Unit,
        reason: String? = null,
        assigneeId: String? = null,
        resultUrl: String? = null,
    ) = post(
        "tasks/$taskId/move/", JSONObject().apply {
            put("status", status)
            put("reason", reason.orEmpty())
            assigneeId?.let { put("assigneeId", it) }
            resultUrl?.let { put("resultUrl", it) }
        }, done
    ) { it }

    /** Взять задачу на себя: назначить текущим пользователем */
    fun claimTask(taskId: Long, done: (Result<JSONObject>) -> Unit) = post(
        "tasks/$taskId/claim/", JSONObject(), done
    ) { it }

    fun createProject(
        name: String,
        description: String,
        profession: String = "developer",
        specialization: String = "android",
        customRole: String = "",
        done: (Result<JSONObject>) -> Unit,
    ) = post(
        "projects/", JSONObject().put("name", name).put("description", description)
            .put("role", JSONObject().put("profession", profession)
                .put("specialization", if (profession == "developer") specialization else "")
                .put("customRole", if (profession == "other") customRole else "")), done
    ) { it }

    fun updateProject(projectId: Long, name: String, description: String, done: (Result<JSONObject>) -> Unit) = post(
        "projects/$projectId/settings/", JSONObject().put("name", name).put("description", description), done, "PATCH"
    ) { it }

    fun deleteProject(projectId: Long, done: (Result<JSONObject>) -> Unit) = delete("projects/$projectId/", done)

    fun createTask(projectId: Long, title: String, description: String, assigneeId: Long?, deadlineMillis: Long?, tag: String, done: (Result<JSONObject>) -> Unit) = post(
        "tasks/", taskBody(projectId, title, description, assigneeId, deadlineMillis, tag), done
    ) { it }

    fun updateTask(taskId: Long, projectId: Long, title: String, description: String, assigneeId: Long?, deadlineMillis: Long?, tag: String, done: (Result<JSONObject>) -> Unit) = post(
        "tasks/$taskId/", taskBody(projectId, title, description, assigneeId, deadlineMillis, tag), done, "PATCH"
    ) { it }

    fun deleteTask(taskId: Long, done: (Result<JSONObject>) -> Unit) = delete("tasks/$taskId/", done)

    fun addComment(taskId: Long, text: String, done: (Result<JSONObject>) -> Unit) = post(
        "tasks/$taskId/comments/", JSONObject().put("text", text), done
    ) { it }

    fun invite(projectId: Long, email: String, done: (Result<JSONObject>) -> Unit) = post(
        "projects/$projectId/invitations/", JSONObject().put("email", email), done
    ) { it }

    fun removeMember(projectId: Long, userId: Long, done: (Result<JSONObject>) -> Unit) = delete(
        "projects/$projectId/members/$userId/", done
    )

    // ---- Коллеги ----
    fun colleagues(done: (Result<JSONObject>) -> Unit) = request("GET", "colleagues/", null, done)

    fun addColleague(username: String, done: (Result<JSONObject>) -> Unit) = post(
        "colleagues/", JSONObject().put("username", username), done
    ) { it }

    /** action: "accept" | "decline" (входящая), "cancel" (исходящая), "remove" (уже коллега) */
    fun respondColleague(connectionId: Long, action: String, done: (Result<JSONObject>) -> Unit) = post(
        "colleagues/$connectionId/respond/", JSONObject().put("action", action), done
    ) { it }

    fun inviteColleague(connectionId: Long, projectId: Long, done: (Result<JSONObject>) -> Unit) = post(
        "colleagues/$connectionId/invite/", JSONObject().put("projectId", projectId.toString()), done
    ) { it }

    // ---- Уведомления (входящие заявки и приглашения в проект) ----
    fun notifications(done: (Result<JSONObject>) -> Unit) = request("GET", "notifications/", null, done)

    fun respondNotification(kind: String, id: String, accept: Boolean, done: (Result<JSONObject>) -> Unit) = post(
        "notifications/$kind/$id/respond/",
        JSONObject().put("action", if (accept) "accept" else "decline"), done
    ) { it }

    fun leaveProject(projectId: Long, done: (Result<JSONObject>) -> Unit) = post(
        "projects/$projectId/leave/", JSONObject(), done
    ) { it }

    fun addMaterial(projectId: Long, title: String, url: String, done: (Result<JSONObject>) -> Unit) = post(
        "projects/$projectId/materials/", JSONObject().put("title", title).put("url", url), done
    ) { it }

    fun deleteMaterial(materialId: Long, done: (Result<JSONObject>) -> Unit) = delete("materials/$materialId/", done)

    private fun taskBody(projectId: Long, title: String, description: String, assigneeId: Long?, deadlineMillis: Long?, tag: String) =
        JSONObject().put("projectId", projectId.toString()).put("title", title).put("description", description)
            .put("assigneeId", assigneeId?.let(::serverUserId)?.toString().orEmpty())
            .put("deadlineAt", deadlineMillis?.let { Instant.ofEpochMilli(it).toString() }.orEmpty())
            .put("tag", tag)

    private fun serverUserId(id: Long): Long = if (id == Members.ME_ID) {
        app.getSharedPreferences("UserPrefs", Context.MODE_PRIVATE).getString("USER_SERVER_ID", null)?.toLongOrNull()
            ?: error("Войдите в аккаунт заново, чтобы назначать задачи")
    } else id

    // Расшифровка встреч: те же маршруты, что у веб-версии (projects/:id/recordings/...).
    fun recordings(projectId: Long, done: (Result<MeetingRecordings>) -> Unit) = request(
        "GET", "projects/$projectId/recordings/", null,
        done = { done(it.mapCatching { json -> json.toMeetingRecordings() }) },
    )

    fun recording(recordingId: String, done: (Result<MeetingRecording>) -> Unit) = request(
        "GET", "recordings/$recordingId/", null,
        done = { done(it.mapCatching { json -> json.getJSONObject("recording").toMeetingRecording() }) },
    )

    fun saveTranscript(
        recordingId: String,
        transcript: String,
        revision: Int,
        done: (Result<MeetingRecording>) -> Unit,
    ) = request(
        "PATCH", "recordings/$recordingId/",
        JSONObject().put("transcript", transcript).put("revision", revision),
        done = { done(it.mapCatching { json -> json.getJSONObject("recording").toMeetingRecording() }) },
    )

    fun retryRecording(recordingId: String, done: (Result<Unit>) -> Unit) = request(
        "POST", "recordings/$recordingId/retry/", JSONObject(),
        done = { done(it.map { Unit }) },
    )

    fun deleteRecording(recordingId: String, done: (Result<Unit>) -> Unit) = request(
        "DELETE", "recordings/$recordingId/", null,
        done = { done(it.map { Unit }) },
    )

    /**
     * Загрузка аудио multipart/form-data. Поля: requestId (UUID, повтор не создаёт дубликат),
     * title и file. onProgress вызывается в главном потоке, значения 0..100.
     */
    fun uploadRecording(
        projectId: Long,
        title: String,
        file: File,
        requestId: String,
        onProgress: (Int) -> Unit,
        done: (Result<MeetingRecording>) -> Unit,
    ) {
        val boundary = "SipiBoundary${UUID.randomUUID()}"
        val head = buildString {
            appendFormField(boundary, "requestId", requestId)
            appendFormField(boundary, "title", title)
            append("--$boundary\r\n")
            append("Content-Disposition: form-data; name=\"file\"; filename=\"${file.name}\"\r\n")
            append("Content-Type: application/octet-stream\r\n\r\n")
        }.toByteArray(Charsets.UTF_8)
        val tail = "\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8)
        val total = head.size + file.length() + tail.size
        val body = RawBody("multipart/form-data; boundary=$boundary", total) { out ->
            out.write(head)
            val size = file.length().coerceAtLeast(1L)
            var sent = 0L
            var lastPercent = -1
            file.inputStream().use { input ->
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    out.write(buffer, 0, read)
                    sent += read
                    val percent = (sent * 100 / size).toInt().coerceAtMost(100)
                    if (percent != lastPercent) {
                        lastPercent = percent
                        main.post { onProgress(percent) }
                    }
                }
            }
            out.write(tail)
        }
        request(
            "POST", "projects/$projectId/recordings/upload/", null,
            done = { done(it.mapCatching { json -> json.getJSONObject("recording").toMeetingRecording() }) },
            readTimeoutMillis = 120_000,
            rawBody = body,
        )
    }

    private fun StringBuilder.appendFormField(boundary: String, name: String, value: String) {
        append("--$boundary\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n$value\r\n")
    }

    /** Файл к задаче: multipart с requestId (повтор не создаёт дубликат), taskId, title и file. */
    fun uploadTaskFile(
        projectId: Long,
        taskId: Long,
        title: String,
        file: File,
        requestId: String,
        onProgress: (Int) -> Unit,
        done: (Result<JSONObject>) -> Unit,
    ) {
        val boundary = "SipiBoundary${UUID.randomUUID()}"
        val head = buildString {
            appendFormField(boundary, "requestId", requestId)
            appendFormField(boundary, "taskId", taskId.toString())
            appendFormField(boundary, "title", title)
            append("--$boundary\r\n")
            append("Content-Disposition: form-data; name=\"file\"; filename=\"${file.name}\"\r\n")
            append("Content-Type: application/octet-stream\r\n\r\n")
        }.toByteArray(Charsets.UTF_8)
        val tail = "\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8)
        val total = head.size + file.length() + tail.size
        val body = RawBody("multipart/form-data; boundary=$boundary", total) { out ->
            out.write(head)
            val size = file.length().coerceAtLeast(1L)
            var sent = 0L
            var lastPercent = -1
            file.inputStream().use { input ->
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    out.write(buffer, 0, read)
                    sent += read
                    val percent = (sent * 100 / size).toInt().coerceAtMost(100)
                    if (percent != lastPercent) {
                        lastPercent = percent
                        main.post { onProgress(percent) }
                    }
                }
            }
            out.write(tail)
        }
        request(
            "POST", "projects/$projectId/materials/files/", null,
            done = done, readTimeoutMillis = 120_000, rawBody = body,
        )
    }
    private fun delete(path: String, done: (Result<JSONObject>) -> Unit) = request("DELETE", path, null, done)

    private fun <T> post(path: String, body: JSONObject, done: (Result<T>) -> Unit, method: String = "POST", map: (JSONObject) -> T) =
        request(method, path, body, done = { done(it.mapCatching(map)) })

    private fun request(
        method: String,
        path: String,
        body: JSONObject?,
        done: (Result<JSONObject>) -> Unit,
        readTimeoutMillis: Int = 25000,
        rawBody: RawBody? = null,
    ) {
        io.execute {
            val result = runCatching {
                // The web host canonicalizes URLs without a trailing slash (308).
                // Its /api catch-all adds Django's required slash before proxying.
                val apiRoot = BuildConfig.API_BASE_URL.trimEnd('/')
                val endpoint = path.trim('/')
                val url = URL("$apiRoot/$endpoint")
                val connection = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 20000
                    readTimeout = readTimeoutMillis
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Origin", "${url.protocol}://${url.host}")
                    app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("cookies", null)
                        ?.takeIf { it.isNotBlank() }?.let { setRequestProperty("Cookie", it) }
                    csrf?.let { setRequestProperty("X-CSRFToken", it) }
                    if (rawBody != null) {
                        doOutput = true
                        setRequestProperty("Content-Type", rawBody.contentType)
                        setFixedLengthStreamingMode(rawBody.length)
                        outputStream.use { rawBody.write(it) }
                    } else if (body != null) {
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                    }
                }
                val setCookies = connection.headerFields.entries.firstOrNull {
                    it.key.equals("Set-Cookie", ignoreCase = true)
                }?.value.orEmpty()
                if (setCookies.isNotEmpty()) {
                    val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    val cookies = prefs.getString("cookies", "").orEmpty().split("; ")
                        .filter { it.contains('=') }.associate { it.substringBefore('=') to it.substringAfter('=') }.toMutableMap()
                    setCookies.forEach { raw ->
                        val pair = raw.substringBefore(';').trim()
                        val key = pair.substringBefore('=')
                        val value = pair.substringAfter('=', "")
                        if (key == "csrftoken") {
                            csrf = value
                            prefs.edit().putString("csrf", value).apply()
                            cookies[key] = value
                        } else if (key == "sessionid") cookies[key] = value
                    }
                    prefs.edit().putString("cookies", cookies.entries.joinToString("; ") { "${it.key}=${it.value}" }).apply()
                }
                val code = connection.responseCode
                val stream = if (code in 200..299) connection.inputStream else connection.errorStream
                val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                val json = if (text.isBlank()) JSONObject() else JSONObject(text)
                if (code == 401) {
                    handleUnauthorized()
                    throw SessionExpiredException(
                        json.optJSONObject("error")?.optString("message")?.takeIf { it.isNotBlank() }
                            ?: "Войдите в аккаунт."
                    )
                }
                if (code !in 200..299) throw IllegalStateException(
                    json.optJSONObject("error")?.optString("message")?.takeIf { it.isNotBlank() } ?: "Ошибка сервера ($code)"
                )
                json
            }
            main.post { done(result) }
        }
    }

    fun applySnapshot(json: JSONObject, userStore: UserStore) {
        val users = json.optJSONArray("users") ?: JSONArray()
        val currentId = json.optString("sessionId").toLongOrNull()
        val userNames = mutableMapOf<Long, String>()
        var currentName = ""
        var currentEmail = ""
        var currentBio = ""
        var currentKind = "student"
        val managedProjects = mutableSetOf<Long>()
        for (i in 0 until users.length()) {
            val u = users.optJSONObject(i) ?: continue
            val id = u.optString("id").toLongOrNull() ?: continue
            userNames[id] = u.optString("name").ifBlank { u.optString("username") }
            if (id == currentId) {
                currentName = userNames[id].orEmpty()
                currentEmail = u.optString("email")
                currentBio = u.optString("bio")
                currentKind = u.optString("kind", "student")
                val scopes = u.optJSONArray("scopeProjectIds")
                if (scopes != null) for (j in 0 until scopes.length()) scopes.optString(j).toLongOrNull()?.let { managedProjects.add(it) }
            }
        }
        if (currentId != null) userStore.saveIdentity(currentName, currentEmail, currentId.toString())
        if (currentId != null) userStore.saveProfile(currentName, currentBio)

        val memberships = json.optJSONArray("memberships") ?: JSONArray()
        val memberIdsByProject = mutableMapOf<Long, MutableList<Long>>()
        val ownerByProject = mutableMapOf<Long, Long>()
        val myRoles = mutableMapOf<Long, String>()
        for (i in 0 until memberships.length()) {
            val m = memberships.optJSONObject(i) ?: continue
            val pid = m.optString("projectId").toLongOrNull() ?: continue
            val uid = m.optString("userId").toLongOrNull() ?: continue
            memberIdsByProject.getOrPut(pid) { mutableListOf() }.add(if (uid == currentId) Members.ME_ID else uid)
            if (uid == currentId) myRoles[pid] = m.optString("role")
            if (m.optString("role") == "leader") ownerByProject[pid] = if (uid == currentId) Members.ME_ID else uid
        }

        val materials = json.optJSONArray("materials") ?: JSONArray()
        val materialNamesByProject = mutableMapOf<Long, MutableList<ProjectMaterial>>()
        val taskFilesByTask = mutableMapOf<Long, MutableList<TaskFile>>()
        for (i in 0 until materials.length()) {
            val item = materials.optJSONObject(i) ?: continue
            val pid = item.optString("projectId").toLongOrNull() ?: continue
            val materialId = item.optString("id").toLongOrNull() ?: continue
            materialNamesByProject.getOrPut(pid) { mutableListOf() }.add(
                ProjectMaterial(materialId, item.optString("title"),
                    item.optString("description"), item.optString("url"))
            )
            val taskId = item.optString("taskId").toLongOrNull()
            if (taskId != null && item.optString("kind") == "file") {
                taskFilesByTask.getOrPut(taskId) { mutableListOf() }.add(
                    TaskFile(materialId, item.optString("title"), item.optString("fileName"),
                        item.optLong("fileSize"))
                )
            }
        }

        val projects = json.optJSONArray("projects") ?: JSONArray()
        ProjectRepository.replaceFromServer((0 until projects.length()).mapNotNull { i ->
            val p = projects.optJSONObject(i) ?: return@mapNotNull null
            val id = p.optString("id").toLongOrNull() ?: return@mapNotNull null
            val created = parseMillis(p.optString("createdAt"))
            Project(
                id = id, key = projectKey(p.optString("name")), name = p.optString("name"),
                description = p.optString("description"), season = created?.let { season(it) } ?: "",
                colorIndex = (id % ProjectRepository.COLOR_COUNT).toInt(),
                memberIds = memberIdsByProject[id].orEmpty().distinct(),
                ownerId = ownerByProject[id] ?: -1L,
                currentRole = myRoles[id], currentAccountType = currentKind,
                canManageTasks = ownerByProject[id] == Members.ME_ID || id in managedProjects,
                materials = materialNamesByProject[id].orEmpty(),
            )
        }, userNames.map { (id, name) -> Member(if (id == currentId) Members.ME_ID else id, name) })

        val events = json.optJSONArray("events") ?: JSONArray()
        val eventsByTask = mutableMapOf<Long, MutableList<HistoryEntry>>()
        for (i in 0 until events.length()) {
            val e = events.optJSONObject(i) ?: continue
            val tid = e.optString("taskId").toLongOrNull() ?: continue
            eventsByTask.getOrPut(tid) { mutableListOf() }.add(HistoryEntry(e.optString("text"), parseMillis(e.optString("createdAt")) ?: 0L))
        }
        val comments = json.optJSONArray("comments") ?: JSONArray()
        val commentsByTask = mutableMapOf<Long, MutableList<Comment>>()
        for (i in 0 until comments.length()) {
            val c = comments.optJSONObject(i) ?: continue
            val tid = c.optString("taskId").toLongOrNull() ?: continue
            commentsByTask.getOrPut(tid) { mutableListOf() }.add(
                Comment(c.optString("userId").toLongOrNull()?.let { if (it == currentId) Members.ME_ID else it } ?: Members.ME_ID,
                    c.optString("text"), parseMillis(c.optString("createdAt")) ?: 0L)
            )
        }

            val tasks = json.optJSONArray("tasks") ?: JSONArray()
            TaskRepository.replaceFromServer((0 until tasks.length()).mapNotNull { i ->
                val t = tasks.optJSONObject(i) ?: return@mapNotNull null
                val id = t.optString("id").toLongOrNull() ?: return@mapNotNull null
                val pid = t.optString("projectId").toLongOrNull() ?: return@mapNotNull null
                val assignee = t.optString("assigneeId").toLongOrNull()?.let { if (it == currentId) Members.ME_ID else it }
                Task(
                    id = id, projectId = pid, number = (t.optInt("position", i) + 1),
                    title = t.optString("title"), description = t.optString("description"),
                    status = when (t.optString("status")) {
                        "in_progress" -> TaskStatus.IN_PROGRESS
                    "in_review" -> TaskStatus.REVIEW
                    "done" -> TaskStatus.DONE
                    else -> TaskStatus.TODO
                }, deadlineMillis = parseMillis(t.optString("deadlineAt")),
                direction = t.optString("tag").ifBlank { Directions.TEAM }, assigneeId = assignee,
                authorId = t.optString("createdBy").toLongOrNull()?.let { if (it == currentId) Members.ME_ID else it } ?: Members.ME_ID,
                createdMillis = parseMillis(t.optString("createdAt")) ?: 0L,
                comments = commentsByTask[id].orEmpty(), history = eventsByTask[id].orEmpty(),
                assigneeIds = t.optJSONArray("assigneeIds")?.let { values ->
                    (0 until values.length()).mapNotNull { index -> values.optString(index).toLongOrNull() }
                        .map { if (it == currentId) Members.ME_ID else it }.distinct()
                },
                wireStatus = t.optString("status"),
                    resultUrl = t.optString("resultUrl"),
                    submittedMillis = parseMillis(t.optString("submittedAt")),
                    files = taskFilesByTask[id].orEmpty(),
            )
        })
    }

    private fun parseMillis(value: String): Long? = value.takeIf { it.isNotBlank() }?.let {
        runCatching { Instant.parse(it).toEpochMilli() }.getOrNull()
    }

    private fun season(millis: Long): String {
        val date = java.time.Instant.ofEpochMilli(millis).atZone(java.time.ZoneId.systemDefault())
        val part = when (date.monthValue) { in 3..5 -> "Весна"; in 6..8 -> "Лето"; in 9..11 -> "Осень"; else -> "Зима" }
        return "$part ${date.year}"
    }
}
