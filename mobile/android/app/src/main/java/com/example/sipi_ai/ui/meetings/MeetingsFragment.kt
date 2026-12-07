package com.example.sipi_ai.ui.meetings

import android.Manifest
import android.content.pm.PackageManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.text.InputType
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.os.bundleOf
import androidx.core.view.isVisible
import androidx.core.widget.doAfterTextChanged
import androidx.fragment.app.Fragment
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.example.sipi_ai.R
import com.example.sipi_ai.data.ApiClient
import com.example.sipi_ai.data.MeetingRecording
import com.example.sipi_ai.data.MeetingRecordings
import com.example.sipi_ai.data.dateLabel
import com.example.sipi_ai.databinding.DialogTranscriptBinding
import com.example.sipi_ai.databinding.FragmentMeetingsBinding
import com.example.sipi_ai.databinding.ItemMeetingBinding
import com.example.sipi_ai.ui.assistant.AssistantActivity
import com.example.sipi_ai.util.AudioRecorder
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.io.File
import java.util.Locale
import java.util.UUID

/**
 * Вкладка «Встречи» проекта: запись с микрофона или файл, список расшифровок, текст с правками.
 * Повторяет веб-версию (frontend/src/features/meetings/MeetingsView.tsx) и тот же API.
 */
class MeetingsFragment : Fragment(R.layout.fragment_meetings) {

    private var binding: FragmentMeetingsBinding? = null
    private val projectId by lazy { requireArguments().getLong(ARG_PROJECT_ID) }
    private val handler = Handler(Looper.getMainLooper())

    private val adapter = MeetingAdapter(
        onOpen = ::openTranscript,
        onRetry = ::retry,
        onDelete = ::confirmDelete,
    )

    private var ready = false
    private var uploading = false
    private var recorder: AudioRecorder? = null
    private var recordStartedAt = 0L
    private var pendingFile: File? = null
    private var pendingRequestId: String? = null
    private var player: MediaPlayer? = null
    private var exportText = ""

