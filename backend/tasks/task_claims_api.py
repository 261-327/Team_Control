"""Project-scoped self assignment and consensual replacement of one assignee."""
from datetime import timedelta
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.db.models import Q
from django.utils import timezone
from .api import endpoint, APIError, project_for, task_assignee, identifier, log_event, require_rate
from .models import Task, TaskTransferRequest
from .serializers import snapshot


def locked_task(user, task_id):
    task = get_object_or_404(Task.objects.select_related('column__board'), pk=task_id)
    project = project_for(user, task.column.board.project_id, lock=True)
    task = Task.objects.select_for_update().select_related('column__board').get(pk=task_id)
    return task, project


def eligible(user, project):
    return task_assignee(project, user.pk)


def active(task):
    if task.column.is_completed or task.column.workflow_status in ('done', 'in_review'):
        raise APIError('Задачу на проверке или завершённую задачу передать нельзя.', 'conflict', 409)


def current_ids(task):
    return sorted(task.assignees.values_list('pk', flat=True))


def visible_requests(user, task):
    rows = TaskTransferRequest.objects.filter(task=task).filter(Q(requester=user) | Q(recipient=user)).select_related('requester','recipient').order_by('-pk')[:50]
    return [{'id': str(row.pk), 'requesterId': str(row.requester_id), 'requesterName': row.requester.get_full_name() or row.requester.username,
             'recipientId': str(row.recipient_id), 'recipientName': row.recipient.get_full_name() or row.recipient.username,
             'status': row.status, 'expiresAt': row.expires_at.isoformat()} for row in rows]


@endpoint(('POST',))
def claim(request, task_id):
    with transaction.atomic():
        task, project = locked_task(request.user, task_id)
        eligible(request.user, project)
        active(task)
        ids = current_ids(task)
        if ids == [request.user.pk]:
            return {'snapshot': snapshot(request)}
        if ids:
            raise APIError('Задача уже назначена. Отправьте запрос исполнителю.', 'conflict', 409)
        task.assignees.add(request.user)
        task.save(update_fields=['updated_at'])
        TaskTransferRequest.objects.filter(task=task,status='pending').update(status='cancelled')
        log_event(task, request.user, 'Взял задачу на себя.')
    return {'snapshot': snapshot(request)}


@endpoint(('GET','POST'))
def requests(request, task_id):
    if request.method == 'GET':
        task = get_object_or_404(Task.objects.select_related('column__board'),pk=task_id)
        project_for(request.user, task.column.board.project_id)
        return {'requests': visible_requests(request.user, task)}
    require_rate('task-transfer', (request.user.pk,), 30, 3600, 'Слишком много запросов. Попробуйте позже.')
    with transaction.atomic():
        task, project = locked_task(request.user, task_id)
        eligible(request.user,project)
        active(task)
        ids = current_ids(task)
        recipient = identifier(request.data.get('recipientId'))
        if request.user.pk in ids or recipient not in ids or recipient == request.user.pk:
            raise APIError('Выберите текущего исполнителя чужой задачи.', 'conflict', 409)
        task_assignee(project,recipient)
        TaskTransferRequest.objects.filter(task=task,status='pending',expires_at__lte=timezone.now()).update(status='cancelled')
        row, created = TaskTransferRequest.objects.get_or_create(task=task,requester=request.user,recipient_id=recipient,status='pending',defaults={'assignee_ids':ids,'expires_at':timezone.now()+timedelta(days=7)})
        if not created and row.assignee_ids != ids:
            row.assignee_ids=ids;row.expires_at=timezone.now()+timedelta(days=7);row.save(update_fields=['assignee_ids','expires_at'])
    return {'requests': visible_requests(request.user,task)}


@endpoint(('POST',))
def respond(request, task_id, request_id):
    action = request.data.get('action')
    if action not in ('accept','decline','cancel'):
        raise APIError('Выберите действие.')
    with transaction.atomic():
        task, project = locked_task(request.user,task_id)
        row = get_object_or_404(TaskTransferRequest.objects.select_for_update(),pk=request_id,task=task)
        authorized = row.requester_id == request.user.pk if action == 'cancel' else row.recipient_id == request.user.pk
        if not authorized:
            raise APIError('Запрос недоступен.', 'forbidden', 403)
        target = {'accept':'accepted','decline':'declined','cancel':'cancelled'}[action]
        if row.status == target:
            return {'requests':visible_requests(request.user,task),'snapshot':snapshot(request)}
        if row.status != 'pending':
            raise APIError('Запрос уже обработан.', 'conflict',409)
        if action == 'accept':
            active(task)
            eligible(request.user,project)
            task_assignee(project,row.requester_id)
            ids=current_ids(task)
            if row.expires_at <= timezone.now() or ids != row.assignee_ids or row.requester_id in ids:
                raise APIError('Назначения изменились или срок запроса истёк. Нужен новый запрос.', 'conflict',409)
            task.assignees.remove(row.recipient_id)
            task.assignees.add(row.requester_id)
            task.save(update_fields=['updated_at'])
            log_event(task,request.user,f'Передал своё назначение пользователю #{row.requester_id} по запросу.')
            TaskTransferRequest.objects.filter(task=task,status='pending').exclude(pk=row.pk).update(status='cancelled')
        row.status=target;row.save(update_fields=['status'])
    return {'requests':visible_requests(request.user,task),'snapshot':snapshot(request)}
