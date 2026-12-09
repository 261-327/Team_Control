package com.example.sipi_ai.data

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import com.example.sipi_ai.util.isSameDay
import com.example.sipi_ai.util.startOfDay

object TaskRepository {

    const val URGENT_WINDOW_MILLIS = 24L * 60 * 60 * 1000

    private val _tasks = MutableLiveData<List<Task>>()
    val tasks: LiveData<List<Task>> = _tasks
    private val mutableTasks = mutableListOf<Task>()
    private val counters = mutableMapOf<Long, Int>()
    private var nextId = 1L

    fun all(): List<Task> = mutableTasks.toList()

    @Synchronized
    fun replaceFromServer(serverTasks: List<Task>) {
        mutableTasks.clear()
        mutableTasks.addAll(serverTasks)
        counters.clear()
        serverTasks.groupBy { it.projectId }.forEach { (projectId, items) ->
            counters[projectId] = items.size
        }
        nextId = (serverTasks.maxOfOrNull { it.id } ?: 0L) + 1L
        _tasks.postValue(mutableTasks.toList())
    }

    fun get(id: Long): Task? = mutableTasks.firstOrNull { it.id == id }

    fun forProject(projectId: Long): List<Task> = mutableTasks.filter { it.projectId == projectId }

    /** «Мои задачи» — те, где исполнитель текущий пользователь. */
    fun mine(): List<Task> = mutableTasks.filter { TaskStatusPolicy.isAssigned(it) }
    fun unassigned(): List<Task> = mutableTasks.filter { TaskStatusPolicy.assignees(it).isEmpty() }

    fun allowedStatuses(task: Task): List<TaskStatus> = TaskStatusPolicy.allowed(task, ProjectRepository.get(task.projectId))
    fun canMove(task: Task, next: TaskStatus): Boolean = next in allowedStatuses(task)
    fun canChangeStatus(task: Task): Boolean = allowedStatuses(task).isNotEmpty()
    fun canTakeTask(task: Task): Boolean = TaskStatusPolicy.canTake(task, ProjectRepository.get(task.projectId))

    /** Редактировать и удалять задачу может только руководитель проекта. */
    fun canManageTask(task: Task): Boolean = ProjectRepository.get(task.projectId)?.canManageTasks == true

    /** Взять неназначенную задачу: назначить на текущего пользователя и сменить статус на IN_PROGRESS */
    fun takeTask(taskId: Long): Boolean {
        val index = mutableTasks.indexOfFirst { it.id == taskId }
        if (index == -1) return false
        val task = mutableTasks[index]
        if (task.assigneeId != null) return false
        if (task.status != TaskStatus.TODO) return false
        val now = System.currentTimeMillis()
        mutableTasks[index] = task.copy(
            assigneeId = Members.ME_ID,
            status = TaskStatus.IN_PROGRESS,
            history = task.history + HistoryEntry("Задача взята в работу", now)
        )
        _tasks.postValue(mutableTasks.toList())
        return true
    }

    fun isUrgent(task: Task): Boolean {
        val deadline = task.deadlineMillis ?: return false
        val activeWork = task.status == TaskStatus.TODO || task.status == TaskStatus.IN_PROGRESS
        return activeWork && deadline - System.currentTimeMillis() <= URGENT_WINDOW_MILLIS
    }

    fun isOverdue(task: Task, nowMillis: Long = System.currentTimeMillis()): Boolean {
        val deadline = task.deadlineMillis ?: return false
        val activeWork = task.status == TaskStatus.TODO || task.status == TaskStatus.IN_PROGRESS
        return activeWork && deadline < nowMillis
    }

    fun isDueToday(task: Task): Boolean {
        val deadline = task.deadlineMillis ?: return false
        return task.status != TaskStatus.DONE && startOfDay(deadline).isSameDay(startOfDay())
    }

    fun belongsTo(task: Task, tab: TaskTab): Boolean = when (tab) {
        TaskTab.ALL -> true
        TaskTab.UNASSIGNED -> TaskStatusPolicy.assignees(task).isEmpty()
        TaskTab.URGENT -> isUrgent(task)
        TaskTab.TODO -> task.status == TaskStatus.TODO && !isUrgent(task)
        TaskTab.IN_PROGRESS -> task.status == TaskStatus.IN_PROGRESS && !isUrgent(task)
        TaskTab.REVIEW -> task.status == TaskStatus.REVIEW
        TaskTab.DONE -> task.status == TaskStatus.DONE
    }

