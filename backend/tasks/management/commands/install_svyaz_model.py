"""Copy only verified GigaAM data from the supplied full archive, never executables."""

import hashlib
from pathlib import Path
import zipfile

from django.core.management.base import BaseCommand, CommandError
from tasks.speech_service import MODEL_FILES


class Command(BaseCommand):
    help = "Извлечь GigaAM из полного архива «Связь» (пакет обновления не подходит)"

    def add_arguments(self, parser):
        parser.add_argument("archive")
        parser.add_argument("destination")

    def handle(self, *args, **options):
        destination = Path(options["destination"])
        with zipfile.ZipFile(options["archive"]) as archive:
            expected = {**MODEL_FILES, "LICENSE": None, "README.md": None}
            for name in expected:
                try:
                    info = archive.getinfo(f"models/gigaam-v3/{name}")
                except KeyError as exc:
                    raise CommandError("В архиве нет модели. Нужен полный комплект, не обновление.") from exc
                if info.file_size > 350_000_000:
                    raise CommandError("Неожиданный размер файла модели.")
            destination.mkdir(parents=True, exist_ok=True)
            for name, digest in expected.items():
                data = archive.read(f"models/gigaam-v3/{name}")
                if digest and hashlib.sha256(data).hexdigest() != digest:
                    raise CommandError(f"Не совпала контрольная сумма: {name}")
                target = destination / name
                if target.is_symlink():
                    raise CommandError("Папка модели содержит символическую ссылку.")
                target.write_bytes(data)
        self.stdout.write("Модель извлечена и проверена. Укажите эту папку в SPEECH_MODEL_PATH.")
