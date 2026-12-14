"""Shared form, model, administration and migration checks after HTML retirement."""

import json

from django.core import mail
from django.test import TestCase, TransactionTestCase, override_settings

from .models import Membership, WorkspaceUser

@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', EMAIL_HOST='test')
class UniqueRegistrationEmailTests(TestCase):
    def test_existing_email_case_and_spaces_are_rejected(self):
        WorkspaceUser.objects.create_user(username='existing', email='Person@Example.com')
        for email in ['person@example.com', 'PERSON@EXAMPLE.COM', ' person@example.com ']:
            with self.subTest(email=email):
                from .forms import WorkspaceUserCreationForm
                form = WorkspaceUserCreationForm({
                    'username': 'another', 'email': email,
                    'password1': 'Strong-pass-123', 'password2': 'Strong-pass-123'})
                self.assertFalse(form.is_valid())
                self.assertIn('Эта почта уже зарегистрирована.', form.errors['email'][0])
                self.assertFalse(WorkspaceUser.objects.filter(username='another').exists())
        self.assertEqual(len(mail.outbox), 0)

    def test_unconfirmed_account_also_reserves_email(self):
        WorkspaceUser.objects.create_user(username='pending', email='pending@example.com', is_active=False)
        from .forms import WorkspaceUserCreationForm
        form = WorkspaceUserCreationForm({'username': 'another', 'email': 'pending@example.com',
            'role': 'developer', 'developer_specialization': 'backend', 'password1': 'Strong-pass-123', 'password2': 'Strong-pass-123'})
        self.assertFalse(form.is_valid())
        self.assertIn('email', form.errors)

    def test_database_rejects_duplicate_even_outside_registration(self):
        from django.db import IntegrityError, transaction
        WorkspaceUser.objects.create_user(username='first', email='person@example.com')
        with self.assertRaises(IntegrityError), transaction.atomic():
            WorkspaceUser.objects.create_user(username='second', email=' PERSON@EXAMPLE.COM ')


class MembershipRoleFormTests(TestCase):
    def setUp(self):
        from .models import Project
        self.user=WorkspaceUser.objects.create_user(username='roleuser',email='role@example.com')
        self.project=Project.objects.create(name='Role project',owner=self.user)

    def form(self, role, **extra):
        from .forms import MembershipRoleForm
        return MembershipRoleForm({'role':role,**extra},instance=Membership(user=self.user,project=self.project))

    def test_developer_direction_and_custom_role_validation(self):
        self.assertFalse(self.form('developer').is_valid())
        self.assertTrue(self.form('developer',developer_specialization='Game development').is_valid())
        for value in ['backend','frontend','ios','android']:
            form=self.form('developer',developer_specialization=value,custom_role='ignored')
            self.assertTrue(form.is_valid(),form.errors)
            membership=form.save(commit=False)
            self.assertEqual(membership.developer_specialization,value)
            self.assertEqual(membership.custom_role,'')
        self.assertFalse(self.form('other',custom_role=' ').is_valid())
        form=self.form('other',custom_role='Менеджер',developer_specialization='backend')
        self.assertTrue(form.is_valid(),form.errors)
        membership=form.save()
        membership.refresh_from_db()
        self.assertEqual(membership.role_description,'Менеджер')
        self.assertEqual(membership.developer_specialization,'')

    def test_roles_are_not_account_fields(self):
        from .forms import WorkspaceUserCreationForm, MembershipRoleForm
        self.assertNotIn('role',WorkspaceUserCreationForm().fields)
        self.assertNotIn('role',[field.name for field in WorkspaceUser._meta.fields])
        self.assertEqual([label for key,label in MembershipRoleForm().fields['role'].choices if key],
            ['Разработчик','Дизайнер','Аналитик','Безопасник','Тестировщик','Другое'])


