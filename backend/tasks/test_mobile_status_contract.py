import json
from django.test import TestCase, override_settings
from .models import WorkspaceUser, Membership, Project, Board, Column, Task

@override_settings(ROOT_URLCONF='config.urls')
class MobileStatusContractTests(TestCase):
    def test_mobile_profession_and_multiple_assignees_follow_same_transitions(self):
        owner=WorkspaceUser.objects.create_user('owner','owner@example.test')
        project=Project.objects.create(owner=owner,name='Mobile demo')
        board=Board.objects.create(project=project,name='Board')
        cols={key:Column.objects.create(board=board,name=key,workflow_status=key) for key in ['todo','in_progress','in_review','done']}
        for specialization in ['android','ios','backend','frontend']:
            with self.subTest(specialization=specialization):
                user=WorkspaceUser.objects.create_user(specialization,specialization+'@example.test')
                Membership.objects.create(user=user,project=project,is_confirmed=True,role='developer',developer_specialization=specialization)
                task=Task.objects.create(column=cols['todo'],title='Task')
                task.assignees.add(owner,user)
                self.client.force_login(user)
                def move(status):return self.client.post(f'/api/tasks/{task.pk}/move/',json.dumps({'status':status}),content_type='application/json')
                self.assertEqual(move('in_review').status_code,403)
                self.assertEqual(move('in_progress').status_code,200)
                self.assertEqual(move('in_review').status_code,200)
                self.assertEqual(move('done').status_code,403)
