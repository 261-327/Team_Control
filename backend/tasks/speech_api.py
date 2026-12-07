"""Project-scoped recordings. Model execution happens only in speech_worker."""

import uuid
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone

from .api import APIError, can_manage, endpoint, project_for, text
from .file_uploads import MAX_FILE_BYTES
from .models import MeetingRecording, SpeechWorker
from .rate_limits import consume


def ready():
    if settings.SPEECH_EXECUTION == "request":
        from .speech_request import model_ready
        return settings.SPEECH_ENABLED and settings.PROJECT_FILE_UPLOADS_ENABLED and model_ready()
    return settings.SPEECH_ENABLED and settings.PROJECT_FILE_UPLOADS_ENABLED and SpeechWorker.objects.filter(
        heartbeat__gte=timezone.now() - timedelta(seconds=45)
    ).exists()


def expire():
    cutoff = timezone.now() - timedelta(seconds=60)
    MeetingRecording.objects.filter(status="running", worker__heartbeat__lt=cutoff).update(
        status="failed", error="Обработка прервалась. Можно повторить расшифровку.", worker=None
    )
    MeetingRecording.objects.filter(
        status="queued", created_at__lt=timezone.now() - timedelta(hours=2)
    ).update(status="failed", error="Не удалось дождаться обработки. Повторите расшифровку.")


def item_json(item, user, detail=False):
    result = {
        "id": str(item.pk), "title": item.title, "status": item.status,
        "createdAt": item.created_at.isoformat(), "error": item.error,
        "canEdit": item.owner_id == user.pk or can_manage(user, item.project),
        "revision": item.revision, "duration": item.duration,
    }
    if detail:
        result.update(transcript=item.transcript, segments=item.segments)
    return result


def validate_audio(file):
    if not file or not 0 < file.size <= MAX_FILE_BYTES:
        raise APIError("Выберите аудиозапись до 3 МБ.", "file_too_large", 413)
    head = file.read(16)
    file.seek(0)
    # Container sniffing is preliminary. The isolated decoder verifies the actual
    # audio and duration before GigaAM sees it; filenames/MIME aren't trusted.
    if not (
        (head[:4] == b"RIFF" and head[8:12] == b"WAVE")
        or head[:4] in (b"OggS", b"fLaC", b"\x1aE\xdf\xa3")
        or head[4:8] == b"ftyp"
        or head[:3] == b"ID3"
        or (len(head) >= 2 and head[0] == 255 and head[1] & 224 == 224)
    ):
        raise APIError("Нужна запись WAV, MP3, M4A, OGG, FLAC или WebM.")


@endpoint(("GET",))
def recordings(request, project_id):
    project = project_for(request.user, project_id)
    expire()
    return {
        "ready": ready(), "maxBytes": MAX_FILE_BYTES, "maxSeconds": 600,
        "dailyLimit": settings.SPEECH_REQUEST_DAILY_LIMIT if settings.SPEECH_EXECUTION == "request" else None,
        "recordings": [item_json(i, request.user) for i in
                       MeetingRecording.objects.filter(project=project).select_related("project").order_by("-created_at")[:100]],
    }


