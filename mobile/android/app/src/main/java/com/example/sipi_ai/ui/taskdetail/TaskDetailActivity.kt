package com.example.sipi_ai.ui.taskdetail

import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Bundle
import android.view.Menu
import android.view.MenuItem
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.isVisible
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.LinearLayoutManager
import com.example.sipi_ai.R
import com.example.sipi_ai.data.Members
import com.example.sipi_ai.data.ApiClient
import com.example.sipi_ai.data.ProjectRepository
import com.example.sipi_ai.data.TaskRepository
import com.example.sipi_ai.data.TaskStatus
import com.example.sipi_ai.data.UserStore
import com.example.sipi_ai.databinding.ActivityTaskDetailBinding
import com.example.sipi_ai.ui.common.MemberNames
import com.example.sipi_ai.ui.common.confirmTaskSubmitForReview
import com.example.sipi_ai.ui.common.confirmTakeTask
import com.example.sipi_ai.ui.taskedit.TaskEditActivity
import com.example.sipi_ai.ui.tasks.style
import com.example.sipi_ai.util.formatDeadline
import com.example.sipi_ai.util.formatShortDate
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.tabs.TabLayout
import android.net.Uri
import android.provider.OpenableColumns
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import java.io.File
import java.util.UUID

class TaskDetailActivity : AppCompatActivity() {

    private lateinit var binding: ActivityTaskDetailBinding
    private var taskId = -1L
    private var showHistory = false

    private val commentAdapter = CommentAdapter()
    private val historyAdapter = HistoryAdapter()

    private val pickTaskFile = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri -> uri?.let { uploadTaskFile(it) } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityTaskDetailBinding.inflate(layoutInflater)
        setContentView(binding.root)
        ApiClient.initialize(this)
        taskId = intent.getLongExtra(EXTRA_TASK_ID, -1L)

        // Подписываемся на обновления задач в реальном времени
        TaskRepository.tasks.observe(this) { _ ->
            render()
        }

        setSupportActionBar(binding.toolbarTask)
        supportActionBar?.setDisplayHomeAsUpEnabled(true)

        binding.rvDiscussion.layoutManager = LinearLayoutManager(this)

        binding.tabDiscussion.addTab(binding.tabDiscussion.newTab())
        binding.tabDiscussion.addTab(binding.tabDiscussion.newTab())
        binding.tabDiscussion.addOnTabSelectedListener(object : TabLayout.OnTabSelectedListener {
            override fun onTabSelected(tab: TabLayout.Tab) {
                showHistory = tab.position == 1
                renderDiscussion()
            }

            override fun onTabUnselected(tab: TabLayout.Tab) = Unit
            override fun onTabReselected(tab: TabLayout.Tab) = Unit
        })

        binding.etComment.doAfterTextChanged {
            val length = it?.length ?: 0
            binding.tvCommentCounter.text = getString(R.string.task_comment_counter, length)
            binding.btnSendComment.isEnabled = it?.isNotBlank() == true
        }
        binding.tvCommentCounter.text = getString(R.string.task_comment_counter, 0)
        binding.btnSendComment.isEnabled = false
        binding.btnSendComment.setOnClickListener { sendComment() }

