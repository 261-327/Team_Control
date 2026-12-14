"""Archived HTML handlers must not expose a second authentication/write surface."""

from django.test import Client, TestCase, override_settings
from django.urls import NoReverseMatch, Resolver404, resolve, reverse

from .models import Board, Column, Membership, Project, Task, WorkspaceUser


@override_settings(ROOT_URLCONF="config.urls")
class LegacyRetirementTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = WorkspaceUser.objects.create_user("retired-owner", "owner@example.test")
        cls.outsider = WorkspaceUser.objects.create_user("retired-outsider", "outsider@example.test")
        cls.project = Project.objects.create(name="Private project", owner=cls.owner)
        cls.board = Board.objects.create(project=cls.project, name="Board")
        cls.column = Column.objects.create(board=cls.board, name="Todo", workflow_status="todo")
        cls.task = Task.objects.create(column=cls.column, title="Must remain", creator=cls.owner)

    def paths(self):
        p, b, c, t, u = self.project.pk, self.board.pk, self.column.pk, self.task.pk, self.outsider.pk
        return [
            "/legacy", "/legacy/", "/legacy/profile/", "/legacy/projects/",
            "/legacy/register/", "/legacy/register-verify/", "/legacy/login-request/",
            "/legacy/login-verify/", "/legacy/logout/", "/legacy/projects/new/",
            "/legacy/projects/search/", f"/legacy/projects/{p}/",
            f"/legacy/projects/{p}/join/", f"/legacy/projects/{p}/leave/",
            f"/legacy/projects/{p}/delete/", f"/legacy/projects/{p}/members/{u}/remove/",
            f"/legacy/projects/{p}/tasks/new/", f"/legacy/projects/{p}/tasks/{t}/edit/",
            f"/legacy/projects/{p}/tasks/{t}/move/", f"/legacy/projects/{p}/tasks/{t}/delete/",
            f"/legacy/projects/{p}/boards/{b}/columns/new/",
            f"/legacy/projects/{p}/columns/{c}/limit/",
            f"/legacy/projects/{p}/columns/{c}/edit/",
            f"/legacy/projects/{p}/columns/{c}/delete/",
            "/legacy/profile/colleagues/request/", f"/legacy/profile/colleagues/{u}/",
            f"/legacy/profile/colleagues/{u}/invite/",
            "/legacy/profile/colleagues/1/respond/", "/legacy/profile/invitations/1/",
        ]

    def test_retired_urls_do_not_resolve_or_redirect_into_next(self):
        for path in self.paths():
            with self.subTest(path=path), self.assertRaises(Resolver404):
                resolve(path)
        for name in ["home", "profile", "login_request", "register", "projects_list"]:
            with self.subTest(name=name), self.assertRaises(NoReverseMatch):
                reverse(name)

    def test_all_methods_are_closed_for_anonymous_owner_and_outsider(self):
        for user in [None, self.owner, self.outsider]:
            client = Client(enforce_csrf_checks=True)
            if user:
                client.force_login(user)
            for path in self.paths():
                for method in ["get", "post", "put", "patch", "delete", "head", "options"]:
                    with self.subTest(user=user, path=path, method=method):
                        response = getattr(client, method)(path)
                        self.assertEqual(response.status_code, 404)
                        self.assertNotIn("Location", response)
        self.assertTrue(Project.objects.filter(pk=self.project.pk, owner=self.owner).exists())
        self.assertTrue(Task.objects.filter(pk=self.task.pk, title="Must remain").exists())
        self.assertFalse(Membership.objects.filter(project=self.project, user=self.outsider).exists())

    def test_unprefixed_archived_commands_do_not_mutate_data(self):
        self.client.force_login(self.owner)
        before = (Project.objects.count(), Task.objects.count(), Membership.objects.count())
        for path in self.paths():
            original = path.removeprefix("/legacy") or "/"
            with self.subTest(path=original):
                response = self.client.post(original, {"title": "Unexpected", "role": "designer"})
                self.assertEqual(response.status_code, 405)
        self.assertEqual(before, (Project.objects.count(), Task.objects.count(), Membership.objects.count()))

    def test_active_api_admin_and_frontend_entrypoints_remain_available(self):
        self.client.force_login(self.owner)
        self.assertEqual(self.client.get("/api/bootstrap/").json()["sessionId"], str(self.owner.pk))
        self.assertEqual(self.client.get("/api/livez/").json(), {"status": "ok"})
        self.assertEqual(self.client.get("/admin/login/").status_code, 200)
        self.assertEqual(self.client.get("/projects/").status_code, 302)
        self.assertEqual(self.client.get("/my-tasks").status_code, 302)
        self.assertEqual(self.client.get("/api/not-an-endpoint/").status_code, 404)
