package com.example.sipi_ai.ui.profile

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.isVisible
import androidx.core.widget.doAfterTextChanged
import com.example.sipi_ai.R
import com.example.sipi_ai.data.ApiClient
import com.example.sipi_ai.data.Colleague
import com.example.sipi_ai.data.ColleagueList
import com.example.sipi_ai.data.ColleagueProject
import com.example.sipi_ai.data.ProjectRepository
import com.example.sipi_ai.data.TaskRepository
import com.example.sipi_ai.data.UserStore
import com.example.sipi_ai.data.toColleagueList
import com.example.sipi_ai.databinding.ActivityProfileBinding
import com.example.sipi_ai.databinding.ItemMemberBinding
import com.example.sipi_ai.ui.register.LoginActivity
import com.example.sipi_ai.util.ThemeChoice
import com.example.sipi_ai.util.ThemeSettings
import com.example.sipi_ai.util.initials
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONObject

class ProfileActivity : AppCompatActivity() {

    private lateinit var binding: ActivityProfileBinding
    private var colleagues: ColleagueList? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityProfileBinding.inflate(layoutInflater)
        setContentView(binding.root)
        ApiClient.initialize(this)

        setSupportActionBar(binding.toolbarProfile)
        supportActionBar?.setDisplayHomeAsUpEnabled(true)

        val user = UserStore(this)
        binding.etProfileName.setText(user.fullName.orEmpty())
        binding.etProfileEmail.setText(user.email ?: getString(R.string.profile_email_missing))
        binding.etProfileAbout.setText(user.about)
        binding.etProfileAbout.doAfterTextChanged { updateAboutCounter() }
        updateAboutCounter()

        binding.btnSaveProfile.setOnClickListener { save() }
        binding.btnLogout.setOnClickListener { confirmLogout() }
        binding.btnSendColleagueRequest.setOnClickListener { sendColleagueRequest() }

        binding.radioTheme.check(when (ThemeSettings.choice(this)) {
            ThemeChoice.SYSTEM -> R.id.radioThemeSystem
            ThemeChoice.LIGHT -> R.id.radioThemeLight
            ThemeChoice.DARK -> R.id.radioThemeDark
        })
        binding.radioTheme.setOnCheckedChangeListener { _, checkedId ->
            when (checkedId) {
                R.id.radioThemeSystem -> ThemeSettings.select(this, ThemeChoice.SYSTEM)
                R.id.radioThemeLight -> ThemeSettings.select(this, ThemeChoice.LIGHT)
                R.id.radioThemeDark -> ThemeSettings.select(this, ThemeChoice.DARK)
            }
        }