        binding.tvStatus.setOnClickListener { showStatusDialog() }
        binding.btnChangeStatus.setOnClickListener { showStatusDialog() }
        binding.btnTakeTask.setOnClickListener { takeTask() }
        binding.btnSubmitReview.setOnClickListener { submitForReview() }
        binding.btnAttachFile.setOnClickListener {
            pickTaskFile.launch(
                arrayOf(
                    "application/pdf",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "text/plain", "text/markdown", "text/csv", "image/png", "image/jpeg",
                )
            )
        }
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.menu_task_detail, menu)
        return true
    }

    override fun onPrepareOptionsMenu(menu: Menu): Boolean {
        // Редактирование и удаление — только для руководителя проекта
        val canManage = TaskRepository.get(taskId)?.let { TaskRepository.canManageTask(it) } == true
        menu.findItem(R.id.action_edit)?.isVisible = canManage
        menu.findItem(R.id.action_delete)?.isVisible = canManage

        return super.onPrepareOptionsMenu(menu)
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean = when (item.itemId) {
        R.id.action_edit -> if (!canManageCurrentTask()) true else {
            startActivity(TaskEditActivity.intent(this, taskId, null))
            true
        }
        R.id.action_delete -> if (!canManageCurrentTask()) true else {
            confirmDelete()
            true
        }
        else -> super.onOptionsItemSelected(item)
    }

    override fun onSupportNavigateUp(): Boolean {
        finish()
        return true
    }

    private fun canManageCurrentTask(): Boolean =
        TaskRepository.get(taskId)?.let { TaskRepository.canManageTask(it) } == true
    private fun render() {
        val task = TaskRepository.get(taskId)
        if (task == null) {
            Toast.makeText(this, R.string.task_not_found, Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        invalidateOptionsMenu()
        val project = ProjectRepository.get(task.projectId)
        val names = MemberNames(this)
        val code = if (project != null) "${project.key}-${task.number}" else "#${task.number}"

        binding.tvTaskCode.text = "${getString(R.string.task_screen_title)} · $code".uppercase()
        binding.tvTaskTitle.text = task.title

        val style = task.status.style
        binding.tvStatus.setText(style.label)
        binding.tvStatus.setTextColor(getColor(style.color))
        binding.tvStatus.backgroundTintList = ColorStateList.valueOf(getColor(style.background))
        binding.tvDirectionChip.text = task.direction
        binding.tvCreated.text = getString(R.string.task_created, formatShortDate(task.createdMillis))

        binding.tvDescription.text = task.description.ifEmpty { getString(R.string.task_no_description) }
        binding.tvAssignee.text = names.of(task.assigneeId)
        binding.tvDue.text = task.deadlineMillis?.let { formatDeadline(it) } ?: getString(R.string.task_no_deadline)
        binding.tvProject.text = project?.name ?: "—"
        binding.tvAuthor.text = names.of(task.authorId)
        binding.tvDirection.text = task.direction

        // Показываем кнопку "Взять" для неназначенных TODO задач
        val canTake = TaskRepository.canTakeTask(task)
        binding.btnTakeTask.isVisible = canTake
        val canSubmit = task.status == TaskStatus.IN_PROGRESS &&
                TaskRepository.allowedStatuses(task).contains(TaskStatus.REVIEW)
        binding.cardNextStep.isVisible = canSubmit
        binding.btnChangeStatus.isVisible = TaskRepository.canChangeStatus(task) && !canSubmit
        if (canSubmit && binding.etResultUrl.text.isNullOrEmpty()) {
            binding.etResultUrl.setText(task.resultUrl)
        }
        renderFiles(task)

        binding.tabDiscussion.getTabAt(0)?.text = "${getString(R.string.task_discussion)}  ${task.comments.size}"
        binding.tabDiscussion.getTabAt(1)?.text = "${getString(R.string.task_history)}  ${task.history.size}"
        renderDiscussion()
    }

    private fun renderDiscussion() {
        val task = TaskRepository.get(taskId) ?: return
        if (showHistory) {
            binding.rvDiscussion.adapter = historyAdapter
            historyAdapter.submitList(task.history.reversed())
            binding.tvEmptyDiscussion.isVisible = false
            binding.commentForm.isVisible = false
        } else {
            binding.rvDiscussion.adapter = commentAdapter
            commentAdapter.submitList(task.comments)
            binding.tvEmptyDiscussion.isVisible = task.comments.isEmpty()
            binding.commentForm.isVisible = true
        }
        binding.rvDiscussion.isVisible = showHistory || task.comments.isNotEmpty()
    }

    private fun sendComment() {
        val text = binding.etComment.text.toString()
        if (text.isBlank()) return
        binding.btnSendComment.isEnabled = false
        ApiClient.addComment(taskId, text) { result ->
            binding.btnSendComment.isEnabled = true
            result.onSuccess {
                ApiClient.applyMutation(it, UserStore(this))
                binding.etComment.text?.clear()
                render()
            }.onFailure { Toast.makeText(this, it.message ?: "Не удалось отправить комментарий", Toast.LENGTH_LONG).show() }
        }
    }

    private fun showStatusDialog() {
        val task = TaskRepository.get(taskId) ?: return
        val statuses = TaskRepository.allowedStatuses(task)
        if (statuses.isEmpty()) return
        val labels = statuses.map { getString(it.style.label) }.toTypedArray()
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.task_change_status)
            .setSingleChoiceItems(labels, -1) { dialog, which ->
                dialog.dismiss()
                val next = statuses[which]
                if (next == TaskStatus.REVIEW && task.status != TaskStatus.REVIEW) {
                    confirmTaskSubmitForReview(task) { changeTaskStatus(task, next) }
                    return@setSingleChoiceItems
                }
                changeTaskStatus(task, next)
            }
            .setNegativeButton(R.string.action_cancel, null)
            .show()
    }

    private fun changeTaskStatus(task: com.example.sipi_ai.data.Task, next: TaskStatus) {
        if (!TaskRepository.canMove(task, next)) return
        val wireStatus = when (next) {
            TaskStatus.TODO -> "todo"
            TaskStatus.IN_PROGRESS -> "in_progress"
            TaskStatus.REVIEW -> "in_review"
            TaskStatus.DONE -> "done"
        }
        val reason = if (task.status == TaskStatus.REVIEW && next == TaskStatus.IN_PROGRESS)
            "Исправления отмечены в приложении" else null
        ApiClient.moveTask(taskId, wireStatus, { result ->
            result.onSuccess {
                ApiClient.applyMutation(it, UserStore(this))
                render()
            }.onFailure { Toast.makeText(this, it.message ?: "Не удалось изменить статус", Toast.LENGTH_LONG).show() }
        }, reason)
    }

    private fun takeTask() {
        val task = TaskRepository.get(taskId) ?: return
        confirmTakeTask(task) {
            ApiClient.claimTask(taskId) { result ->
                result.onSuccess {
                    ApiClient.applySnapshot(it.optJSONObject("snapshot") ?: it, UserStore(this))
                    render()
                    Toast.makeText(this, R.string.task_taken, Toast.LENGTH_SHORT).show()
                }.onFailure { Toast.makeText(this, it.message ?: "Не удалось взять задачу", Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun confirmDelete() {
        val task = TaskRepository.get(taskId) ?: return
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.task_delete_title)
            .setMessage(getString(R.string.task_delete_message, task.title))
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_delete) { _, _ ->
                ApiClient.deleteTask(taskId) { result ->
                    result.onSuccess {
                        ApiClient.applyMutation(it, UserStore(this))
                        Toast.makeText(this, R.string.task_deleted, Toast.LENGTH_SHORT).show()
                        finish()
                    }.onFailure { Toast.makeText(this, it.message ?: "Не удалось удалить задачу", Toast.LENGTH_LONG).show() }
                }
            }
            .show()
    }

    private fun renderFiles(task: com.example.sipi_ai.data.Task) {
        binding.tvFilesCount.text = task.files.size.toString()
        binding.tvFilesEmpty.isVisible = task.files.isEmpty()
        binding.filesList.removeAllViews()
        val gap = (8 * resources.displayMetrics.density).toInt()
        task.files.forEach { file ->
            binding.filesList.addView(TextView(this).apply {
                text = "${file.title} · ${formatSize(file.fileSize)}"
                textSize = 15f
                setTextColor(getColor(R.color.text_primary))
                setPadding(0, gap, 0, 0)
            })
        }
    }

    private fun submitForReview() {
        val task = TaskRepository.get(taskId) ?: return
        val url = binding.etResultUrl.text?.toString()?.trim().orEmpty()
        if (url.isNotEmpty() && !url.startsWith("https://") && !url.startsWith("http://")) {
            binding.etResultUrl.error = getString(R.string.task_result_link_invalid)
            return
        }
        confirmTaskSubmitForReview(task) {
            binding.btnSubmitReview.isEnabled = false
            ApiClient.moveTask(taskId, "in_review", { result ->
                binding.btnSubmitReview.isEnabled = true
                result.onSuccess {
                    ApiClient.applyMutation(it, UserStore(this))
                    binding.etResultUrl.text?.clear()
                    Toast.makeText(this, R.string.task_submitted, Toast.LENGTH_SHORT).show()
                    render()
                }.onFailure {
                    Toast.makeText(this, it.message ?: "Не удалось отправить на проверку", Toast.LENGTH_LONG).show()
                }
            }, resultUrl = url)
        }
    }

    private fun uploadTaskFile(uri: Uri) {
        val task = TaskRepository.get(taskId) ?: return
        val name = displayName(uri)
        val extension = name.substringAfterLast('.', "").lowercase()
        if (extension !in ALLOWED_EXTENSIONS) {
            Toast.makeText(this, R.string.task_file_unsupported, Toast.LENGTH_LONG).show()
            return
        }
        // Копируем файл в кеш с его исходным именем: сервер сохранит имя для скачивания
        val dir = File(cacheDir, "task-upload-${UUID.randomUUID()}").apply { mkdirs() }
        val copy = File(dir, name)
        val copied = runCatching {
            contentResolver.openInputStream(uri)?.use { input ->
                copy.outputStream().use { input.copyTo(it) }
            }
        }.isSuccess
        if (!copied || copy.length() == 0L) {
            cleanup(copy)
            Toast.makeText(this, "Не удалось прочитать файл", Toast.LENGTH_LONG).show()
            return
        }
        if (copy.length() > MAX_FILE_BYTES) {
            cleanup(copy)
            Toast.makeText(this, R.string.task_file_too_big, Toast.LENGTH_LONG).show()
            return
        }
        ApiClient.uploadTaskFile(
            projectId = task.projectId,
            taskId = taskId,
            title = name,
            file = copy,
            requestId = UUID.randomUUID().toString(),
            onProgress = {},
            done = { result ->
                cleanup(copy)
                result.onSuccess {
                    ApiClient.applyMutation(it, UserStore(this))
                    Toast.makeText(this, R.string.task_file_uploaded, Toast.LENGTH_SHORT).show()
                    render()
                }.onFailure {
                    Toast.makeText(this, it.message ?: "Не удалось загрузить файл", Toast.LENGTH_LONG).show()
                }
            },
        )
    }

    private fun displayName(uri: Uri): String =
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }
            ?: "file"

    private fun cleanup(file: File) {
        file.delete()
        file.parentFile?.delete()
    }
    companion object {
        private val ALLOWED_EXTENSIONS = setOf("pdf", "docx", "txt", "md", "csv", "png", "jpg", "jpeg")
        private const val MAX_FILE_BYTES = 3L * 1024 * 1024

        private fun formatSize(bytes: Long): String = when {
            bytes < 1024 -> "$bytes Б"
            bytes < 1024 * 1024 -> "${bytes / 1024} КБ"
            else -> String.format(java.util.Locale.US, "%.1f МБ", bytes / (1024.0 * 1024.0))
        }
        private const val EXTRA_TASK_ID = "task_id"

        fun intent(context: Context, taskId: Long): Intent =
            Intent(context, TaskDetailActivity::class.java).putExtra(EXTRA_TASK_ID, taskId)
    }
}
