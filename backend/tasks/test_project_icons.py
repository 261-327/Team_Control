from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from .models import Membership, Project, WorkspaceUser


@override_settings(ROOT_URLCONF="config.urls")
class ProjectIconTests(TestCase):
    def setUp(self):
        owner = WorkspaceUser.objects.create_user("icon-owner")
        self.member = WorkspaceUser.objects.create_user("icon-member")
        self.project = Project.objects.create(name="Icons", owner=owner)
        Membership.objects.create(project=self.project, user=self.member, is_confirmed=True)
        self.client.force_login(self.member)

    def test_member_cannot_change_project_icon(self):
        response = self.client.post(f"/api/projects/{self.project.pk}/icon/", {"symbol": "chart"})
        self.assertEqual(response.status_code, 403)
        self.project.refresh_from_db()
        self.assertEqual(self.project.symbol, "projects")

    def test_invalid_upload_preserves_avatar(self):
        self.member.avatar = "existing thumbnail"
        self.member.save(update_fields=["avatar"])
        upload = SimpleUploadedFile("avatar.png", b"invalid", content_type="image/png")
        response = self.client.post("/api/profile/avatar/", {"file": upload})
        self.assertEqual(response.status_code, 400)
        self.member.refresh_from_db()
        self.assertEqual(self.member.avatar, "existing thumbnail")
