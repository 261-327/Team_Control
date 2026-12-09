import base64
from io import BytesIO
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from PIL import Image

from .models import WorkspaceUser


@override_settings(ROOT_URLCONF="config.urls")
class ProfileAvatarTests(TestCase):
    def setUp(self):
        self.owner = WorkspaceUser.objects.create_user("avatar-owner", "owner@example.test")
        self.other = WorkspaceUser.objects.create_user("avatar-other", "other@example.test")
        self.client.force_login(self.owner)

    def image(self, fmt="PNG", size=(300, 180)):
        output = BytesIO()
        Image.new("RGB", size, (30, 120, 200)).save(output, fmt)
        # Deliberately misleading MIME: decoded content, not the supplied MIME, is authoritative.
        return SimpleUploadedFile("portrait.dat", output.getvalue(), content_type="text/plain")

    def avatar_in(self, snapshot, user):
        return next(row["avatar"] for row in snapshot["users"] if row["id"] == str(user.pk))

    def test_formats_persist_normalized_pixels_in_database_without_file_storage(self):
        with patch("django.core.files.storage.default_storage.save", side_effect=AssertionError("No file storage")):
            for fmt in ("JPEG", "PNG", "WEBP"):
                with self.subTest(fmt=fmt):
                    response = self.client.post("/api/profile/avatar/", {"file": self.image(fmt), "userId": str(self.other.pk)})
                    self.assertEqual(response.status_code, 200, response.content)
                    self.owner.refresh_from_db()
                    self.other.refresh_from_db()
                    self.assertEqual(self.other.avatar, "")
                    self.assertEqual(self.avatar_in(response.json()["snapshot"], self.owner), self.owner.avatar)
                    raw = base64.b64decode(self.owner.avatar.removeprefix("data:image/webp;base64,"), validate=True)
                    with Image.open(BytesIO(raw)) as image:
                        self.assertEqual(image.format, "WEBP")
                        self.assertEqual(image.size, (128, 128))
                        self.assertNotIn("exif", image.info)
                    # New HTTP client, same DB: this cannot be a local browser-only preview.
                    fresh = Client()
                    fresh.force_login(self.owner)
                    self.assertEqual(self.avatar_in(fresh.get("/api/bootstrap/").json(), self.owner), self.owner.avatar)

    def test_invalid_and_oversized_upload_preserve_previous_avatar(self):
        self.client.post("/api/profile/avatar/", {"file": self.image()})
        self.owner.refresh_from_db()
        previous = self.owner.avatar
        for raw, status in [(b"<svg onload='alert(1)'></svg>", 400), (b"", 400), (b"x" * (3 * 1024 * 1024 + 1), 413)]:
            with self.subTest(size=len(raw)):
                response = self.client.post("/api/profile/avatar/", {"file": SimpleUploadedFile("avatar.png", raw, content_type="image/png")})
                self.assertEqual(response.status_code, status, response.content)
                self.owner.refresh_from_db()
                self.assertEqual(self.owner.avatar, previous)

    def test_pixel_limit_and_corrupt_images_are_rejected(self):
        for upload in (self.image(size=(5000, 4001)), SimpleUploadedFile("broken.png", b"\x89PNG\r\n\x1a\ntruncated")):
            response = self.client.post("/api/profile/avatar/", {"file": upload})
            self.assertEqual(response.status_code, 400, response.content)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.avatar, "")

    def test_delete_is_idempotent_and_affects_only_current_user(self):
        self.client.post("/api/profile/avatar/", {"file": self.image()})
        self.client.force_login(self.other)
        self.client.post("/api/profile/avatar/", {"file": self.image()})
        self.other.refresh_from_db()
        other_avatar = self.other.avatar
        self.client.force_login(self.owner)
        for _ in range(2):
            response = self.client.delete("/api/profile/avatar/")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(self.avatar_in(response.json()["snapshot"], self.owner), "")
        self.owner.refresh_from_db()
        self.other.refresh_from_db()
        self.assertEqual(self.owner.avatar, "")
        self.assertEqual(self.other.avatar, other_avatar)

    def test_anonymous_requests_require_login(self):
        self.client.logout()
        self.assertEqual(self.client.post("/api/profile/avatar/", {"file": self.image()}).status_code, 401)
        self.assertEqual(self.client.delete("/api/profile/avatar/").status_code, 401)

    def test_mutations_require_csrf(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.owner)
        self.assertEqual(client.post("/api/profile/avatar/", {"file": self.image()}).status_code, 403)
        self.assertEqual(client.delete("/api/profile/avatar/").status_code, 403)

    def test_invalid_json_cannot_bypass_image_validation(self):
        response = self.client.post("/api/profile/avatar/", '{"avatar":"data:image/svg+xml;base64,xxx"}', content_type="application/json")
        self.assertEqual(response.status_code, 400)
        self.owner.refresh_from_db()
        self.assertEqual(self.owner.avatar, "")
