from django.db import models, transaction
from django.db.models.signals import pre_delete
from django.dispatch import receiver
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator, MaxValueValidator
from django.db.models.functions import Lower, Trim
from django.contrib.auth.models import AbstractUser
from django.utils import timezone
from datetime import timedelta
import secrets
import uuid
from django.contrib.auth.hashers import make_password, check_password


class WorkspaceUser(AbstractUser):
    """Кастомная модель пользователя с OTP-авторизацией"""

    registration_pending = models.BooleanField(default=False, editable=False)
    account_type = models.CharField(
        max_length=16,
        choices=[("student", "Студент"), ("teacher", "Преподаватель"), ("staff", "Координатор")],
        default="student",
    )
    avatar = models.TextField(blank=True)
    bio = models.TextField(max_length=500, blank=True, verbose_name="О себе")

    # Поля для одноразового кода
    otp_attempts = models.PositiveSmallIntegerField(default=0)
    otp_code = models.CharField(
        max_length=128, blank=True, null=True, verbose_name="Одноразовый код"
    )
    otp_expiry = models.DateTimeField(blank=True, null=True, verbose_name="Время действия кода")

    groups = models.ManyToManyField(
        "auth.Group", related_name="workspace_user_groups", blank=True, verbose_name="Группы"
    )
    user_permissions = models.ManyToManyField(
        "auth.Permission",
        related_name="workspace_user_permissions",
        blank=True,
        verbose_name="Права доступа",
    )

    class Meta:
        app_label = "tasks"
        constraints = [
            models.UniqueConstraint(
                Lower("username"),
                name="workspaceuser_unique_username_ci",
                violation_error_message="Этот никнейм уже занят.",
            ),
            models.UniqueConstraint(
                Lower(Trim("email")),
                condition=~models.Q(email=""),
                name="workspaceuser_unique_email_ci",
                violation_error_message="Эта почта уже зарегистрирована.",
            ),
        ]

    def generate_otp(self):
        """Генерирует 6-значный код, действующий 5 минут"""
        code = f"{secrets.randbelow(1000000):06d}"
        self.otp_code = make_password(code)
        self.otp_attempts = 0
        self.otp_expiry = timezone.now() + timedelta(minutes=5)
        self.save()
        return code

    @property
    def otp_resend_at(self):
        # Codes live for five minutes; sending again is allowed after one minute.
        return self.otp_expiry - timedelta(minutes=4) if self.otp_expiry else None

    def is_otp_valid(self, code):
        """Проверяет корректность и срок действия кода"""
        if (
            self.otp_code
            and len(code) == 6
            and code.isascii()
            and code.isdigit()
            and check_password(code, self.otp_code)
            and self.otp_expiry
            and timezone.now() < self.otp_expiry
        ):
            return True
        return False

    def __str__(self):
        return self.username


class Project(models.Model):
    symbol = models.CharField(max_length=20, default="projects")
    icon_image = models.TextField(blank=True)
    name = models.CharField(max_length=255, verbose_name="Название проекта")
    description = models.TextField(blank=True, verbose_name="Описание")
    created_at = models.DateTimeField(auto_now_add=True)
    owner = models.ForeignKey(
        WorkspaceUser,
        on_delete=models.CASCADE,
        related_name="owned_projects",
        verbose_name="Владелец",
    )

    members = models.ManyToManyField(
        WorkspaceUser,
        through="Membership",
        related_name="joined_projects",
        blank=True,
        verbose_name="Участники",
    )

    class Meta:
        app_label = "tasks"

    def __str__(self):
        return self.name


