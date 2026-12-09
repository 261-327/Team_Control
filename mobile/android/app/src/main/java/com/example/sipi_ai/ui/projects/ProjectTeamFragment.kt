package com.example.sipi_ai.ui.projects

import android.content.Intent
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.core.os.bundleOf
import androidx.core.widget.doAfterTextChanged
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.LinearLayoutManager
import com.example.sipi_ai.R
import com.example.sipi_ai.data.ApiClient
import com.example.sipi_ai.data.Colleague
import com.example.sipi_ai.data.Members
import com.example.sipi_ai.data.ProjectRepository
import com.example.sipi_ai.data.UserStore
import com.example.sipi_ai.data.toColleagueList
import com.example.sipi_ai.databinding.FragmentProjectTeamBinding
import com.example.sipi_ai.ui.common.MemberNames
import com.example.sipi_ai.util.initials
import com.google.android.material.dialog.MaterialAlertDialogBuilder

/** Вкладка «Команда»: список участников, приглашение (коллега или почта) и удаление. */
class ProjectTeamFragment : Fragment(R.layout.fragment_project_team) {

    private var binding: FragmentProjectTeamBinding? = null
    private val projectId by lazy { requireArguments().getLong(ARG_PROJECT_ID) }
    private val adapter = RowAdapter(onClick = { row -> row.payload?.let { confirmRemove(it, row.title) } })

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        val b = FragmentProjectTeamBinding.bind(view)
        binding = b
        ApiClient.initialize(requireContext())
        b.rvMembers.layoutManager = LinearLayoutManager(requireContext())
        b.rvMembers.adapter = adapter
        b.btnInvite.setOnClickListener { openInviteDialog() }
        render()
    }

    override fun onResume() {
        super.onResume()
        render()
    }

    override fun onDestroyView() {
        binding?.rvMembers?.adapter = null
        binding = null
        super.onDestroyView()
    }

    private fun openInviteDialog() {
        ApiClient.colleagues { result ->
            if (result.isFailure) {
                toast(result.exceptionOrNull()?.message ?: "Не удалось загрузить коллег")
            }
            val all = result.getOrNull()?.toColleagueList()?.colleagues ?: emptyList()
            val friends = all.filter {
                it.state == "accepted" && projectId !in it.projectIds && projectId !in it.pendingProjectIds
            }
            showInviteDialog(friends)
        }
    }

    private fun showInviteDialog(friends: List<Colleague>) {
        val ctx = requireContext()
        var shown: List<Colleague> = emptyList()
        var dialog: AlertDialog? = null

        fun label(text: String) = TextView(ctx).apply {
            this.text = text
            setPadding(0, dp(12), 0, dp(4))
        }

        val search = EditText(ctx).apply { hint = "Имя или никнейм" }
        val spinnerAdapter = ArrayAdapter<String>(ctx, android.R.layout.simple_spinner_item).apply {
            setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        }
        val spinner = Spinner(ctx).apply { adapter = spinnerAdapter }

        fun refresh(query: String) {
            val q = query.trim().removePrefix("@")
            shown = friends.filter {
                q.isEmpty() || it.name.contains(q, ignoreCase = true) || it.username.contains(q, ignoreCase = true)
            }
            spinnerAdapter.clear()
            spinnerAdapter.add("Выбери коллегу")
            spinnerAdapter.addAll(shown.map { "${it.name.ifBlank { it.username }}  @${it.username}" })
            spinner.setSelection(0)
        }
        refresh("")
        search.doAfterTextChanged { refresh(it?.toString().orEmpty()) }

        val inviteColleagueButton = Button(ctx).apply {
            text = "Пригласить коллегу"
            setOnClickListener {
                val colleague = shown.getOrNull(spinner.selectedItemPosition - 1)
                if (colleague == null) {
                    toast("Выберите коллегу")
                    return@setOnClickListener
                }
                inviteColleague(colleague) { dialog?.dismiss() }
            }
        }

        val emailInput = EditText(ctx).apply {
            hint = "Почта участника"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
        }
        val emailButton = Button(ctx).apply {
            text = "Создать приглашение"
            setOnClickListener {
                val email = emailInput.text.toString().trim()
                if (email.isEmpty()) {
                    emailInput.error = "Введите почту"
                    return@setOnClickListener
                }
                inviteByEmail(email) { dialog?.dismiss() }
            }
        }

        val container = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), dp(8))
            addView(TextView(ctx).apply {
                text = "Создай ссылку для участника. Принять её можно с указанной почтой."
            })
            addView(label("Пригласить коллегу"))
            addView(label("Поиск коллеги"))
            addView(search)
            addView(label("Коллега"))
            addView(spinner)
            addView(inviteColleagueButton)
            addView(TextView(ctx).apply {
                text = "Или создай приглашение по почте"
                setPadding(0, dp(16), 0, dp(8))
            })
            addView(label("Почта участника"))
            addView(emailInput)
            addView(emailButton)
        }

        dialog = MaterialAlertDialogBuilder(ctx)
            .setTitle("Пригласить участника")
            .setView(container)
            .setNegativeButton(R.string.action_cancel, null)
            .show()
    }

    private fun inviteColleague(colleague: Colleague, onDone: () -> Unit) {
        ApiClient.inviteColleague(colleague.connectionId, projectId) { result ->
            result.onSuccess { response ->
                toast(response.optString("message"))
                onDone()
            }.onFailure { toast(it.message ?: "Не удалось пригласить") }
        }
    }

    private fun inviteByEmail(email: String, onDone: () -> Unit) {
        ApiClient.invite(projectId, email) { result ->
            result.onSuccess { response ->
                ApiClient.applyMutation(response, UserStore(requireContext()))
                render()
                onDone()
                val id = response.optJSONObject("invitation")?.optString("id")
                if (!id.isNullOrBlank()) {
                    val link = "${ApiClient.siteBaseUrl}invitations/$id"
                    startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, link)
                    }, getString(R.string.team_invite)))
                }
            }.onFailure { toast(it.message ?: "Не удалось создать приглашение") }
        }
    }

    private fun render() {
        if (binding == null) return
        val project = ProjectRepository.get(projectId) ?: return
        val names = MemberNames(requireContext())
        val rows = project.memberIds.map { id ->
            val isOwner = id == project.ownerId
            val name = names.of(id)
            Row(
                key = "member-$id",
                badge = initials(name),
                title = name,
                subtitle = getString(if (isOwner) R.string.team_leader else R.string.team_member),
                payload = id,
                clickable = !isOwner,
            )
        }
        adapter.submitList(rows)
        (activity as? ProjectActivity)?.refreshHeader()
    }

    private fun confirmRemove(memberId: Long, name: String) {
        MaterialAlertDialogBuilder(requireContext())
            .setTitle(if (memberId == Members.ME_ID) R.string.project_leave_title else R.string.team_remove_title)
            .setMessage(if (memberId == Members.ME_ID) getString(R.string.project_leave_message) else getString(R.string.team_remove_message, name))
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(if (memberId == Members.ME_ID) R.string.project_leave else R.string.team_remove) { _, _ ->
                val done: (Result<org.json.JSONObject>) -> Unit = { result ->
                    result.onSuccess {
                        ApiClient.applyMutation(it, UserStore(requireContext()))
                        if (memberId == Members.ME_ID) requireActivity().finish() else render()
                    }.onFailure {
                        toast(it.message ?: "Не удалось изменить участников")
                    }
                }
                if (memberId == Members.ME_ID) ApiClient.leaveProject(projectId, done)
                else ApiClient.removeMember(projectId, memberId, done)
            }
            .show()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun toast(message: String) {
        Toast.makeText(requireContext(), message, Toast.LENGTH_LONG).show()
    }

    companion object {
        private const val ARG_PROJECT_ID = "project_id"

        fun newInstance(projectId: Long) = ProjectTeamFragment().apply {
            arguments = bundleOf(ARG_PROJECT_ID to projectId)
        }
    }
}