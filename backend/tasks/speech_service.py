"""Durable queue adapter around the MIT-licensed Svязь GigaAM worker."""

import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone

from .memberships import accessible
from .models import MeetingRecording, SpeechWorker, Project, delete_private_file

MODEL_FILES = {
    "gigaam_v3_e2e_rnnt_encoder_int8.onnx": "2cac62d0c270bd128f898f2be1a2d34780d524a6e9483888ebac7b00f97410f1",
    "gigaam_v3_e2e_rnnt_decoder.onnx": "781971998e6a355d6a714f6932a30eab295e7ba0d14fd7e0f78c83b87e811860",
    "gigaam_v3_e2e_rnnt_joint.onnx": "602ff7017a93311aad34df1437c8d7f49911353c13d6eae7a6ee7b041339465c",
    "gigaam_v3_e2e_rnnt_tokens.txt": "7ddf22514c42c531358182c81446a8159771e9921019f09ae743ea622d40221d",
}


def claim(worker):
    with transaction.atomic():
        qs = MeetingRecording.objects.filter(status="queued").order_by("created_at")
        qs = qs.select_for_update(skip_locked=True) if connection.features.has_select_for_update_skip_locked else qs.select_for_update()
        item = qs.first()
        if item:
            item.status, item.worker = "running", worker
            item.save(update_fields=["status", "worker"])
        return item


def run_process(command, item, worker, output, timeout):
    with open(output, "wb") as log:
        env = {**os.environ, "HF_HUB_OFFLINE": "1", "HF_HUB_DISABLE_TELEMETRY": "1"}
        # Children need models and media only, not database/email/AI credentials.
        env = {key: value for key, value in env.items() if key in (
            "PATH", "HOME", "TMPDIR", "SYSTEMROOT", "TEMP", "TMP", "LANG",
            "HF_HUB_OFFLINE", "HF_HUB_DISABLE_TELEMETRY", "SVYAZ_LOW_MEMORY"
        )}
        process = subprocess.Popen(command, stdout=log, stderr=subprocess.DEVNULL, env=env)
        started = time.monotonic()
        try:
            while process.poll() is None:
                if time.monotonic() - started > timeout or Path(output).stat().st_size > 2_000_000:
                    raise ValueError("Превышено время обработки или размер результата.")
                SpeechWorker.objects.filter(pk=worker.pk).update(heartbeat=timezone.now())
                if not settings.SPEECH_ENABLED or not MeetingRecording.objects.filter(pk=item.pk, status="running", worker=worker).exists():
                    raise ValueError("Обработка отменена.")
                if not accessible(item.owner).filter(pk=item.project_id).exists():
                    raise ValueError("Доступ автора к проекту изменился.")
                time.sleep(1)
            if process.returncode:
                raise ValueError("Не удалось прочитать запись. Проверьте файл и его длительность (до 10 минут).")
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


def parse_result(raw):
    segments, done, duration = [], False, 0
    for line in raw.splitlines():
        event = json.loads(line)
        if event.get("type") == "done":
            done = True
            duration = float(event.get("duration", 0))
        if event.get("type") != "batch":
            continue
        for segment in event.get("segments", []):
            start, end = float(segment["start"]), float(segment["end"])
            content = segment["text"]
            if not isinstance(content, str) or not all(math.isfinite(v) for v in (start, end)) or not 0 <= start < end <= 601:
                raise ValueError("Некорректный результат распознавания.")
            segments.append({"start": start, "end": end, "text": content.strip()})
    transcript = "\n".join(s["text"] for s in segments).strip()
    if not done or not math.isfinite(duration) or not 0 <= duration <= 601:
        raise ValueError("Расшифровка не завершена.")
    if not transcript:
        raise ValueError("В записи не удалось разобрать речь.")
    if len(transcript) > 40000 or len(segments) > 3000:
        raise ValueError("Слишком большая расшифровка. Разделите запись на части.")
    return transcript, segments, duration


def process_recording(item, worker):
    try:
        with tempfile.TemporaryDirectory(prefix="sipi-speech-") as directory:
            root = Path(directory)
            source, audio, output = root / "input.audio", root / "audio.wav", root / "result.jsonl"
            with item.file.open("rb") as file:
                source.write_bytes(file.read(3 * 1024 * 1024 + 1))
            if source.stat().st_size > 3 * 1024 * 1024:
                raise ValueError("Размер записи превышает 3 МБ.")
            run_process([sys.executable, str(Path(__file__).with_name("speech_decode.py")), str(source), str(audio)], item, worker, root / "decode.log", 90)
            run_process([
                sys.executable, str(Path(__file__).parent / "vendor/svyaz/gigaam_transcribe.py"),
                str(audio), str(Path(settings.SPEECH_MODEL_PATH).resolve()), "false", "0",
            ], item, worker, output, 1800)
            transcript, segments, duration = parse_result(output.read_text())
        with transaction.atomic():
            Project.objects.select_for_update().get(pk=item.project_id)
            current = MeetingRecording.objects.select_for_update().filter(pk=item.pk, status="running", worker=worker).first()
            if not current:
                return
            if not accessible(item.owner).filter(pk=item.project_id).exists():
                raise ValueError("Доступ автора к проекту изменился.")
            # The audio is no longer needed: retain only the editable transcript.
            delete_private_file(current)
            current.file = ""
            current.transcript, current.segments, current.duration = transcript, segments, duration
            current.status, current.error, current.worker = "ready", "", None
            current.save()
    except Exception as exc:
        # Never return a decoder stack trace, local path or credentials to clients.
        message = str(exc) if isinstance(exc, ValueError) else "Не удалось обработать запись. Повторите попытку или обратитесь к администратору."
        MeetingRecording.objects.filter(pk=item.pk, status="running", worker=worker).update(status="failed", error=message[:300], worker=None)