class Membership(models.Model):
    """A user's role and participation belong to one specific project."""

    user = models.ForeignKey(
        WorkspaceUser,
        on_delete=models.CASCADE,
        related_name="memberships",
        verbose_name="Пользователь",
    )
    project = models.ForeignKey(
        Project, on_delete=models.CASCADE, related_name="memberships", verbose_name="Проект"
    )
    ROLE_CHOICES = [
        ("developer", "Разработчик"),
        ("designer", "Дизайнер"),
        ("analyst", "Аналитик"),
        ("security", "Безопасник"),
        ("tester", "Тестировщик"),
        ("other", "Другое"),
    ]
    DEVELOPER_SPECIALIZATION_CHOICES = [
        ("backend", "Бекенд"),
        ("frontend", "Фронтенд"),
        ("ios", "Мобильное (iOS)"),
        ("android", "Мобильное (Android)"),
    ]
    role = models.CharField(
        max_length=20, choices=ROLE_CHOICES, default="developer", verbose_name="Роль в команде"
    )
    developer_specialization = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="Направление разработки",
    )
    custom_role = models.CharField(max_length=100, blank=True, verbose_name="Своя роль")

    access_role = models.CharField(
        max_length=16,
        choices=[
            ("member", "Участник"),
            ("teacher", "Преподаватель"),
            ("coordinator", "Координатор"),
        ],
        default="member",
    )
    is_confirmed = models.BooleanField(default=False, verbose_name="Подтверждено вступление")
    joined_at = models.DateTimeField(default=timezone.now, verbose_name="Дата вступления")

    class Meta:
        app_label = "tasks"
        verbose_name = "Участие в проекте"
        verbose_name_plural = "Участники проектов"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "project"], name="unique_user_project_membership"
            )
        ]

    def clean(self):
        super().clean()
        self.developer_specialization = self.developer_specialization.strip()
        if self.role == "developer":
            if not self.developer_specialization:
                raise ValidationError(
                    {"developer_specialization": "Выберите направление разработки."}
                )
            self.custom_role = ""
        elif self.role == "other":
            if not self.custom_role.strip():
                raise ValidationError({"custom_role": "Укажите свою роль в проекте."})
            self.developer_specialization = ""
        else:
            self.developer_specialization = ""
            self.custom_role = ""

    @property
    def role_description(self):
        if self.role == "other" and self.custom_role:
            return self.custom_role
        if self.role == "developer" and self.developer_specialization:
            direction = dict(self.DEVELOPER_SPECIALIZATION_CHOICES).get(
                self.developer_specialization, self.developer_specialization
            )
            return f"{self.get_role_display()} — {direction}"
        return self.get_role_display()

    def __str__(self):
        return f"{self.user} — {self.project}: {self.role_description}"


class Board(models.Model):
    project = models.ForeignKey(
        Project, on_delete=models.CASCADE, related_name="boards", verbose_name="Проект"
    )
    name = models.CharField(max_length=255, verbose_name="Название доски")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "tasks"

    def __str__(self):
        return f"{self.project.name} -> {self.name}"


class Column(models.Model):
    board = models.ForeignKey(
        Board, on_delete=models.CASCADE, related_name="columns", verbose_name="Доска"
    )
    name = models.CharField(max_length=100, verbose_name="Название колонки")
    position = models.PositiveIntegerField(default=0, verbose_name="Порядковый номер")

    is_completed = models.BooleanField(default=False, verbose_name='Завершает задачу')

    workflow_status = models.CharField(
        max_length=16,
        choices=[
            ("todo", "К выполнению"),
            ("in_progress", "В работе"),
            ("in_review", "На проверке"),
            ("done", "Готово"),
        ],
        default="",
        blank=True,
    )
    max_tasks = models.PositiveSmallIntegerField(
        default=15,
        validators=[MinValueValidator(1), MaxValueValidator(15)],
        verbose_name="Лимит задач",
    )

    class Meta:
        app_label = "tasks"
        ordering = ["position"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(max_tasks__gte=1, max_tasks__lte=15),
                name="column_task_limit_1_15",
            )
        ]

    def __str__(self):
        return f"{self.board.name} | {self.name}"


class Task(models.Model):
    column = models.ForeignKey(
        Column, on_delete=models.CASCADE, related_name="tasks", verbose_name="Колонка/Статус"
    )
    tag = models.CharField(max_length=60, blank=True)
    result_url = models.URLField(max_length=2000, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    title = models.CharField(max_length=255, verbose_name="Заголовок задачи")
    description = models.TextField(blank=True, verbose_name="Описание задачи")
    assignees = models.ManyToManyField(
        WorkspaceUser, related_name="tasks", blank=True, verbose_name="Исполнители"
    )
    creator = models.ForeignKey(
        WorkspaceUser,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_tasks",
        verbose_name="Создатель",
    )
    due_date = models.DateTimeField(null=True, blank=True, verbose_name="Срок выполнения")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    position = models.PositiveIntegerField(default=0, verbose_name="Позиция в колонке")

    class Meta:
        app_label = "tasks"
        ordering = ["position"]

    def __str__(self):
        return self.title


class TaskEvent(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="events")
    user = models.ForeignKey(WorkspaceUser, on_delete=models.SET_NULL, null=True)
    text = models.TextField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "pk"]


class Comment(models.Model):
    edited_at = models.DateTimeField(null=True, blank=True)
    upload_request_id = models.UUIDField(null=True, blank=True, unique=True)
    upload_fingerprint = models.CharField(max_length=64, blank=True)
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="comments")
    user = models.ForeignKey(WorkspaceUser, on_delete=models.SET_NULL, null=True)
    text = models.TextField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "pk"]