        renderHeader()
    }

    override fun onResume() {
        super.onResume()
        loadColleagues()
    }

    override fun onSupportNavigateUp(): Boolean {
        finish()
        return true
    }

    private fun renderHeader() {
        val user = UserStore(this)
        val name = user.fullName
        binding.tvProfileName.text = name ?: getString(R.string.profile_name_missing)
        binding.tvProfileEmail.text = user.email ?: getString(R.string.profile_email_missing)
        binding.tvProfileAvatar.text = if (name.isNullOrBlank()) "?" else initials(name)
        binding.tvStatProjects.text = ProjectRepository.all().size.toString()
        binding.tvStatProjectsLabel.setText(R.string.profile_stat_projects)
        binding.tvStatTasks.text = TaskRepository.mine().size.toString()
        binding.tvStatTasksLabel.setText(R.string.profile_stat_tasks)
    }

    private fun loadColleagues() {
        ApiClient.colleagues { result ->
            result.onSuccess {
                colleagues = it.toColleagueList()
                renderColleagues()
            }.onFailure { showError(it) }
        }
    }

    private fun renderColleagues() {
        val list = colleagues ?: return
        binding.colleaguesList.removeAllViews()
        val inflater = LayoutInflater.from(this)
        for (c in list.colleagues) {
            val row = ItemMemberBinding.inflate(inflater, binding.colleaguesList, false)
            val title = c.name.ifBlank { c.username }
            row.tvMemberAvatar.text = initials(title)
            row.tvMemberName.text = title
            row.tvMemberRole.text = when (c.state) {
                "accepted" -> "@${c.username}"
                "incoming" -> "Входящая заявка"
                else -> "Заявка отправлена"
            }
            row.root.isClickable = true
            row.root.setOnClickListener { onColleagueClick(c) }
            binding.colleaguesList.addView(row.root)
        }
        binding.tvNoColleagues.isVisible = list.colleagues.isEmpty()
    }

    private fun onColleagueClick(c: Colleague) {
        val list = colleagues ?: return
        val options = mutableListOf<Pair<String, () -> Unit>>()
        when (c.state) {
            "incoming" -> {
                options += "Принять заявку" to { respondColleague(c, "accept") }
                options += "Отклонить" to { respondColleague(c, "decline") }
            }
            "outgoing" -> options += "Отменить заявку" to { respondColleague(c, "cancel") }
            "accepted" -> {
                list.projects
                    .filter { it.id !in c.projectIds && it.id !in c.pendingProjectIds }
                    .forEach { p -> options += "Пригласить в «${p.name}»" to { inviteColleague(c, p) } }
                options += "Удалить из коллег" to { respondColleague(c, "remove") }
            }
        }
        if (options.isEmpty()) return
        MaterialAlertDialogBuilder(this)
            .setTitle(c.name.ifBlank { c.username })
            .setItems(options.map { it.first }.toTypedArray()) { _, which -> options[which].second() }
            .setNegativeButton("Закрыть", null)
            .show()
    }

    private fun respondColleague(c: Colleague, action: String) {
        ApiClient.respondColleague(c.connectionId, action) { result ->
            result.onSuccess { onColleaguesUpdated(it) }.onFailure { showError(it) }
        }
    }

    private fun inviteColleague(c: Colleague, project: ColleagueProject) {
        ApiClient.inviteColleague(c.connectionId, project.id) { result ->
            result.onSuccess { onColleaguesUpdated(it) }.onFailure { showError(it) }
        }
    }

    private fun onColleaguesUpdated(json: JSONObject) {
        colleagues = json.toColleagueList()
        json.optString("message").takeIf { it.isNotBlank() }?.let {
            Toast.makeText(this, it, Toast.LENGTH_SHORT).show()
        }
        renderColleagues()
    }

    private fun sendColleagueRequest() {
        val username = binding.etColleagueUsername.text.toString().trim()
        if (username.isEmpty()) {
            binding.etColleagueUsername.error = "Введите никнейм"
            return
        }
        ApiClient.addColleague(username) { result ->
            result.onSuccess {
                binding.etColleagueUsername.setText("")
                onColleaguesUpdated(it)
            }.onFailure { showError(it) }
        }
    }

    private fun showError(e: Throwable) {
        Toast.makeText(this, e.message ?: "Что-то пошло не так", Toast.LENGTH_LONG).show()
    }

    private fun updateAboutCounter() {
        binding.tvAboutCounter.text =
            getString(R.string.profile_about_counter, binding.etProfileAbout.text?.length ?: 0)
    }

    private fun save() {
        val name = binding.etProfileName.text.toString().trim()
        if (name.isEmpty()) {
            binding.etProfileName.error = getString(R.string.profile_name_error)
            return
        }
        binding.btnSaveProfile.isEnabled = false
        ApiClient.updateProfile(name, binding.etProfileAbout.text.toString().trim()) { result ->
            binding.btnSaveProfile.isEnabled = true
            result.onSuccess {
                ApiClient.applyMutation(it, UserStore(this))
                UserStore(this).saveProfile(name, binding.etProfileAbout.text.toString().trim())
                Toast.makeText(this, R.string.profile_saved, Toast.LENGTH_SHORT).show()
                renderHeader()
            }.onFailure { Toast.makeText(this, it.message ?: "Не удалось сохранить профиль", Toast.LENGTH_LONG).show() }
        }
    }

    private fun confirmLogout() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.profile_logout_title)
            .setMessage(R.string.profile_logout_message)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.profile_logout) { _, _ ->
                ApiClient.logout { result ->
                    result.onSuccess {
                        ApiClient.clearLocalAccountState()
                        startActivity(Intent(this, LoginActivity::class.java)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
                    }.onFailure { Toast.makeText(this, it.message ?: "Не удалось выйти", Toast.LENGTH_LONG).show() }
                }
            }
            .show()
    }
}