    fun mineIn(tab: TaskTab): List<Task> =
        mine().filter { belongsTo(it, tab) }.sortedBy { it.deadlineMillis ?: Long.MAX_VALUE }

    fun search(query: String): List<Task> {
        val q = query.trim()
        if (q.isEmpty()) return emptyList()
        return mutableTasks.filter {
            it.title.contains(q, ignoreCase = true) || it.description.contains(q, ignoreCase = true)
        }
    }

    fun create(
        projectId: Long,
        title: String,
        description: String,
        assigneeId: Long?,
        deadlineMillis: Long?,
        direction: String,
        status: TaskStatus = TaskStatus.TODO,
        attachmentName: String? = null,
        authorId: Long = Members.ME_ID,
    ): Task {
        val now = System.currentTimeMillis()
        val task = Task(
            id = nextId++,
            projectId = projectId,
            number = nextNumber(projectId),
            title = title.trim(),
            description = description.trim(),
            status = status,
            deadlineMillis = deadlineMillis,
            direction = direction,
            assigneeId = assigneeId,
            authorId = authorId,
            createdMillis = now,
            attachmentName = attachmentName,
            history = listOf(HistoryEntry("Задача создана", now)),
        )
        mutableTasks.add(task)
        _tasks.postValue(mutableTasks.toList())
        return task
    }

    fun update(
        taskId: Long,
        projectId: Long,
        title: String,
        description: String,
        assigneeId: Long?,
        deadlineMillis: Long?,
        direction: String,
    ) {
        val index = mutableTasks.indexOfFirst { it.id == taskId }
        if (index == -1) return
        val old = mutableTasks[index]
        val now = System.currentTimeMillis()
        val log = mutableListOf<HistoryEntry>()
        if (old.title != title.trim()) log += HistoryEntry("Изменено название", now)
        if (old.description != description.trim()) log += HistoryEntry("Изменено описание", now)
        if (old.assigneeId != assigneeId) log += HistoryEntry("Изменён исполнитель", now)
        if (old.deadlineMillis != deadlineMillis) log += HistoryEntry("Изменён срок выполнения", now)
        if (old.direction != direction) log += HistoryEntry("Изменено направление", now)

        var number = old.number
        if (old.projectId != projectId) {
            number = nextNumber(projectId)
            log += HistoryEntry("Задача перенесена в другой проект", now)
        }

        mutableTasks[index] = old.copy(
            projectId = projectId,
            number = number,
            title = title.trim(),
            description = description.trim(),
            assigneeId = assigneeId,
            deadlineMillis = deadlineMillis,
            direction = direction,
            history = old.history + log,
        )
        _tasks.postValue(mutableTasks.toList())
    }

    fun updateStatus(taskId: Long, status: TaskStatus) {
        val index = mutableTasks.indexOfFirst { it.id == taskId }
        if (index == -1) return
        val old = mutableTasks[index]
        if (old.status == status) return
        val entry = HistoryEntry(
            "Статус: ${old.status.historyName()} → ${status.historyName()}",
            System.currentTimeMillis(),
        )
        mutableTasks[index] = old.copy(status = status, history = old.history + entry)
        _tasks.postValue(mutableTasks.toList())
    }

    fun addComment(taskId: Long, authorId: Long, text: String) {
        val index = mutableTasks.indexOfFirst { it.id == taskId }
        if (index == -1 || text.isBlank()) return
        val old = mutableTasks[index]
        val comment = Comment(authorId, text.trim(), System.currentTimeMillis())
        mutableTasks[index] = old.copy(comments = old.comments + comment)
        _tasks.postValue(mutableTasks.toList())
    }

    fun delete(taskId: Long) {
        mutableTasks.removeAll { it.id == taskId }
        _tasks.postValue(mutableTasks.toList())
    }

    fun deleteByProject(projectId: Long) {
        mutableTasks.removeAll { it.projectId == projectId }
        counters.remove(projectId)
        _tasks.postValue(mutableTasks.toList())
    }

    private fun nextNumber(projectId: Long): Int {
        val number = (counters[projectId] ?: 0) + 1
        counters[projectId] = number
        return number
    }

}