class MembershipModelAndAdminTests(TestCase):
    def setUp(self):
        from .models import Project
        self.owner=WorkspaceUser.objects.create_user(username='teamsowner',email='teamsowner@example.com')
        self.user=WorkspaceUser.objects.create_user(username='twoteams',email='twoteams@example.com')
        self.first=Project.objects.create(name='Backend Team',owner=self.owner)
        self.second=Project.objects.create(name='Design Team',owner=self.owner)

    def test_one_user_two_projects_independent_roles_and_unique_pair(self):
        from django.db import IntegrityError, transaction
        first=Membership.objects.create(user=self.user,project=self.first,role='developer',developer_specialization='backend',is_confirmed=True)
        second=Membership.objects.create(user=self.user,project=self.second,role='designer',is_confirmed=True)
        self.assertEqual(self.user.memberships.count(),2)
        self.assertEqual(first.role_description,'Разработчик — Бекенд')
        self.assertEqual(second.role_description,'Дизайнер')
        with self.assertRaises(IntegrityError),transaction.atomic():
            Membership.objects.create(user=self.user,project=self.first,role='tester')
        second.role='analyst'; second.save()
        first.refresh_from_db(); self.assertEqual(first.role,'developer')
        self.client.force_login(self.user)
        names = {project['name'] for project in self.client.get('/api/bootstrap/').json()['projects']}
        self.assertEqual(names, {'Backend Team', 'Design Team'})

    def test_admin_can_inspect_both_teams_and_the_same_user(self):
        Membership.objects.create(user=self.user,project=self.first,role='designer',is_confirmed=True)
        Membership.objects.create(user=self.user,project=self.second,role='analyst',is_confirmed=True)
        admin=WorkspaceUser.objects.create_superuser(username='membershipadmin',email='membershipadmin@example.com',password='Strong-pass-123')
        self.client.force_login(admin)
        for project,role in [(self.first,'designer'),(self.second,'analyst')]:
            response=self.client.get(f'/admin/tasks/project/{project.pk}/change/')
            self.assertEqual(response.status_code,200)
            self.assertContains(response,'twoteams')
            self.assertContains(response,'memberships-0-role')
        response=self.client.get('/admin/tasks/membership/')
        self.assertContains(response,'Backend Team'); self.assertContains(response,'Design Team')
        self.assertEqual(self.client.get(f'/admin/tasks/workspaceuser/{self.user.pk}/change/').status_code,200)

    def test_invitation_collects_role_without_changing_other_team(self):
        from .models import ProjectInvitation
        Membership.objects.create(user=self.user, project=self.first, role='designer', is_confirmed=True)
        self.client.force_login(self.user)
        self.assertEqual(self.client.post(f'/api/projects/{self.second.pk}/join/', json.dumps({'role': {'profession': 'developer', 'specialization': 'ios', 'customRole': ''}}), content_type='application/json').status_code, 403)
        self.assertFalse(Membership.objects.filter(project=self.second, user=self.user).exists())
        invitation = ProjectInvitation.objects.create(project=self.second, sender=self.second.owner, recipient=self.user)
        response = self.client.post(f'/api/notifications/legacy_project/{invitation.pk}/respond/', json.dumps({'action': 'accept', 'role': {'profession': 'developer', 'specialization': 'ios', 'customRole': ''}}), content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(Membership.objects.get(project=self.first, user=self.user).role, 'designer')
        self.assertEqual(Membership.objects.get(project=self.second, user=self.user).developer_specialization, 'ios')


class ExplicitMembershipMigrationTests(TransactionTestCase):
    def test_migrates_legacy_roles_and_confirmations_without_duplicate_owner(self):
        from django.db import connection
        from django.db.migrations.executor import MigrationExecutor
        before=[('tasks','0008_confirmed_project_members')]
        after=[('tasks','0009_explicit_membership')]
        executor=MigrationExecutor(connection)
        executor.migrate(before)
        try:
            apps=executor.loader.project_state(before).apps
            User=apps.get_model('tasks','WorkspaceUser'); Project=apps.get_model('tasks','Project')
            owner=User.objects.create(username='oldowner',email='oldowner@example.com',role='developer',developer_specialization='backend')
            other=User.objects.create(username='oldmember',email='oldmember@example.com',role='other',custom_role='Researcher')
            for name in ['Legacy A','Legacy B']:
                project=Project.objects.create(name=name,owner=owner)
                project.members.add(owner,other)
                project.confirmed_members.add(owner)
            executor=MigrationExecutor(connection); executor.migrate(after)
            apps=executor.loader.project_state(after).apps
            Membership=apps.get_model('tasks','Membership')
            self.assertEqual(Membership.objects.count(),4)
            self.assertEqual(Membership.objects.filter(user_id=owner.pk,is_confirmed=True,developer_specialization='backend').count(),2)
            self.assertEqual(Membership.objects.filter(user_id=other.pk,is_confirmed=False,custom_role='Researcher').count(),2)
            self.assertNotIn('role',[f.name for f in apps.get_model('tasks','WorkspaceUser')._meta.fields])
        finally:
            MigrationExecutor(connection).migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())