class Material(models.Model):
    KIND_CHOICES = [("link", "Ссылка"), ("file", "Файл")]

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="materials")
    title = models.CharField(max_length=255)
    description = models.TextField(max_length=2000, blank=True)
    kind = models.CharField(max_length=8, choices=KIND_CHOICES, default="link")
    task = models.ForeignKey(Task, null=True, blank=True, on_delete=models.CASCADE, related_name="attachments")
    # Private MEDIA_ROOT storage; this directory is never exposed as a public URL.
    url = models.URLField(max_length=2000, blank=True)
    file = models.FileField(upload_to="project-materials/%Y/%m/", blank=True)
    upload_request_id = models.UUIDField(null=True, blank=True, unique=True)
    original_filename = models.CharField(max_length=255, blank=True)
    file_size = models.PositiveBigIntegerField(default=0)
    content_type = models.CharField(max_length=100, blank=True)
    created_by = models.ForeignKey(WorkspaceUser, on_delete=models.SET_NULL, null=True)
    created_at = models.DateTimeField(auto_now_add=True)


@receiver(pre_delete, sender=Material)
def remove_material_file(sender, instance, **kwargs):
    """Delete private file bytes after the row (or a cascading project delete) commits."""
    if instance.kind == "file" and instance.file:
        delete_private_file(instance)


class Invitation(models.Model):
    # Unpredictable identifiers also work as shareable links. Email ownership is still required.
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="invitations")
    email = models.EmailField()
    created_by = models.ForeignKey(WorkspaceUser, on_delete=models.SET_NULL, null=True)
    expires_at = models.DateTimeField()
    status = models.CharField(
        max_length=16,
        choices=[("pending", "Ожидает"), ("accepted", "Принято"), ("cancelled", "Отменено")],
        default="pending",
    )
    created_at = models.DateTimeField(auto_now_add=True)



class ColleagueConnection(models.Model):
    """A single canonical pair represents both directions of a colleague relationship."""
    user_low=models.ForeignKey(WorkspaceUser,on_delete=models.CASCADE,related_name='colleague_connections_low',verbose_name='Первый пользователь')
    user_high=models.ForeignKey(WorkspaceUser,on_delete=models.CASCADE,related_name='colleague_connections_high',verbose_name='Второй пользователь')
    requested_by=models.ForeignKey(WorkspaceUser,on_delete=models.CASCADE,related_name='sent_colleague_requests',verbose_name='Отправитель заявки')
    status=models.CharField(max_length=10,choices=[('pending','Ожидает ответа'),('accepted','Коллеги')],default='pending',verbose_name='Статус')
    created_at=models.DateTimeField(auto_now_add=True)
    updated_at=models.DateTimeField(auto_now=True)

    class Meta:
        app_label='tasks'
        verbose_name='Связь коллег'
        verbose_name_plural='Коллеги и заявки'
        constraints=[
            models.UniqueConstraint(fields=['user_low','user_high'],name='unique_colleague_pair'),
            models.CheckConstraint(condition=models.Q(user_low__lt=models.F('user_high')),name='ordered_colleague_pair'),
            models.CheckConstraint(condition=models.Q(requested_by=models.F('user_low')) | models.Q(requested_by=models.F('user_high')),name='colleague_requester_in_pair'),
            models.CheckConstraint(condition=models.Q(status__in=['pending','accepted']),name='valid_colleague_status'),
        ]

    def __str__(self):
        return f'{self.user_low} ↔ {self.user_high}: {self.get_status_display()}'


class ProjectInvitation(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='colleague_invitations')
    sender = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE, related_name='sent_project_invitations')
    recipient = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE, related_name='received_project_invitations')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['project', 'recipient'], name='unique_project_invitation')]

class AssistantThread(models.Model):
    user = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE)
    project = models.ForeignKey(Project, null=True, blank=True, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "project"], name="assistant_project_thread"),
            models.UniqueConstraint(fields=["user"], condition=models.Q(project=None),
                                    name="assistant_personal_thread"),
        ]


