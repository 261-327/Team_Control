"""Run on a long-lived machine sharing Django's database and file storage."""

import hashlib
from pathlib import Path
import time

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from django.utils import timezone

from tasks.models import SpeechWorker, MeetingRecording
from tasks.speech_api import expire
from tasks.speech_service import MODEL_FILES, claim, process_recording


class Command(BaseCommand):
    help = "Обработчик расшифровок Сипи на основе «Связи» / GigaAM v3"

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Обработать одну запись и завершиться")

    def handle(self, *args, **options):
        if settings.SPEECH_EXECUTION != "worker":
            raise CommandError("В режиме request отдельный обработчик не запускается.")
        if not settings.SPEECH_ENABLED or not settings.SPEECH_MODEL_PATH:
            raise CommandError("Укажите SPEECH_ENABLED=true и SPEECH_MODEL_PATH.")
        try:
            # Import probes fail early when optional speech dependencies are missing.
            import av, numpy, sherpa_onnx  # noqa: F401
            from faster_whisper.vad import get_speech_timestamps  # noqa: F401
        except ImportError as exc:
            raise CommandError("Установите requirements-speech.txt в окружение обработчика.") from exc
        for name, digest in MODEL_FILES.items():
            path = Path(settings.SPEECH_MODEL_PATH) / name
            if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                raise CommandError(f"Модель отсутствует или повреждена: {name}")
        worker = SpeechWorker.objects.create()
        self.stdout.write("Обработчик «Связи» готов: GigaAM v3")
        try:
            while True:
                close_old_connections()
                SpeechWorker.objects.filter(pk=worker.pk).update(heartbeat=timezone.now())
                expire()
                item = claim(worker)
                if item:
                    process_recording(item, worker)
                if options["once"]:
                    break
                if not item:
                    time.sleep(3)
        except KeyboardInterrupt:
            pass
        finally:
            MeetingRecording.objects.filter(worker=worker, status="running").update(status="failed", worker=None, error="Обработчик остановлен. Повторите расшифровку.")
            worker.delete()
