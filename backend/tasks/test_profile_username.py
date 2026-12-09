import re

from django.core import mail
from django.db import IntegrityError, transaction
from django.test import Client, TestCase, override_settings

from .models import ColleagueConnection, WorkspaceUser


@override_settings(ROOT_URLCONF="config.urls")
class ProfileUsernameTests(TestCase):
    password = "Backend-username-test-789!"

    @classmethod
    def setUpTestData(cls):
        cls.user = WorkspaceUser.objects.create_user(
            "OriginalName", "owner@example.test", cls.password
        )
        cls.peer = WorkspaceUser.objects.create_user("OtherName", "peer@example.test")

    def setUp(self):
        self.client.force_login(self.user)

    def rename(self, username, client=None):
        return (client or self.client).patch(
            "/api/profile/username/", {"username": username}, content_type="application/json"
        )

    def test_updates_current_account_and_preserves_colleagues(self):
        low, high = sorted((self.user.pk, self.peer.pk))
        link = ColleagueConnection.objects.create(
            user_low_id=low, user_high_id=high, requested_by=self.peer, status="accepted"
        )

        response = self.rename(" @Fresh_Name ")
        self.assertEqual(response.status_code, 200, response.content)
        self.user.refresh_from_db()
        self.assertEqual(self.user.username, "fresh_name")
        self.assertEqual(response.json()["snapshot"]["sessionId"], str(self.user.pk))
        bootstrap = self.client.get("/api/bootstrap/").json()
        self.assertEqual(bootstrap["sessionId"], str(self.user.pk))
        self.assertIn("fresh_name", [user["username"] for user in bootstrap["users"]])

        self.client.force_login(self.peer)
        old = self.client.post(
            "/api/colleagues/", {"username": "OriginalName"}, content_type="application/json"
        )
        self.assertEqual(old.status_code, 400)
        response = self.client.post(
            "/api/colleagues/", {"username": "@FRESH_NAME"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["colleagues"][0]["id"], link.pk)
        self.assertEqual(response.json()["colleagues"][0]["username"], "fresh_name")

    def test_new_nick_and_email_can_log_in(self):
        self.assertEqual(self.rename("fresh_name").status_code, 200)
        login = "/api/auth/login/"
        anonymous = Client()
        for username, expected in (
            ("OriginalName", 400),
            ("@FRESH_NAME", 200),
            (self.user.email, 200),
        ):
            with self.subTest(username=username):
                response = anonymous.post(
                    login, {"username": username, "password": self.password},
                    content_type="application/json",
                )
                self.assertEqual(response.status_code, expected, response.content)
        code = re.search(r"\b\d{6}\b", mail.outbox[-1].body)[0]
        response = anonymous.post(
            "/api/auth/verify/", {"code": code}, content_type="application/json"
        )
        self.assertEqual(response.json()["sessionId"], str(self.user.pk))

    def test_rejects_invalid_and_taken_names(self):
        WorkspaceUser.objects.create_user("@OldHandle")
        for name, expected, error in (
            ("@OTHERNAME", 409, "username_taken"),
            ("oldhandle", 409, "username_taken"),
            ("name@example.test", 400, "invalid_username"),
            ("some name", 400, "invalid_username"),
            ("никнейм", 400, "invalid_username"),
            ("four", 400, "invalid_username"),
            ("1name", 400, "invalid_username"),
        ):
            with self.subTest(name=name):
                response = self.rename(name)
                self.assertEqual(response.status_code, expected, response.content)
                self.assertEqual(response.json()["error"]["code"], error)
        self.user.refresh_from_db()
        self.assertEqual(self.user.username, "OriginalName")
        self.assertEqual(self.rename("@ORIGINALNAME").status_code, 200)

    def test_database_rejects_duplicate_independent_of_request(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            WorkspaceUser.objects.filter(pk=self.user.pk).update(username="othername")
        with self.assertRaises(IntegrityError), transaction.atomic():
            WorkspaceUser.objects.create_user("OTHERNAME")

    def test_requires_authentication_and_csrf(self):
        self.assertEqual(self.rename("fresh_name", Client()).status_code, 401)
        protected = Client(enforce_csrf_checks=True)
        protected.force_login(self.user)
        self.assertEqual(self.rename("fresh_name", protected).status_code, 403)
