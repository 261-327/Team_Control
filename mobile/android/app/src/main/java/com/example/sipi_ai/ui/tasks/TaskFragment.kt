package com.example.sipi_ai.ui.tasks

import android.os.Bundle
import android.view.View
import androidx.core.os.bundleOf
import androidx.core.view.isVisible
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.example.sipi_ai.R
import com.example.sipi_ai.data.Task
import com.example.sipi_ai.data.TaskRepository
import com.example.sipi_ai.data.ApiClient
import com.example.sipi_ai.data.UserStore
import com.example.sipi_ai.data.TaskStatus
import com.example.sipi_ai.data.TaskTab
import com.example.sipi_ai.databinding.FragmentTaskBinding
import com.example.sipi_ai.ui.common.openTask
import com.example.sipi_ai.ui.common.confirmTaskSubmitForReview
import com.example.sipi_ai.ui.common.confirmTakeTask
import com.example.sipi_ai.util.russianPlural
import com.google.android.material.snackbar.Snackbar
import android.view.ViewGroup
import androidx.core.view.updateLayoutParams

/**
 * Порядок вкладки «Открыто»: сначала задачи с ближайшим сроком, без срока в конце.
 * Задачи «На проверке» всегда ниже остальных.
 */
private val OPEN_TASKS_ORDER = compareBy<Task>(
    { it.status == TaskStatus.REVIEW },
    { it.deadlineMillis ?: Long.MAX_VALUE },
    { it.createdMillis },
)
class TaskFragment : Fragment(R.layout.fragment_task) {

    enum class DashboardFilter { OPEN, URGENT, DONE }

    private val tab by lazy { TaskTab.entries[requireArguments().getInt(ARG_TAB)] }
    private val taskAdapter = TaskAdapter(
        onSubmitForReview = { task -> submitForReview(task) },
        onClick = { task -> requireContext().openTask(task.id) },
        onTakeTask = { task -> takeTask(task) },
        onStartTask = { task -> startTask(task) },
    )
    private var binding: FragmentTaskBinding? = null
    private var dashboardFilter: DashboardFilter? = null

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        // На главном экране при открытии сразу показываем открытые задачи
        if (tab == TaskTab.ALL) {
            dashboardFilter = DashboardFilter.OPEN
        }
        // Подписываемся на обновления задач
        TaskRepository.tasks.observe(viewLifecycleOwner) { _ ->
            showTasks()
        }
        binding = FragmentTaskBinding.bind(view).apply {
            tvTabTitle.setText(tab.tabTitleRes)
            tvTabTitle.isVisible = tab != TaskTab.UNASSIGNED

            // На «К работе» заголовка нет, поэтому опускаем только счётчик задач
            if (tab == TaskTab.UNASSIGNED) {
                tvTaskCount.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                    topMargin = (20 * resources.displayMetrics.density).toInt()
                }
            }

