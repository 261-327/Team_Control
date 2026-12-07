import io
import json
import os
import uuid
import wave
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
from unittest import skipUnless

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, Client, override_settings
from django.utils import timezone

from .models import FileBlob, MeetingRecording, SpeechWorker, WorkspaceUser, Project, Membership
from .speech_api import expire
from .speech_service import claim, parse_result, process_recording


def audio():
    result = io.BytesIO()
    with wave.open(result, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(16000)
        out.writeframes(b"\0" * 3200)
    return SimpleUploadedFile("meeting.wav", result.getvalue(), "audio/wav")


def output(text="Подготовить прототип."):
    return "\n".join(json.dumps(item, ensure_ascii=False) for item in [
        {"type": "preview", "segments": [{"text": "Не дублировать"}]},
        {"type": "batch", "segments": [{"start": 0, "end": 1, "text": text}]},
        {"type": "done", "duration": 1},
    ])


@override_settings(ROOT_URLCONF="config.urls", SPEECH_ENABLED=True, SPEECH_MODEL_PATH="/test/model", PROJECT_FILES_TOTAL_BYTES=1000000, STORAGES={
    "default": {"BACKEND": "tasks.file_storage.DatabaseFileStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
})
class SpeechTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = WorkspaceUser.objects.create_user("owner", "owner@example.com")
        cls.member = WorkspaceUser.objects.create_user("member", "member@example.com")
        cls.stranger = WorkspaceUser.objects.create_user("stranger", "stranger@example.com")
        cls.project = Project.objects.create(name="Встречи", owner=cls.owner)
        Membership.objects.create(project=cls.project, user=cls.member, is_confirmed=True)

    def setUp(self):
        self.client.force_login(self.owner)
        self.worker = SpeechWorker.objects.create()
        self.base = f"/api/projects/{self.project.pk}/recordings/"

    def upload(self, request_id=None, file=None):
        return self.client.post(self.base + "upload/", {"file": file or audio(), "title": "Планирование", "requestId": str(request_id or uuid.uuid4())})

    def item(self):
        response = self.upload()
        self.assertEqual(response.status_code, 200, response.content)
        return MeetingRecording.objects.get(pk=response.json()["recording"]["id"])

    def change(self, item, data):
        return self.client.patch(f"/api/recordings/{item.pk}/", json.dumps(data), content_type="application/json")

    def test_worker_required_and_disabled_fail_closed(self):
        self.worker.delete()
        self.assertFalse(self.client.get(self.base).json()["ready"])
        self.assertEqual(self.upload().status_code, 503)
        self.assertEqual(FileBlob.objects.count(), 0)

    def test_stale_worker_not_ready(self):
        SpeechWorker.objects.update(heartbeat=timezone.now() - timedelta(minutes=2))
        self.assertFalse(self.client.get(self.base).json()["ready"])

    def test_authorization_and_csrf(self):
        item = self.item()
        self.client.force_login(self.stranger)
        self.assertEqual(self.client.get(self.base).status_code, 404)
        self.assertEqual(self.upload().status_code, 404)
        self.assertEqual(self.client.get(f"/api/recordings/{item.pk}/").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/recordings/{item.pk}/").status_code, 404)
        csrf = Client(enforce_csrf_checks=True)
        csrf.force_login(self.owner)
        self.assertEqual(csrf.post(self.base + "upload/", {}).status_code, 403)
        self.client.logout()
        self.assertEqual(self.client.get(self.base).status_code, 401)

    def test_members_can_read_but_not_edit_others(self):
        item = self.item()
        self.client.force_login(self.member)
        self.assertEqual(self.client.get(f"/api/recordings/{item.pk}/").status_code, 200)
        self.assertEqual(self.change(item, {"transcript": "Чужое", "revision": 0}).status_code, 403)
        self.assertEqual(self.client.delete(f"/api/recordings/{item.pk}/").status_code, 403)

    def test_revoked_access(self):
        self.client.force_login(self.member)
        item = self.item()
        Membership.objects.filter(user=self.member).delete()
        self.assertEqual(self.client.get(f"/api/recordings/{item.pk}/").status_code, 404)

    def test_upload_idempotency_and_collision(self):
        ident = uuid.uuid4()
        self.assertEqual(self.upload(ident).status_code, 200)
        self.assertEqual(self.upload(ident).status_code, 200)
        self.assertEqual(MeetingRecording.objects.count(), 1)
        self.assertEqual(FileBlob.objects.count(), 1)
        self.client.force_login(self.member)
        self.assertEqual(self.upload(ident).status_code, 404)

    def test_file_validation_and_size(self):
        self.assertEqual(self.upload(file=SimpleUploadedFile("audio.wav", b"<html>not audio</html>", "audio/wav")).status_code, 400)
        self.assertEqual(self.upload(file=SimpleUploadedFile("audio.wav", b"x" * (3 * 1024 * 1024 + 1))).status_code, 413)
        self.assertEqual(MeetingRecording.objects.count(), 0)

    def test_queue_capacity_and_storage_quota(self):
        self.item(); self.item()
        self.assertEqual(self.upload().status_code, 429)
        with override_settings(PROJECT_FILES_TOTAL_BYTES=1):
            self.client.force_login(self.member)
            self.assertEqual(self.upload().status_code, 507)
        self.assertEqual(MeetingRecording.objects.count(), 2)

    def test_edits_need_finished_recording_and_revision(self):
        item = self.item()
        self.assertEqual(self.change(item, {"transcript": "Текст", "revision": 0}).status_code, 409)
        MeetingRecording.objects.filter(pk=item.pk).update(status="ready", transcript="Исходный")
        self.assertEqual(self.change(item, {"transcript": "Исправленный", "revision": 0}).status_code, 200)
        self.assertEqual(self.change(item, {"transcript": "Затереть", "revision": 0}).status_code, 409)
        item.refresh_from_db()
        self.assertEqual(item.transcript, "Исправленный")

    def test_delete_removes_audio_and_project_cascade(self):
        item = self.item()
        self.assertEqual(self.client.delete(f"/api/recordings/{item.pk}/").status_code, 200)
        self.assertEqual(FileBlob.objects.count(), 0)
        self.item()
        self.project.delete()
        self.assertEqual(FileBlob.objects.count(), 0)

    def test_worker_claim_and_completion_delete_audio(self):
        item = self.item()
        claimed = claim(self.worker)
        self.assertEqual(claimed.pk, item.pk)
        self.assertIsNone(claim(self.worker))
        def fake_process(command, item, worker, path, timeout):
            Path(path).write_text(output())
        with patch("tasks.speech_service.run_process", side_effect=fake_process):
            process_recording(claimed, self.worker)
        item.refresh_from_db()
        self.assertEqual(item.status, "ready")
        self.assertEqual(item.transcript, "Подготовить прототип.")
        self.assertEqual(FileBlob.objects.count(), 0)

    def test_revocation_during_job_prevents_publish(self):
        self.client.force_login(self.member)
        item = self.item()
        claimed = claim(self.worker)
        def fake_process(command, item, worker, path, timeout):
            Path(path).write_text(output())
            Membership.objects.filter(user=self.member).delete()
        with patch("tasks.speech_service.run_process", side_effect=fake_process):
            process_recording(claimed, self.worker)
        item.refresh_from_db()
        self.assertEqual(item.status, "failed")
        self.assertEqual(item.transcript, "")

    def test_deleted_job_not_resurrected(self):
        self.item()
        claimed = claim(self.worker)
        def fake_process(command, item, worker, path, timeout):
            Path(path).write_text(output())
            MeetingRecording.objects.filter(pk=item.pk).delete()
        with patch("tasks.speech_service.run_process", side_effect=fake_process):
            process_recording(claimed, self.worker)
        self.assertFalse(MeetingRecording.objects.exists())

    def test_crash_recovery_and_retry(self):
        self.item()
        item = claim(self.worker)
        SpeechWorker.objects.update(heartbeat=timezone.now() - timedelta(minutes=2))
        expire()
        item.refresh_from_db()
        self.assertEqual(item.status, "failed")
        SpeechWorker.objects.update(heartbeat=timezone.now())
        response = self.client.post(f"/api/recordings/{item.pk}/retry/", "{}", content_type="application/json")
        self.assertEqual(response.status_code, 200)
        item.refresh_from_db()
        self.assertEqual(item.status, "queued")

    def test_invalid_engine_result_never_published(self):
        with self.assertRaises(ValueError):
            parse_result('{"type":"batch","segments":[]}')
        with self.assertRaises(ValueError):
            parse_result(output(""))
        with self.assertRaises(ValueError):
            parse_result(output().replace('"end": 1', '"end": 9000'))
        self.assertEqual(len(parse_result(output())[1]), 1)

    @skipUnless(os.environ.get("SPEECH_TEST_AUDIO") and os.environ.get("SPEECH_TEST_MODEL"), "Requires an explicit synthetic audio fixture and installed GigaAM model")
    def test_real_model_queue(self):
        fixture = Path(os.environ["SPEECH_TEST_AUDIO"]).read_bytes()
        response = self.upload(file=SimpleUploadedFile("fixture.wav", fixture, "audio/wav"))
        self.assertEqual(response.status_code, 200, response.content)
        item = claim(self.worker)
        with override_settings(SPEECH_MODEL_PATH=os.environ["SPEECH_TEST_MODEL"]):
            process_recording(item, self.worker)
        item.refresh_from_db()
        self.assertEqual(item.status, "ready", item.error)
        self.assertTrue(item.transcript.strip())
        self.assertGreater(item.duration, 0)
        self.assertEqual(FileBlob.objects.count(), 0)
        result = self.client.get(f"/api/recordings/{item.pk}/").json()["recording"]
        self.assertEqual(result["transcript"], item.transcript)

    @override_settings(SPEECH_EXECUTION="request")
    def test_request_mode_finishes_upload_and_is_idempotent(self):
        def fake_process(command, item, worker, path, timeout):
            Path(path).write_text(output())
        ident = uuid.uuid4()
        with patch("tasks.speech_request.model_ready", return_value=True), patch("tasks.speech_service.run_process", side_effect=fake_process) as run:
            response = self.upload(ident)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["recording"]["status"], "ready")
            self.assertEqual(self.upload(ident).json()["recording"]["status"], "ready")
            self.assertEqual(run.call_count, 2)
            self.assertEqual([c.args[-1] for c in run.call_args_list], [10, 55])
        self.assertEqual(FileBlob.objects.count(), 0)

    @override_settings(SPEECH_EXECUTION="request", SPEECH_REQUEST_DAILY_LIMIT=1)
    def test_request_daily_budget_is_shared(self):
        def fake_process(command, item, worker, path, timeout):
            Path(path).write_text(output())
        with patch("tasks.speech_request.model_ready", return_value=True), patch("tasks.speech_service.run_process", side_effect=fake_process):
            self.assertEqual(self.upload().json()["recording"]["status"], "ready")
            self.client.force_login(self.member)
            result = self.upload().json()["recording"]
            self.assertEqual(result["status"], "failed")
            self.assertIn("лимит", result["error"])
        self.assertEqual(FileBlob.objects.count(), 1)

    @override_settings(SPEECH_EXECUTION="request")
    def test_request_busy_and_stale_recovery(self):
        from .speech_request import REQUEST_WORKER
        worker = SpeechWorker.objects.create(pk=REQUEST_WORKER)
        busy = MeetingRecording.objects.create(project=self.project, owner=self.owner, title="Running", status="running", worker=worker)
        with patch("tasks.speech_request.model_ready", return_value=True), patch("tasks.speech_service.run_process") as run:
            result = self.upload().json()["recording"]
            self.assertEqual(result["status"], "failed")
            self.assertIn("другая запись", result["error"])
            run.assert_not_called()
        SpeechWorker.objects.filter(pk=worker.pk).update(heartbeat=timezone.now() - timedelta(minutes=2))
        def fake_process(command, item, worker, path, timeout):
            Path(path).write_text(output())
        with patch("tasks.speech_request.model_ready", return_value=True), patch("tasks.speech_service.run_process", side_effect=fake_process):
            response = self.client.post(f'/api/recordings/{result["id"]}/retry/', "{}", content_type="application/json")
            self.assertEqual(response.json()["recording"]["status"], "ready")
        busy.refresh_from_db()
        self.assertEqual(busy.status, "failed")

    @override_settings(SPEECH_EXECUTION="request")
    def test_request_missing_model_and_timeout_fail_closed(self):
        with patch("tasks.speech_request.model_ready", return_value=False):
            self.assertEqual(self.upload().status_code, 503)
        with patch("tasks.speech_request.model_ready", return_value=True), patch("tasks.speech_service.run_process", side_effect=ValueError("Превышено время обработки.")):
            response = self.upload()
            self.assertEqual(response.json()["recording"]["status"], "failed")
            self.assertEqual(FileBlob.objects.count(), 1)

    @override_settings(SPEECH_EXECUTION="request")
    @skipUnless(os.environ.get("SPEECH_TEST_AUDIO") and os.environ.get("SPEECH_TEST_MODEL"), "Requires an explicit synthetic audio fixture and installed GigaAM model")
    def test_real_model_in_request(self):
        from .speech_request import model_ready
        model_ready.cache_clear()
        try:
            with override_settings(SPEECH_MODEL_PATH=os.environ["SPEECH_TEST_MODEL"]):
                self.assertTrue(model_ready())
                response = self.upload(file=SimpleUploadedFile("fixture.wav", Path(os.environ["SPEECH_TEST_AUDIO"]).read_bytes(), "audio/wav"))
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["recording"]["status"], "ready", response.content)
            self.assertIn("прототип", response.json()["recording"]["transcript"].lower())
            self.assertEqual(FileBlob.objects.count(), 0)
        finally:
            model_ready.cache_clear()
