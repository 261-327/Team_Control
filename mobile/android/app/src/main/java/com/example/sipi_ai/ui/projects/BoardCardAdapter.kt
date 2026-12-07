package com.example.sipi_ai.ui.projects

import android.content.res.ColorStateList
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.core.view.isVisible
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.example.sipi_ai.R
import com.example.sipi_ai.data.ProjectRepository
import com.example.sipi_ai.data.Task
import com.example.sipi_ai.data.TaskStatus
import com.example.sipi_ai.databinding.ItemBoardCardBinding
import com.example.sipi_ai.ui.common.MemberNames
import com.example.sipi_ai.ui.tasks.style
import com.example.sipi_ai.util.formatDeadline

/** Компактная карточка задачи для колонки доски. */
class BoardCardAdapter(
    private val onOpen: (Task) -> Unit,
    private val onChangeStatus: (Task) -> Unit,
    private val canChangeStatus: (Task) -> Boolean,
    private val onTakeTask: (Task) -> Unit = {},
    private val canTakeTask: (Task) -> Boolean = { false },
) : ListAdapter<Task, BoardCardAdapter.ViewHolder>(Diff) {

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder =
        ViewHolder(ItemBoardCardBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: ViewHolder, position: Int) = holder.bind(getItem(position))

    inner class ViewHolder(private val binding: ItemBoardCardBinding) : RecyclerView.ViewHolder(binding.root) {

        fun bind(task: Task) {
            val context = binding.root.context
            val project = ProjectRepository.get(task.projectId)

            binding.tvCardDirection.text = task.direction
            binding.tvCardTitle.text = task.title
            binding.tvCardDescription.text = task.description
            binding.tvCardDescription.isVisible = task.description.isNotEmpty()
            binding.tvCardCode.text = if (project != null) "${project.key}-${task.number}" else "#${task.number}"
            binding.tvCardDeadline.text =
                task.deadlineMillis?.let { formatDeadline(it) } ?: context.getString(R.string.task_no_deadline)

            val assignee = task.assigneeId
            binding.tvCardAssignee.text = if (assignee == null) "–" else MemberNames(context).initialsOf(assignee)

            // Бейдж статуса: показываем всегда, менять можно только если есть право
            val style = task.status.style
            binding.tvCardStatus.setText(style.label)
            binding.tvCardStatus.setTextColor(context.getColor(style.color))
            binding.tvCardStatus.backgroundTintList = ColorStateList.valueOf(context.getColor(style.background))

            val allowed = canChangeStatus(task)
            val canTake = canTakeTask(task) && task.status == TaskStatus.TODO && task.assigneeId == null
            binding.tvCardStatus.setOnClickListener {
                when {
                    canTake -> onTakeTask(task)
                    allowed -> onChangeStatus(task)
                }
            }
            binding.tvCardStatus.isClickable = allowed || canTake

            binding.root.setOnClickListener { onOpen(task) }
        }
    }

    private object Diff : DiffUtil.ItemCallback<Task>() {
        override fun areItemsTheSame(oldItem: Task, newItem: Task) = oldItem.id == newItem.id
        override fun areContentsTheSame(oldItem: Task, newItem: Task) = oldItem == newItem
    }
}