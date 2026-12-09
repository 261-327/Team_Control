package com.example.sipi_ai.ui.notifications

import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.isVisible
import androidx.recyclerview.widget.LinearLayoutManager
import com.example.sipi_ai.R
import com.example.sipi_ai.data.ApiClient
import com.example.sipi_ai.data.ProjectRepository
import com.example.sipi_ai.data.Task
import com.example.sipi_ai.data.TaskRepository
import com.example.sipi_ai.data.TaskStatus
import com.example.sipi_ai.data.UserStore
import com.example.sipi_ai.databinding.ActivityNotificationsBinding
import com.example.sipi_ai.ui.common.openTask
import com.example.sipi_ai.ui.search.ResultAdapter
import com.example.sipi_ai.ui.search.ResultRow
import com.example.sipi_ai.util.daysUntil
import com.example.sipi_ai.util.formatDeadline
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONObject

/** Уведомления: состояние задач (просрочено, срок сегодня/завтра, ждёт проверки) и входящие приглашения. */
class NotificationsActivity : AppCompatActivity() {

    private lateinit var binding: ActivityNotificationsBinding
    private val adapter = ResultAdapter()
    private var invitationItems: List<JSONObject> = emptyList()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityNotificationsBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setSupportActionBar(binding.toolbarNotifications)
        supportActionBar?.setDisplayHomeAsUpEnabled(true)

        binding.rvNotifications.layoutManager = LinearLayoutManager(this)
        binding.rvNotifications.adapter = adapter
    }

    override fun onResume() {
        super.onResume()
        loadInvitations()
        renderRows()
    }

    override fun onSupportNavigateUp(): Boolean {
        finish()
        return true
    }

    private fun renderRows() {
        val taskRows = TaskRepository.mine().mapNotNull { toRow(it) }
        val invitationRows = invitationItems.map { toInvitationRow(it) }
        val rows = invitationRows + taskRows
        adapter.submitList(rows)
        binding.tvNotificationsEmpty.isVisible = rows.isEmpty()
    }

    private fun loadInvitations() {
        ApiClient.notifications { result ->
            result.onSuccess { json ->
                val rows = json.optJSONArray("notifications") ?: return@onSuccess
                invitationItems = (0 until rows.length())
                    .map { rows.getJSONObject(it) }
                    .filter { it.optString("kind") == "colleague" || it.optString("kind") == "project" }
                renderRows()
            }.onFailure {
                Toast.makeText(this, it.message ?: "Не удалось загрузить уведомления", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun toInvitationRow(item: JSONObject): ResultRow {
        val kind = item.optString("kind")
        val id = item.optString("id")
        return ResultRow(
            key = "invitation-$kind-$id",          // ПРОВЕРЬ: параметры ResultRow
            title = item.optString("title"),
            subtitle = item.optString("description"),
            iconRes = R.drawable.ic_notifications,
            onClick = { showInvitationDialog(kind, id, item) },
        )
    }

    private fun showInvitationDialog(kind: String, id: String, item: JSONObject) {
        MaterialAlertDialogBuilder(this)
            .setTitle(item.optString("title"))
            .setMessage(item.optString("description"))
            .setPositiveButton("Принять") { _, _ -> respondInvitation(kind, id, true) }
            .setNegativeButton("Отклонить") { _, _ -> respondInvitation(kind, id, false) }
            .show()
    }

    private fun respondInvitation(kind: String, id: String, accept: Boolean) {
        ApiClient.respondNotification(kind, id, accept) { result ->
            result.onSuccess { json ->
                ApiClient.applyMutation(json, UserStore(this))
                loadInvitations()
            }.onFailure {
                Toast.makeText(this, it.message ?: "Не удалось ответить", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun toRow(task: Task): ResultRow? {
        val deadline = task.deadlineMillis
        val textRes = when {
            task.status == TaskStatus.DONE -> return null
            task.status == TaskStatus.REVIEW -> R.string.notification_review
            TaskRepository.isOverdue(task) -> R.string.notification_overdue
            deadline != null && daysUntil(deadline) == 0 -> R.string.notification_today
            deadline != null && daysUntil(deadline) == 1 -> R.string.notification_tomorrow
            else -> return null
        }
        val project = ProjectRepository.get(task.projectId)
        val subtitle = listOfNotNull(
            project?.name,
            deadline?.let { formatDeadline(it) },
        ).joinToString(" · ")
        return ResultRow(
            key = "notification-${task.id}",
            title = getString(textRes, task.title),
            subtitle = subtitle,
            iconRes = R.drawable.ic_notifications,
            onClick = { openTask(task.id) },
        )
    }
}