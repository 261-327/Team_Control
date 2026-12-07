package com.example.sipi_ai.ui.common

import android.content.Context
import android.util.TypedValue
import android.widget.LinearLayout
import android.widget.TextView
import com.example.sipi_ai.R
import com.example.sipi_ai.data.Task
import com.example.sipi_ai.data.TaskStatus
import com.example.sipi_ai.data.TaskRepository
import com.example.sipi_ai.ui.tasks.style
import com.google.android.material.bottomsheet.BottomSheetDialog

/** Нижняя панель показывает только разрешённые переходы статуса. */
fun Context.showStatusSheet(task: Task, onPick: (TaskStatus) -> Unit) {
    val sheet = BottomSheetDialog(this)
    val density = resources.displayMetrics.density
    val padH = (20 * density).toInt()
    val padV = (14 * density).toInt()

    val rippleRes = TypedValue().also {
        theme.resolveAttribute(android.R.attr.selectableItemBackground, it, true)
    }.resourceId

    val container = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(0, (8 * density).toInt(), 0, (24 * density).toInt())
    }

    container.addView(TextView(this).apply {
        text = task.title
        textSize = 13f
        setTextColor(getColor(R.color.text_hint))
        setPadding(padH, padV, padH, padV)
        maxLines = 2
    })

    for (status in TaskRepository.allowedStatuses(task)) {
        val label = getString(status.style.label)
        container.addView(TextView(this).apply {
            text = label
            textSize = 16f
            setTextColor(getColor(R.color.text_primary))
            setPadding(padH, padV, padH, padV)
            setBackgroundResource(rippleRes)
            setOnClickListener {
                sheet.dismiss()
                onPick(status)
            }
        })
    }

    sheet.setContentView(container)
    sheet.show()
}