@endpoint(("POST",), multipart=True)
def upload(request, project_id):
    project_for(request.user, project_id)
    try:
        request_id = uuid.UUID(request.data.get("requestId", ""))
    except (ValueError, TypeError, AttributeError):
        raise APIError("Не удалось определить загрузку. Откройте форму заново.")
    with transaction.atomic():
        project = project_for(request.user, project_id, lock=True)
        previous = MeetingRecording.objects.filter(pk=request_id).first()
        if previous:
            if previous.owner_id != request.user.pk or previous.project_id != project.pk:
                raise Http404
            return {"recording": item_json(previous, request.user, True)}
        if not ready():
            raise APIError("Распознавание пока недоступно: обработчик «Связи» не подключён.", "unavailable", 503)
        if not consume("speech-upload", [request.user.pk], 12, 3600):
            raise APIError("Слишком много записей. Попробуйте позже.", "rate_limited", 429)
        if MeetingRecording.objects.filter(project=project).count() >= 100:
            raise APIError("В проекте уже 100 записей. Удалите ненужные перед загрузкой новой.")
        if MeetingRecording.objects.filter(owner=request.user, status__in=["queued", "running"]).count() >= 2:
            raise APIError("Дождитесь обработки предыдущих записей.", "busy", 429)
        file = request.FILES.get("file")
        validate_audio(file)
        title = text(request.data, "title", maximum=160, required=True)
        item = MeetingRecording(id=request_id, project=project, owner=request.user, title=title)
        try:
            item.file.save(f"{request_id}.audio", file, save=False)
            item.save()
        except Exception:
            if item.file.name:
                item.file.storage.delete(item.file.name)
            raise
    if settings.SPEECH_EXECUTION == "request":
        from .speech_request import process_in_request
        process_in_request(item)
        item = get_object_or_404(MeetingRecording.objects.select_related("project"), pk=item.pk)
    return {"recording": item_json(item, request.user, True)}


@endpoint(("GET", "PATCH", "DELETE"))
def recording(request, recording_id):
    # Project lock precedes item lock, also used by membership changes.
    project_id = get_object_or_404(MeetingRecording, pk=recording_id).project_id
    with transaction.atomic():
        project_for(request.user, project_id, lock=request.method != "GET")
        item = get_object_or_404(MeetingRecording.objects.select_for_update().select_related("project"), pk=recording_id)
        if request.method == "GET":
            return {"recording": item_json(item, request.user, True)}
        if item.owner_id != request.user.pk and not can_manage(request.user, item.project):
            raise APIError("Изменить запись может её автор или руководитель.", "forbidden", 403)
        if request.method == "DELETE":
            item.delete()
            return {}
        if item.status != "ready":
            raise APIError("Дождитесь завершения расшифровки.", "conflict", 409)
        if request.data.get("revision") != item.revision:
            raise APIError("Текст уже изменился. Откройте запись заново.", "conflict", 409)
        item.transcript = text(request.data, "transcript", maximum=40000, required=True)
        item.revision += 1
        item.save(update_fields=["transcript", "revision"])
        return {"recording": item_json(item, request.user, True)}


@endpoint(("POST",))
def retry(request, recording_id):
    project_id = get_object_or_404(MeetingRecording, pk=recording_id).project_id
    with transaction.atomic():
        project = project_for(request.user, project_id, lock=True)
        item = get_object_or_404(MeetingRecording.objects.select_for_update(), pk=recording_id)
        if item.owner_id != request.user.pk and not can_manage(request.user, project):
            raise APIError("Повторить обработку может автор или руководитель.", "forbidden", 403)
        if item.status != "failed" or not item.file.name:
            raise APIError("Эта запись не требует повторной обработки.", "conflict", 409)
        if not ready():
            raise APIError("Обработчик «Связи» пока не подключён.", "unavailable", 503)
        if not consume("speech-retry", [request.user.pk], 6, 3600):
            raise APIError("Слишком много повторов. Попробуйте позже.", "rate_limited", 429)
        if MeetingRecording.objects.filter(owner=item.owner, status__in=["queued", "running"]).count() >= 2:
            raise APIError("Дождитесь обработки предыдущих записей автора.", "busy", 429)
        item.status, item.error, item.worker = "queued", "", None
        item.created_at = timezone.now()
        item.save(update_fields=["status", "error", "worker", "created_at"])
    if settings.SPEECH_EXECUTION == "request":
        from .speech_request import process_in_request
        process_in_request(item)
        item = get_object_or_404(MeetingRecording.objects.select_related("project"), pk=item.pk)
    return {"recording": item_json(item, request.user, True)}
