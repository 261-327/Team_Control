package com.example.sipi_ai.util



import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import java.io.File

/**
 * Запись микрофона в AAC (контейнер m4a): моно, 16 кГц, 32 кбит/с.
 * При таком битрейте 10 минут занимают около 2,4 МБ, то есть укладываются в лимит сервера 3 МБ.
 */
class AudioRecorder(private val context: Context) {

    private var recorder: MediaRecorder? = null
    private var output: File? = null

    val isRecording: Boolean get() = recorder != null

    fun start(): File {
        check(recorder == null) { "Запись уже идёт" }
        val dir = File(context.cacheDir, "meetings").apply { mkdirs() }
        val file = File(dir, "meeting-${System.currentTimeMillis()}.m4a")
        @Suppress("DEPRECATION")
        val instance = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(context)
        } else {
            MediaRecorder()
        }
        try {
            instance.setAudioSource(MediaRecorder.AudioSource.MIC)
            instance.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            instance.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            instance.setAudioChannels(1)
            instance.setAudioSamplingRate(16000)
            instance.setAudioEncodingBitRate(32000)
            instance.setOutputFile(file.absolutePath)
            instance.prepare()
            instance.start()
        } catch (e: Exception) {
            instance.release()
            file.delete()
            throw e
        }
        recorder = instance
        output = file
        return file
    }

    /** Останавливает запись. Возвращает файл или null, если запись пустая или слишком короткая. */
    fun stop(): File? {
        val instance = recorder ?: return null
        val file = output
        recorder = null
        output = null
        val stopped = try {
            instance.stop()
            true
        } catch (_: RuntimeException) {
            false
        }
        instance.release()
        return if (stopped && file != null && file.length() > 0) {
            file
        } else {
            file?.delete()
            null
        }
    }
}