            recyclerViewTasks.layoutManager = LinearLayoutManager(requireContext())
            recyclerViewTasks.adapter = taskAdapter
            // Жест «потянуть вниз»: срабатывает только когда список находится в самом верху
            swipeRefresh.setColorSchemeResources(R.color.mustard)
            swipeRefresh.setProgressBackgroundColorSchemeResource(R.color.surface_card)
            swipeRefresh.setOnChildScrollUpCallback { _, _ -> recyclerViewTasks.canScrollVertically(-1) }
            swipeRefresh.setOnRefreshListener { refreshFromServer() }
        }
        showTasks()
    }
    override fun onResume() {
        super.onResume()
        showTasks()
    }

    override fun onDestroyView() {
        binding?.recyclerViewTasks?.adapter = null
        binding = null
        super.onDestroyView()
    }

    fun refreshTasks() = showTasks()
    private fun refreshFromServer() {
        val swipe = binding?.swipeRefresh ?: return
        ApiClient.refreshSnapshot(UserStore(requireContext())) {
            swipe.isRefreshing = false
        }
    }

    fun setDashboardFilter(filter: DashboardFilter?) {
        dashboardFilter = filter
        showTasks()
    }

    private fun showTasks() {
        val tasks = dashboardFilter?.let { filter ->
            val matching = TaskRepository.mine().filter { task ->
                when (filter) {
                    DashboardFilter.OPEN -> task.status != TaskStatus.DONE
                    DashboardFilter.URGENT -> TaskRepository.isUrgent(task)
                    DashboardFilter.DONE -> task.status == TaskStatus.DONE
                }
            }
            if (filter == DashboardFilter.OPEN) {
                matching.sortedWith(OPEN_TASKS_ORDER)
            } else {
                matching.sortedBy { it.deadlineMillis ?: Long.MAX_VALUE }
            }
        } ?: if (tab == TaskTab.UNASSIGNED) {
            TaskRepository.unassigned().filter { it.status == TaskStatus.TODO }.sortedBy { it.deadlineMillis ?: Long.MAX_VALUE }
        } else {
            TaskRepository.mineIn(tab)
        }
        updateTaskList(tasks)
    }

    private fun updateTaskList(tasks: List<Task>) {
        val binding = binding ?: return
        taskAdapter.submitList(tasks)

        binding.tvTabTitle.text = dashboardFilter?.let { filter ->
            getString(
                when (filter) {
                    DashboardFilter.OPEN -> R.string.stat_open
                    DashboardFilter.URGENT -> R.string.stat_today
                    DashboardFilter.DONE -> R.string.stat_done
                },
            )
        } ?: getString(tab.tabTitleRes)

        val countPhrase = russianPlural(
            tasks.size,
            one = R.string.tasks_count_one,
            few = R.string.tasks_count_few,
            many = R.string.tasks_count_many,
        )
        binding.tvTaskCount.text = getString(countPhrase, tasks.size)
        binding.tvTaskCount.isVisible = tasks.isNotEmpty()
        binding.emptyState.isVisible = tasks.isEmpty()
        binding.recyclerViewTasks.isVisible = tasks.isNotEmpty()
        (activity as? StatsHost)?.refreshStats()
    }

    private fun submitForReview(task: Task) {
        if (!TaskRepository.canMove(task, TaskStatus.REVIEW)) return
        requireContext().confirmTaskSubmitForReview(task) {
            ApiClient.moveTask(task.id, "in_review", { response ->
                response.onSuccess { snapshot ->
                    ApiClient.applySnapshot(snapshot.optJSONObject("snapshot") ?: snapshot, UserStore(requireContext()))
                    // showTasks() вызывается автоматически через LiveData
                    Snackbar.make(requireView(), R.string.task_submitted, Snackbar.LENGTH_LONG)
                        .setAnchorView(requireActivity().findViewById<View>(R.id.bottomNavigationView))
                        .show()
                }.onFailure {
                    Snackbar.make(requireView(), it.message ?: "Не удалось обновить задачу", Snackbar.LENGTH_LONG).show()
                }
            })
        }
    }

    private fun takeTask(task: Task) {
        requireContext().confirmTakeTask(task) {
            ApiClient.claimTask(task.id) { result ->
                result.onSuccess { response ->
                    ApiClient.applySnapshot(response.optJSONObject("snapshot") ?: response, UserStore(requireContext()))
                    // showTasks() вызывается автоматически через LiveData
                    Snackbar.make(requireView(), R.string.task_taken, Snackbar.LENGTH_LONG)
                        .setAnchorView(requireActivity().findViewById<View>(R.id.bottomNavigationView))
                        .show()
                }.onFailure {
                    Snackbar.make(requireView(), it.message ?: "Не удалось взять задачу", Snackbar.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun startTask(task: Task) {
        if (!TaskRepository.canMove(task, TaskStatus.IN_PROGRESS)) return
        ApiClient.moveTask(task.id, "in_progress", { result ->
            result.onSuccess { ApiClient.applyMutation(it, UserStore(requireContext())) }
                .onFailure { Snackbar.make(requireView(), it.message ?: "Не удалось начать работу", Snackbar.LENGTH_LONG).show() }
        })
    }

    /** Активити, которое показывает статистику над вкладками и должно обновляться после изменений. */
    interface StatsHost {
        fun refreshStats()
    }

    companion object {
        private const val ARG_TAB = "tab"

        fun newInstance(tab: TaskTab): TaskFragment = TaskFragment().apply {
            arguments = bundleOf(ARG_TAB to tab.ordinal)
        }
    }
}