class AssistantTurn(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    thread = models.ForeignKey(AssistantThread, related_name="turns", on_delete=models.CASCADE)
    message = models.TextField(max_length=4000)
    mode = models.CharField(max_length=12, default="chat")
    status = models.CharField(max_length=12, default="queued", db_index=True)
    result = models.JSONField(default=dict)
    scope = models.JSONField(default=list)
    error = models.CharField(max_length=500, blank=True)
    image = models.BinaryField(null=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    worker = models.ForeignKey("AssistantWorker", null=True, blank=True, on_delete=models.SET_NULL, related_name="turns")
    started_at = models.DateTimeField(null=True)
    finished_at = models.DateTimeField(null=True)
    confirmed_at = models.DateTimeField(null=True)
    files = models.ManyToManyField("AssistantAttachment", related_name="turns", blank=True)

    class Meta:
        ordering = ["created_at", "id"]


class AssistantWorker(models.Model):
    id = models.CharField(primary_key=True, max_length=50)
    kind = models.CharField(max_length=12)
    heartbeat = models.DateTimeField(default=timezone.now)


class ProjectEvent(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="events")
    user = models.ForeignKey(WorkspaceUser, on_delete=models.SET_NULL, null=True)
    text = models.CharField(max_length=1000)
    created_at = models.DateTimeField(auto_now_add=True)


class CommentNotification(models.Model):
    comment = models.ForeignKey(Comment, on_delete=models.CASCADE, related_name="notifications")
    user = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE, related_name="comment_notifications")
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["comment", "user"], name="unique_comment_notification")]


class FileBlob(models.Model):
    key = models.CharField(max_length=255, primary_key=True)
    data = models.BinaryField(editable=False)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)


class AssistantAttachment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    thread = models.ForeignKey(AssistantThread, on_delete=models.CASCADE, related_name="attachments")
    file = models.FileField(upload_to="assistant-attachments/%Y/%m/")
    original_filename = models.CharField(max_length=255)
    content_type = models.CharField(max_length=100)
    file_size = models.PositiveIntegerField()
    extracted_text = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


@receiver(pre_delete, sender=AssistantAttachment)
def remove_assistant_attachment_file(sender, instance, **kwargs):
    delete_private_file(instance)


def delete_private_file(instance):
    from .file_storage import DatabaseFileStorage

    storage, name = instance.file.storage, instance.file.name
    if isinstance(storage, DatabaseFileStorage):
        storage.delete(name)
    else:
        transaction.on_commit(lambda: storage.delete(name))

class RateLimitCounter(models.Model):
    """Shared, expiring abuse counters."""

    key = models.CharField(
        primary_key=True,
        max_length=64
    )

    count = models.PositiveIntegerField(
        default=0
    )

    expires_at = models.DateTimeField(
        db_index=True
    )


class EmailChangeChallenge(models.Model):
    user = models.OneToOneField(WorkspaceUser, on_delete=models.CASCADE)
    request_id = models.UUIDField(default=uuid.uuid4)
    email = models.EmailField()
    previous_email = models.EmailField()
    code_hash = models.CharField(max_length=128)
    auth_hash = models.CharField(max_length=128)
    expires_at = models.DateTimeField()
    resend_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)


class CommentAttachment(models.Model):
    comment = models.OneToOneField(Comment, on_delete=models.CASCADE, related_name="attachment")
    file = models.FileField(upload_to="comment-attachments/%Y/%m/")
    original_filename = models.CharField(max_length=255)
    file_size = models.PositiveIntegerField()
    content_type = models.CharField(max_length=100)


@receiver(pre_delete, sender=CommentAttachment)
def remove_comment_attachment_file(sender, instance, **kwargs):
    delete_private_file(instance)


class SpeechWorker(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    heartbeat = models.DateTimeField(default=timezone.now)


class MeetingRecording(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="recordings")
    owner = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE)
    title = models.CharField(max_length=160)
    file = models.FileField(upload_to="meeting-recordings/%Y/%m/", blank=True)
    status = models.CharField(max_length=12, default="queued", db_index=True)
    transcript = models.TextField(blank=True)
    segments = models.JSONField(default=list)
    duration = models.FloatField(default=0)
    revision = models.PositiveIntegerField(default=0)
    error = models.CharField(max_length=300, blank=True)
    worker = models.ForeignKey(SpeechWorker, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(default=timezone.now)


@receiver(pre_delete, sender=MeetingRecording)
def remove_meeting_recording_file(sender, instance, **kwargs):
    if instance.file.name:
        delete_private_file(instance)


class CommentReaction(models.Model):
    comment = models.ForeignKey(Comment, on_delete=models.CASCADE, related_name="reactions")
    user = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE)
    emoji = models.CharField(max_length=8)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["comment", "user"], name="one_reaction_per_comment_user")
        ]


class TaskTransferRequest(models.Model):
    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name="transfer_requests")
    requester = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE, related_name="requested_task_transfers")
    recipient = models.ForeignKey(WorkspaceUser, on_delete=models.CASCADE, related_name="received_task_transfers")
    assignee_ids = models.JSONField(default=list)
    status = models.CharField(max_length=16, default="pending", choices=[("pending", "Ожидает"), ("accepted", "Принято"), ("declined", "Отклонено"), ("cancelled", "Отменено")])
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["task", "requester", "recipient"], condition=models.Q(status="pending"), name="unique_pending_task_transfer")]
