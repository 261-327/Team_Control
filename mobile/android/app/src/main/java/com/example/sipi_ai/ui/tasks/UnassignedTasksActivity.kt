package com.example.sipi_ai.ui.tasks

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import com.example.sipi_ai.R
import com.example.sipi_ai.data.TaskTab
import com.example.sipi_ai.databinding.ActivityUnassignedTasksBinding

class UnassignedTasksActivity : AppCompatActivity() {

    private lateinit var binding: ActivityUnassignedTasksBinding

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityUnassignedTasksBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setSupportActionBar(binding.toolbar)

        supportActionBar?.setDisplayHomeAsUpEnabled(true)

        if (savedInstanceState == null) {
            supportFragmentManager.beginTransaction()
                .replace(R.id.fragmentContainer, TaskFragment.newInstance(TaskTab.UNASSIGNED))
                .commit()
        }
    }

    // Нажатие на стрелку закрывает экран
    override fun onSupportNavigateUp(): Boolean {
        finish()
        return true
    }
}