    private val micPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startRecording() else showError(getString(R.string.meetings_mic_denied))
    }

    private val pickAudio = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) attachFile(uri)
    }

    private val exportTxt = registerForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null) writeExport(uri)
    }

    private val pollRunnable = object : Runnable {
        override fun run() {
            loadRecordings()
            handler.postDelayed(this, POLL_MS)
        }
    }

    private val tickRunnable = object : Runnable {
        override fun run() {
            val elapsed = ((System.currentTimeMillis() - recordStartedAt) / 1000).toInt()
            if (elapsed >= MAX_SECONDS) {
                stopRecording()
                return
            }
            renderRecordButton(elapsed)
            handler.postDelayed(this, 1000)
        }
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        val b = FragmentMeetingsBinding.bind(view)
        binding = b
        ApiClient.initialize(requireContext())

        b.rvRecordings.layoutManager = LinearLayoutManager(requireContext())
        b.rvRecordings.adapter = adapter
        b.etTitle.doAfterTextChanged { updateEnabled() }
        b.btnRecord.setOnClickListener {
            if (recorder != null) stopRecording() else requestRecording()
        }
        b.btnAttach.setOnClickListener {
            pickAudio.launch(arrayOf("audio/*", "video/mp4", "video/webm"))
        }
        b.btnPreview.setOnClickListener { togglePreview() }
        b.btnSubmit.setOnClickListener { submit() }
        renderRecordButton(0)
        renderFile()
        updateEnabled()
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(pollRunnable)
        handler.post(pollRunnable)
    }

    override fun onPause() {
        handler.removeCallbacks(pollRunnable)
        handler.removeCallbacks(tickRunnable)
        // Как на сайте: уход со вкладки останавливает запись, готовый фрагмент остаётся для прослушивания.
        stopRecording()
        stopPreview()
        super.onPause()
    }

    override fun onDestroyView() {
        handler.removeCallbacks(pollRunnable)
        handler.removeCallbacks(tickRunnable)
        recorder?.stop()
        recorder = null
        stopPreview()
        binding?.rvRecordings?.adapter = null
        binding = null
        super.onDestroyView()
    }

    private fun loadRecordings() {
        ApiClient.recordings(projectId) { result ->
            val b = binding ?: return@recordings
            result.onSuccess { list -> applyList(b, list) }
                .onFailure { showError(it.message ?: getString(R.string.meetings_load_error)) }
        }
    }

    private fun applyList(b: FragmentMeetingsBinding, list: MeetingRecordings) {
        ready = list.ready
        b.tvLoading.isVisible = false
        b.tvDailyLimit.isVisible = list.dailyLimit != null
        list.dailyLimit?.let { b.tvDailyLimit.text = getString(R.string.meetings_daily_limit, it) }
        b.tvNotReady.isVisible = !list.ready
        adapter.ready = list.ready
        adapter.submitList(list.recordings)
        b.tvEmpty.isVisible = list.recordings.isEmpty()
        b.rvRecordings.isVisible = list.recordings.isNotEmpty()
        updateEnabled()
    }

    private fun requestRecording() {
        clearError()
        val granted = ContextCompat.checkSelfPermission(requireContext(), Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        if (granted) startRecording() else micPermission.launch(Manifest.permission.RECORD_AUDIO)
    }

    private fun startRecording() {
        stopPreview()
        setPendingFile(null)
        clearError()
        val rec = AudioRecorder(requireContext())
        try {
            rec.start()
        } catch (_: Exception) {
            showError(getString(R.string.meetings_record_error))
            return
        }
        recorder = rec
        recordStartedAt = System.currentTimeMillis()
        handler.removeCallbacks(tickRunnable)
        handler.post(tickRunnable)
        updateEnabled()
    }

    private fun stopRecording() {
        val rec = recorder ?: return
        recorder = null
        handler.removeCallbacks(tickRunnable)
        val file = rec.stop()
        if (file == null) {
            showError(getString(R.string.meetings_record_short))
        } else if (file.length() > MAX_BYTES) {
            file.delete()
            showError(getString(R.string.meetings_too_large))
        } else {
            setPendingFile(file)
        }
        renderRecordButton(0)
        updateEnabled()
    }

    private fun attachFile(uri: Uri) {
        clearError()
        val dir = File(requireContext().cacheDir, "meetings").apply { mkdirs() }
        val target = File(dir, "upload-${System.currentTimeMillis()}.${extensionOf(uri)}")
        val copied = try {
            copyLimited(uri, target)
        } catch (_: Exception) {
            false
        }
        if (!copied) {
            target.delete()
            showError(getString(R.string.meetings_file_invalid))
            return
        }
        setPendingFile(target)
    }

    /** Копирует файл, но не больше MAX_BYTES: при превышении возвращает false. */
    private fun copyLimited(uri: Uri, target: File): Boolean {
        val source = requireContext().contentResolver.openInputStream(uri) ?: return false
        source.use { input ->
            target.outputStream().use { out ->
                val buffer = ByteArray(16 * 1024)
                var total = 0L
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    total += read
                    if (total > MAX_BYTES) return false
                    out.write(buffer, 0, read)
                }
            }
        }
        return target.length() > 0
    }

    private fun extensionOf(uri: Uri): String {
        val name = requireContext().contentResolver
            .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }
        val ext = name?.substringAfterLast('.', "")?.lowercase().orEmpty()
        return if (ext in ALLOWED_EXTENSIONS) ext else "m4a"
    }

    private fun setPendingFile(file: File?) {
        if (pendingFile != file) pendingFile?.delete()
        pendingFile = file
        pendingRequestId = if (file != null) UUID.randomUUID().toString() else null
        renderFile()
        updateEnabled()
    }

    private fun renderFile() {
        val b = binding ?: return
        val file = pendingFile
        b.tvFileInfo.isVisible = file != null
        b.btnPreview.isVisible = file != null
        if (file != null) {
            val mb = file.length() / 1024.0 / 1024.0
            b.tvFileInfo.text = getString(
                R.string.meetings_file_info,
                file.name,
                String.format(Locale.getDefault(), "%.1f", mb),
            )
        }
        renderPreviewButton()
    }

    private fun togglePreview() {
        if (player != null) {
            stopPreview()
            return
        }
        val file = pendingFile ?: return
        try {
            val media = MediaPlayer()
            media.setDataSource(file.absolutePath)
            media.setOnCompletionListener { stopPreview() }
            media.prepare()
            media.start()
            player = media
        } catch (_: Exception) {
            showError(getString(R.string.meetings_preview_error))
        }
        renderPreviewButton()
    }

    private fun stopPreview() {
        player?.release()
        player = null
        renderPreviewButton()
    }

    private fun renderPreviewButton() {
        val b = binding ?: return
        b.btnPreview.text = getString(if (player != null) R.string.meetings_preview_stop else R.string.meetings_preview)
    }

    private fun submit() {
        val b = binding ?: return
        val file = pendingFile ?: return
        val requestId = pendingRequestId ?: return
        val title = b.etTitle.text?.toString()?.trim().orEmpty()
        if (title.isEmpty()) return
        clearError()
        uploading = true
        showProgress(0)
        updateEnabled()
        // Тот же requestId повторно используется при ошибке сети: сервер не создаст дубликат.
        ApiClient.uploadRecording(projectId, title, file, requestId, onProgress = { showProgress(it) }) { result ->
            uploading = false
            val view = binding
            result.onSuccess {
                view?.etTitle?.setText("")
                setPendingFile(null)
                hideProgress()
                loadRecordings()
            }.onFailure {
                hideProgress()
                showError(it.message ?: getString(R.string.meetings_upload_error))
            }
            updateEnabled()
        }
    }

    private fun showProgress(percent: Int) {
        val b = binding ?: return
        b.progressUpload.isVisible = true
        b.progressUpload.setProgressCompat(percent, true)
        b.tvUploadStatus.isVisible = true
        b.tvUploadStatus.text = if (percent < 100) {
            getString(R.string.meetings_upload_progress, percent)
        } else {
            getString(R.string.meetings_processing)
        }
    }

    private fun hideProgress() {
        binding?.progressUpload?.isVisible = false
        binding?.tvUploadStatus?.isVisible = false
    }

    private fun openTranscript(item: MeetingRecording) {
        clearError()
        ApiClient.recording(item.id) { result ->
            result.onSuccess { showTranscript(it) }
                .onFailure { showError(it.message ?: getString(R.string.meetings_load_error)) }
        }
    }

    private fun showTranscript(initial: MeetingRecording) {
        val ctx = requireContext()
        val d = DialogTranscriptBinding.inflate(LayoutInflater.from(ctx))
        var revision = initial.revision
        var saved = initial.transcript

        d.tvTranscriptHint.text = getString(R.string.meetings_transcript_hint)
        d.etTranscript.setText(initial.transcript)
        if (!initial.canEdit) {
            // Только чтение, но текст можно выделять для помощника.
            d.etTranscript.inputType = InputType.TYPE_NULL
        }
        d.btnTranscriptSave.isVisible = initial.canEdit

        val dialog = MaterialAlertDialogBuilder(ctx)
            .setTitle(initial.title)
            .setView(d.root)
            .setPositiveButton(R.string.action_close, null)
            .create()

        fun current(): String = d.etTranscript.text?.toString().orEmpty()
        fun changed(): Boolean = current() != saved

        fun renderState() {
            val text = current()
            val dirty = changed()
            d.tvTranscriptCount.text = getString(R.string.meetings_transcript_count, text.length)
            d.tvTranscriptChanged.isVisible = dirty
            d.btnTranscriptSave.setEnabledLook(initial.canEdit && dirty && text.isNotBlank())
            d.btnAssistantSummary.setEnabledLook(!dirty)
            d.btnAssistantTasks.setEnabledLook(!dirty)
        }

        fun showDialogError(message: String) {
            d.tvTranscriptError.text = message
            d.tvTranscriptError.isVisible = true
        }

        fun sendToAssistant(drafts: Boolean) {
            d.tvTranscriptError.isVisible = false
            if (changed()) {
                showDialogError(getString(R.string.meetings_transcript_changed))
                return
            }
            val editor = d.etTranscript
            val text = current()
            val start = editor.selectionStart.coerceAtLeast(0)
            val end = editor.selectionEnd.coerceAtLeast(0)
            val selected = if (end > start) text.substring(start, end) else text
            val excerpt = selected.trim()
            if (excerpt.isEmpty() || excerpt.length > ASSISTANT_EXCERPT_LIMIT) {
                showDialogError(getString(R.string.meetings_assistant_too_long))
                return
            }
            val prompt = getString(if (drafts) R.string.meetings_prompt_tasks else R.string.meetings_prompt_summary)
            val message = "$prompt\n\n${getString(R.string.meetings_excerpt_label)}\n$excerpt"
            dialog.dismiss()
            startActivity(AssistantActivity.withText(ctx, projectId, message, drafts))
        }

        d.etTranscript.doAfterTextChanged {
            d.tvTranscriptError.isVisible = false
            renderState()
        }
        renderState()

        d.btnTranscriptSave.setOnClickListener {
            val text = current()
            ApiClient.saveTranscript(initial.id, text, revision) { result ->
                result.onSuccess { updated ->
                    revision = updated.revision
                    saved = text
                    d.tvTranscriptError.isVisible = false
                    renderState()
                    Toast.makeText(ctx, R.string.meetings_saved, Toast.LENGTH_SHORT).show()
                    loadRecordings()
                }.onFailure {
                    showDialogError(it.message ?: getString(R.string.meetings_save_error))
                }
            }
        }
        d.btnAssistantSummary.setOnClickListener { sendToAssistant(drafts = false) }
        d.btnAssistantTasks.setOnClickListener { sendToAssistant(drafts = true) }
        d.btnTranscriptExport.setOnClickListener {
            exportText = current()
            exportTxt.launch("meeting-transcript.txt")
        }

        dialog.show()
    }

    private fun writeExport(uri: Uri) {
        val ctx = requireContext()
        try {
            ctx.contentResolver.openOutputStream(uri)?.bufferedWriter(Charsets.UTF_8)?.use { it.write(exportText) }
            Toast.makeText(ctx, R.string.meetings_exported, Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            Toast.makeText(ctx, R.string.meetings_export_error, Toast.LENGTH_LONG).show()
        }
    }

    private fun retry(item: MeetingRecording) {
        clearError()
        ApiClient.retryRecording(item.id) { result ->
            result.onSuccess { loadRecordings() }
                .onFailure { showError(it.message ?: getString(R.string.meetings_retry_error)) }
        }
    }

    private fun confirmDelete(item: MeetingRecording) {
        MaterialAlertDialogBuilder(requireContext())
            .setTitle(R.string.meetings_delete_title)
            .setMessage(R.string.meetings_delete_message)
            .setNegativeButton(R.string.action_cancel, null)
            .setPositiveButton(R.string.action_delete) { _, _ ->
                ApiClient.deleteRecording(item.id) { result ->
                    result.onSuccess { loadRecordings() }
                        .onFailure { showError(it.message ?: getString(R.string.meetings_delete_error)) }
                }
            }
            .show()
    }

    private fun renderRecordButton(seconds: Int) {
        val b = binding ?: return
        b.btnRecord.text = if (recorder != null) {
            getString(R.string.meetings_recording_stop, "%d:%02d".format(seconds / 60, seconds % 60))
        } else {
            getString(R.string.meetings_record)
        }
    }

    private fun updateEnabled() {
        val b = binding ?: return
        val recording = recorder != null
        val hasTitle = b.etTitle.text?.toString()?.isNotBlank() == true
        b.btnRecord.setEnabledLook(ready && !uploading)
        b.btnAttach.setEnabledLook(ready && !uploading && !recording)
        b.btnSubmit.setEnabledLook(ready && !uploading && !recording && pendingFile != null && hasTitle)
        b.btnPreview.isEnabled = !uploading && !recording
    }

    private fun showError(message: String) {
        val b = binding ?: return
        b.tvError.text = message
        b.tvError.isVisible = true
    }

    private fun clearError() {
        binding?.tvError?.isVisible = false
    }

    private class MeetingAdapter(
        private val onOpen: (MeetingRecording) -> Unit,
        private val onRetry: (MeetingRecording) -> Unit,
        private val onDelete: (MeetingRecording) -> Unit,
    ) : ListAdapter<MeetingRecording, MeetingAdapter.Holder>(Diff) {

        var ready: Boolean = false
            set(value) {
                if (field != value) {
                    field = value
                    notifyItemRangeChanged(0, itemCount)
                }
            }

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder =
            Holder(ItemMeetingBinding.inflate(LayoutInflater.from(parent.context), parent, false))

        override fun onBindViewHolder(holder: Holder, position: Int) = holder.bind(getItem(position))

        inner class Holder(private val b: ItemMeetingBinding) : RecyclerView.ViewHolder(b.root) {
            fun bind(item: MeetingRecording) {
                val ctx = b.root.context
                b.tvMeetingTitle.text = item.title
                val status = when (item.status) {
                    "queued" -> ctx.getString(R.string.meetings_status_queued)
                    "running" -> ctx.getString(R.string.meetings_status_running)
                    "ready" -> ctx.getString(R.string.meetings_status_ready)
                    "failed" -> ctx.getString(R.string.meetings_status_failed)
                    else -> ""
                }
                val date = item.dateLabel()
                b.tvMeetingMeta.text = listOf(status, date).filter { it.isNotBlank() }.joinToString(" · ")
                b.tvMeetingMeta.setTextColor(ctx.getColor(statusColor(item.status)))

                b.tvMeetingError.isVisible = item.error.isNotBlank()
                b.tvMeetingError.text = item.error

                b.btnOpen.isVisible = item.status == "ready"
                b.btnOpen.setOnClickListener { onOpen(item) }

                b.btnRetry.isVisible = item.status == "failed" && item.canEdit
                b.btnRetry.setEnabledLook(ready)
                b.btnRetry.setOnClickListener { onRetry(item) }

                b.btnDelete.isVisible = item.canEdit
                b.btnDelete.setOnClickListener { onDelete(item) }
            }

            private fun statusColor(status: String): Int = when (status) {
                "queued", "running" -> R.color.status_in_progress
                "ready" -> R.color.status_done
                "failed" -> R.color.status_urgent
                else -> R.color.text_hint
            }
        }

        private object Diff : DiffUtil.ItemCallback<MeetingRecording>() {
            override fun areItemsTheSame(oldItem: MeetingRecording, newItem: MeetingRecording) =
                oldItem.id == newItem.id

            override fun areContentsTheSame(oldItem: MeetingRecording, newItem: MeetingRecording) =
                oldItem == newItem
        }
    }

    companion object {
        private const val ARG_PROJECT_ID = "project_id"
        private const val POLL_MS = 5000L
        private const val MAX_SECONDS = 600
        private const val MAX_BYTES = 3L * 1024 * 1024
        private const val ASSISTANT_EXCERPT_LIMIT = 3500
        private val ALLOWED_EXTENSIONS = setOf("wav", "mp3", "m4a", "mp4", "ogg", "flac", "webm")

        fun newInstance(projectId: Long) = MeetingsFragment().apply {
            arguments = bundleOf(ARG_PROJECT_ID to projectId)
        }
    }
}

private fun View.setEnabledLook(enabled: Boolean) {
    isEnabled = enabled
    alpha = if (enabled) 1f else 0.45f
}