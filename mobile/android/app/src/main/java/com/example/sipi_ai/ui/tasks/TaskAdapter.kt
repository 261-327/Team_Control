package com.example.sipi_ai.ui.tasks

import android.content.Context
import android.content.res.ColorStateList
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.core.view.isVisible
import androidx.core.widget.ImageViewCompat
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.example.sipi_ai.R
import com.example.sipi_ai.data.ProjectRepository
import com.example.sipi_ai.data.Task
import com.example.sipi_ai.data.TaskRepository
import com.example.sipi_ai.data.TaskStatus
import com.example.sipi_ai.databinding.ItemTaskBinding
import com.example.sipi_ai.util.daysUntil
import com.example.sipi_ai.util.formatDeadline
import com.example.sipi_ai.util.russianPlural

private const val COLLAPSED_DESCRIPTION_LINES = 3

class TaskAdapter(
    private val onSubmitForReview: ((Task) -> Unit)? = null,
    private val onClick: ((Task) -> Unit)? = null,
    private val onTakeTask: ((Task) -> Unit)? = null,
    private val calendarPresentation: Boolean = false,
    private val onStartTask: ((Task) -> Unit)? = null,
) : ListAdapter<Task, TaskAdapter.TaskViewHolder>(TaskDiff) {

    private val expandedTaskIds = mutableSetOf<Long>()

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): TaskViewHolder =
        TaskViewHolder(ItemTaskBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: TaskViewHolder, position: Int) {
        holder.bind(getItem(position))
    }

    inner class TaskViewHolder(
        private val binding: ItemTaskBinding,
    ) : RecyclerView.ViewHolder(binding.root) {

        private var boundTaskId: Long? = null

        fun bind(task: Task) {
            boundTaskId = task.id
            val context = binding.root.context

            val mutedPastWork = calendarPresentation &&
                (task.status == TaskStatus.REVIEW || task.status == TaskStatus.DONE)
            val style = if (mutedPastWork) {
                task.displayStyle.copy(
                    color = R.color.calendar_completed_text,
                    background = R.color.calendar_completed_chip_bg,
                )
            } else {
                task.displayStyle
            }
            val overdue = TaskRepository.isOverdue(task)
            val density = context.resources.displayMetrics.density
            binding.root.setCardBackgroundColor(
                context.getColor(if (mutedPastWork) R.color.calendar_completed_bg else R.color.surface_card),
            )
            binding.root.strokeColor = context.getColor(
                when {
                    overdue -> R.color.status_urgent
                    mutedPastWork -> R.color.calendar_completed_stroke
                    else -> R.color.field_stroke
                },
            )
            binding.root.strokeWidth = (density * if (overdue) 2 else 1).toInt()
            binding.tvStatus.setText(style.label)
            binding.tvStatus.setTextColor(context.getColor(style.color))
            binding.tvStatus.backgroundTintList = ColorStateList.valueOf(context.getColor(style.background))

            val project = ProjectRepository.get(task.projectId)
            val code = if (project != null) "${project.key}-${task.number}" else "#${task.number}"
            binding.tvTaskMeta.text = listOfNotNull(code, project?.name, task.direction).joinToString(" · ")
            binding.tvTaskMeta.setTextColor(
                context.getColor(if (mutedPastWork) R.color.calendar_completed_text else R.color.text_hint),
            )

            binding.tvTaskTitle.text = task.title
            binding.tvTaskTitle.setTextColor(
                context.getColor(if (mutedPastWork) R.color.calendar_completed_text else R.color.text_primary),
            )
            binding.tvTaskDescription.text = task.description
            binding.tvTaskDescription.setTextColor(
                context.getColor(if (mutedPastWork) R.color.calendar_completed_text else R.color.text_secondary),
            )
            binding.tvTaskDescription.isVisible = task.description.isNotEmpty()
            bindDeadline(task, context)

            val attachment = task.attachmentName.orEmpty()
            binding.tvFilesInfo.isVisible = attachment.isNotEmpty()
            binding.tvFilesInfo.text = attachment

            // Кнопка "Взять" для неназначенных TODO задач
            val canTake = onTakeTask != null &&
                TaskRepository.canTakeTask(task)
            binding.btnTakeTask.isVisible = canTake
            binding.btnTakeTask.setOnClickListener { onTakeTask?.invoke(task) }

            val canSubmit = onSubmitForReview != null && TaskRepository.canMove(task, TaskStatus.REVIEW)
            val canStart = onStartTask != null && TaskRepository.canMove(task, TaskStatus.IN_PROGRESS) && task.status == TaskStatus.TODO
            binding.btnSubmitReview.isVisible = canSubmit || canStart
            binding.btnSubmitReview.text = context.getString(if (canStart) R.string.task_start_work else R.string.task_submit_for_review)
            binding.btnSubmitReview.setOnClickListener {
                if (canStart) onStartTask?.invoke(task) else if (canSubmit) onSubmitForReview?.invoke(task)
            }
            binding.rowActions.isVisible = binding.tvFilesInfo.isVisible || binding.btnTakeTask.isVisible || binding.btnSubmitReview.isVisible

            binding.root.setOnClickListener { onClick?.invoke(task) }
            binding.root.isClickable = onClick != null

            binding.tvShowMore.setOnClickListener {
                if (task.id in expandedTaskIds) expandedTaskIds.remove(task.id) else expandedTaskIds.add(task.id)
                bindDescriptionState(task)
            }
            bindDescriptionState(task)
        }

        private fun bindDeadline(task: Task, context: Context) {
            if (calendarPresentation && (task.status == TaskStatus.DONE || task.status == TaskStatus.REVIEW)) {
                binding.dividerDeadline.isVisible = false
                binding.rowDeadline.isVisible = false
                return
            }
            binding.dividerDeadline.isVisible = true
            binding.rowDeadline.isVisible = true
            if (task.status == TaskStatus.DONE || task.status == TaskStatus.REVIEW) {
                val color = context.getColor(if (task.status == TaskStatus.DONE) R.color.status_done else R.color.status_review)
                binding.ivDeadlineIcon.setImageResource(R.drawable.ic_check_circle)
                ImageViewCompat.setImageTintList(binding.ivDeadlineIcon, ColorStateList.valueOf(color))
                binding.tvDeadlineDate.setText(
                    if (task.status == TaskStatus.DONE) R.string.task_done_label else R.string.task_sent_for_review,
                )
                binding.tvDeadlineDate.setTextColor(color)
                binding.tvTimeRemaining.isVisible = false
                return
            }

            val secondaryColor = context.getColor(R.color.text_secondary)
            binding.ivDeadlineIcon.setImageResource(R.drawable.ic_schedule)
            ImageViewCompat.setImageTintList(binding.ivDeadlineIcon, ColorStateList.valueOf(secondaryColor))
            binding.tvDeadlineDate.setTextColor(secondaryColor)

            val deadline = task.deadlineMillis
            if (deadline == null) {
                binding.tvDeadlineDate.setText(R.string.task_no_deadline)
                binding.tvTimeRemaining.isVisible = false
                return
            }

            binding.tvDeadlineDate.text = context.getString(R.string.task_deadline, formatDeadline(deadline))
            val now = System.currentTimeMillis()
            binding.tvTimeRemaining.text = context.remainingTimeText(deadline, now)
            binding.tvTimeRemaining.setTextColor(context.getColor(remainingTimeColorRes(deadline, now)))
            binding.tvTimeRemaining.isVisible = !TaskRepository.isOverdue(task, now)
        }

        private fun bindDescriptionState(task: Task) {
            val expanded = task.id in expandedTaskIds
            binding.tvTaskDescription.maxLines = if (expanded) Int.MAX_VALUE else COLLAPSED_DESCRIPTION_LINES
            binding.tvShowMore.setText(if (expanded) R.string.task_show_less else R.string.task_show_more)
            binding.tvShowMore.isVisible = expanded
            if (expanded) return

            // Обрезан ли текст, известно только после разметки, а карточку к этому моменту
            // могли переиспользовать под другую задачу
            binding.tvTaskDescription.post {
                if (boundTaskId != task.id || task.id in expandedTaskIds) return@post
                val layout = binding.tvTaskDescription.layout ?: return@post
                val lastLine = layout.lineCount - 1
                binding.tvShowMore.isVisible = lastLine >= 0 && layout.getEllipsisCount(lastLine) > 0
            }
        }
    }
}

private object TaskDiff : DiffUtil.ItemCallback<Task>() {
    override fun areItemsTheSame(oldItem: Task, newItem: Task): Boolean = oldItem.id == newItem.id

    override fun areContentsTheSame(oldItem: Task, newItem: Task): Boolean = oldItem == newItem
}

private fun Context.remainingTimeText(deadlineMillis: Long, nowMillis: Long): String {
    if (deadlineMillis < nowMillis) return getString(R.string.deadline_expired)

    val days = daysUntil(deadlineMillis, nowMillis)
    if (days == 0) return getString(R.string.deadline_last_day)

    val phrase = russianPlural(
        days,
        one = R.string.deadline_days_left_one,
        few = R.string.deadline_days_left_few,
        many = R.string.deadline_days_left_many,
    )
    return getString(phrase, days)
}

private fun remainingTimeColorRes(deadlineMillis: Long, nowMillis: Long): Int = when {
    deadlineMillis < nowMillis -> R.color.status_urgent
    deadlineMillis - nowMillis <= TaskRepository.URGENT_WINDOW_MILLIS -> R.color.mustard_dark
    else -> R.color.text_secondary
}
