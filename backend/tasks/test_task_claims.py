import json
from datetime import timedelta
from django.test import TestCase, Client, override_settings
from django.utils import timezone
from .models import WorkspaceUser, Project, Membership, Board, Column, Task, TaskTransferRequest, TaskEvent

@override_settings(ROOT_URLCONF='config.urls')
class TaskClaimTests(TestCase):
    def setUp(self):
        self.owner=WorkspaceUser.objects.create_user('owner','owner@example.test')
        self.requester=WorkspaceUser.objects.create_user('requester','requester@example.test')
        self.assignee=WorkspaceUser.objects.create_user('assignee','assignee@example.test')
        self.second=WorkspaceUser.objects.create_user('second','second@example.test')
        self.teacher=WorkspaceUser.objects.create_user('teacher','teacher@example.test',account_type='teacher')
        self.project=Project.objects.create(name='Project',owner=self.owner)
        for user in [self.requester,self.assignee,self.second,self.teacher]:
            Membership.objects.create(user=user,project=self.project,is_confirmed=True,role='other',custom_role='Demo',access_role='teacher' if user==self.teacher else 'member')
        board=Board.objects.create(project=self.project,name='Board')
        self.todo=Column.objects.create(board=board,name='Todo',workflow_status='todo')
        self.task=Task.objects.create(column=self.todo,title='Task')
        self.client.force_login(self.requester)
    def post(self,path,data=None):
        return self.client.post(f'/api/tasks/{self.task.pk}/'+path+'/',json.dumps(data or {}),content_type='application/json')
    def ask(self):
        self.task.assignees.set([self.assignee,self.second])
        response=self.post('transfer-requests',{'recipientId':str(self.assignee.pk)})
        self.assertEqual(response.status_code,200,response.content)
        return TaskTransferRequest.objects.get()
    def test_claim_and_status_rights(self):
        self.assertEqual(self.post('claim').status_code,200)
        self.assertEqual(self.post('claim').status_code,200)
        self.assertEqual(TaskEvent.objects.count(),1)
        self.assertEqual(self.post('move',{'status':'in_progress'}).status_code,200)
        self.assertEqual(self.post('move',{'status':'in_review'}).status_code,200)
        self.assertEqual(self.post('move',{'status':'done'}).status_code,403)
        self.client.force_login(self.second)
        self.assertEqual(self.post('claim').status_code,409)
    def test_transfer_preserves_other_assignees_status_and_retry(self):
        row=self.ask()
        self.assertEqual(self.post('transfer-requests',{'recipientId':str(self.assignee.pk)}).status_code,200)
        self.assertEqual(TaskTransferRequest.objects.count(),1)
        self.assertEqual(set(self.task.assignees.all()),{self.assignee,self.second})
        self.client.force_login(self.second)
        self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'accept'}).status_code,403)
        self.client.force_login(self.assignee)
        notices=self.client.get('/api/notifications/').json()['notifications']
        self.assertTrue(any(item['kind']=='task_transfer' for item in notices))
        for _ in range(2):self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'accept'}).status_code,200)
        self.assertEqual(set(self.task.assignees.all()),{self.requester,self.second})
        self.task.refresh_from_db();self.assertEqual(self.task.column,self.todo)
        self.assertEqual(TaskEvent.objects.count(),1)
    def test_stale_assignment_and_expired_request(self):
        row=self.ask();self.task.assignees.remove(self.second)
        self.client.force_login(self.assignee)
        self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'accept'}).status_code,409)
        self.task.assignees.add(self.second)
        row.expires_at=timezone.now()-timedelta(seconds=1);row.save()
        self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'accept'}).status_code,409)
    def test_removed_requester_teacher_and_inaccessible_project(self):
        row=self.ask();Membership.objects.filter(user=self.requester,project=self.project).delete()
        self.client.force_login(self.assignee)
        self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'accept'}).status_code,404)
        self.client.force_login(self.teacher)
        self.assertEqual(self.post('claim').status_code,404)
        self.client.force_login(self.requester)
        self.assertEqual(self.post('claim').status_code,404)
        self.assertEqual(self.client.get(f'/api/tasks/{self.task.pk}/transfer-requests/').status_code,404)
    def test_decline_cancel_and_occupied_task(self):
        row=self.ask()
        self.assertEqual(self.post('claim').status_code,409)
        self.client.force_login(self.assignee)
        self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'decline'}).status_code,200)
        self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'accept'}).status_code,409)
        self.client.force_login(self.requester)
        self.post('transfer-requests',{'recipientId':str(self.assignee.pk)})
        pending=TaskTransferRequest.objects.get(status='pending')
        self.assertEqual(self.post(f'transfer-requests/{pending.pk}/respond',{'action':'cancel'}).status_code,200)
        self.assertEqual(set(self.task.assignees.all()),{self.assignee,self.second})
    def test_completed_task_and_csrf(self):
        self.todo.is_completed=True;self.todo.save()
        self.assertEqual(self.post('claim').status_code,409)
        self.assertEqual(Client().post(f'/api/tasks/{self.task.pk}/claim/',{},content_type='application/json').status_code,401)
        c=Client(enforce_csrf_checks=True);c.force_login(self.requester)
        self.assertEqual(c.post(f'/api/tasks/{self.task.pk}/claim/',{},content_type='application/json').status_code,403)
    def test_only_first_claimant_wins_and_new_assignment_controls_status(self):
        self.assertEqual(self.post('claim').status_code,200)
        self.client.force_login(self.second)
        self.assertEqual(self.post('claim').status_code,409)
        self.assertEqual(list(self.task.assignees.values_list('pk',flat=True)),[self.requester.pk])
        self.assertEqual(self.post('move',{'status':'in_progress'}).status_code,403)
    def test_transfer_changes_status_rights_and_cancels_other_requests(self):
        row=self.ask()
        self.client.force_login(self.assignee)
        self.assertEqual(self.post(f'transfer-requests/{row.pk}/respond',{'action':'accept'}).status_code,200)
        self.assertEqual(self.post('move',{'status':'in_progress'}).status_code,403)
        self.client.force_login(self.requester)
        self.assertEqual(self.post('move',{'status':'in_progress'}).status_code,200)
