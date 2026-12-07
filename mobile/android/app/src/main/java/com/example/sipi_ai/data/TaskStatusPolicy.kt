package com.example.sipi_ai.data

/** Mirrors Django move_task; urgency and development profession never grant status rights. */
object TaskStatusPolicy {
    fun assignees(task: Task): List<Long> = task.assigneeIds ?: listOfNotNull(task.assigneeId)
    fun isAssigned(task: Task): Boolean = Members.ME_ID in assignees(task)
    private fun wire(task: Task): String = task.wireStatus ?: when (task.status) {
        TaskStatus.TODO -> "todo"
        TaskStatus.IN_PROGRESS -> "in_progress"
        TaskStatus.REVIEW -> "in_review"
        TaskStatus.DONE -> "done"
    }
    fun allowed(task: Task, project: Project?): List<TaskStatus> {
        if (project == null || project.currentRole == null) return emptyList()
        if (project.canManageTasks) return TaskStatus.entries.filter { status ->
            when (status) {
                TaskStatus.TODO -> "todo"
                TaskStatus.IN_PROGRESS -> "in_progress"
                TaskStatus.REVIEW -> "in_review"
                TaskStatus.DONE -> "done"
            } != wire(task)
        }
        if (!isAssigned(task) || project.currentRole != "member") return emptyList()
        return when (wire(task)) {
            "todo" -> listOf(TaskStatus.IN_PROGRESS)
            "in_progress" -> listOf(TaskStatus.REVIEW)
            else -> emptyList()
        }
    }
    fun canTake(task: Task, project: Project?): Boolean =
        project != null && project.currentRole in listOf("leader", "member") &&
            project.currentAccountType != "teacher" && assignees(task).isEmpty() && wire(task) == "todo"
}
