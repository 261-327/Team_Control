"""Bounded GigaAM invocation inside an HTTP request; no detached work or idle polling."""

import hashlib
from functools import lru_cache
from pathlib import Path
import uuid

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from .memberships import accessible
from .models import MeetingRecording, Project, SpeechWorker
from .rate_limits import consume
from .speech_service import MODEL_FILES, process_recording

REQUEST_WORKER = uuid.UUID("fb4b5c3a-d5eb-4bc3-9587-8376c8b6596b")


@lru_cache(maxsize=1)
def model_ready():
    root = Path(settings.SPEECH_MODEL_PATH)
    # The bundle is immutable on Vercel. Verify once per cold process, not per poll.
    for name, digest in MODEL_FILES.items():
        if not (root / name).is_file():
            return False
        with (root / name).open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() != digest:
                return False
    return True


def process_in_request(item):
    from .speech_api import expire
    expire()
    # A single durable lock serializes inference across all function instances.
    # The row remains, but no worker process or DB polling exists between requests.
    with transaction.atomic():
        SpeechWorker.objects.get_or_create(pk=REQUEST_WORKER)
        worker = SpeechWorker.objects.select_for_update().get(pk=REQUEST_WORKER)
        Project.objects.select_for_update().get(pk=item.project_id)
        current = MeetingRecording.objects.select_for_update().filter(pk=item.pk, status="queued").first()
        if not current:
            return
        error = ""
        if not accessible(item.owner).filter(pk=item.project_id).exists():
            error = "Доступ автора к проекту изменился."
        elif MeetingRecording.objects.filter(worker=worker, status="running").exists():
            error = "Сейчас распознаётся другая запись. Повторите через минуту."
        elif not consume("speech-cloud-day", [], settings.SPEECH_REQUEST_DAILY_LIMIT, 86400):
            error = "На сегодня бесплатный лимит распознаваний исчерпан. Повторите позже."
        if error:
            current.status, current.error = "failed", error
            current.save(update_fields=["status", "error"])
            return
        worker.heartbeat = timezone.now()
        worker.save(update_fields=["heartbeat"])
        current.status, current.worker = "running", worker
        current.save(update_fields=["status", "worker"])
    # Finish before the 90-second browser/proxy deadline. The original model is
    # unchanged; only orchestration has a shorter deadline on the free cloud.
    process_recording(current, worker, timeouts=(10, 55))
