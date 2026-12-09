from django.db import migrations, models
from django.db.models.functions import Lower


def check_existing_usernames(apps, schema_editor):
    user = apps.get_model("tasks", "WorkspaceUser")
    duplicates = (
        user.objects.using(schema_editor.connection.alias)
        .annotate(username_key=Lower("username"))
        .values("username_key")
        .annotate(total=models.Count("pk"))
        .filter(total__gt=1)
    )
    if duplicates.exists():
        raise RuntimeError(
            "Есть аккаунты с одинаковыми логинами без учёта регистра. "
            "Разрешите совпадения в админке и повторите миграцию."
        )


class Migration(migrations.Migration):
    dependencies = [("tasks", "0032_profile_avatar_project_icon")]

    operations = [
        migrations.RunPython(check_existing_usernames, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="workspaceuser",
            constraint=models.UniqueConstraint(
                Lower("username"),
                name="workspaceuser_unique_username_ci",
                violation_error_message="Этот никнейм уже занят.",
            ),
        ),
    ]
