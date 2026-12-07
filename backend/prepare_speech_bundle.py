"""Build-only dependencies and pinned original GigaAM weights for Vercel."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.request

from tasks.speech_service_manifest import MODEL_FILES

ROOT = Path(__file__).resolve().parent
SOURCE = "https://github.com/amidexe/govorun-lite/releases/download/model-gigaam-v3/"


def main():
    packages = ROOT / ".speech-packages"
    command = [shutil.which("uv"), "pip", "install"] if shutil.which("uv") else [sys.executable, "-m", "pip", "install"]
    subprocess.run([*command, "--target", str(packages), "-r", str(ROOT / "requirements-speech.txt")], check=True)
    models = ROOT / ".speech-model"
    models.mkdir(exist_ok=True)
    for name, digest in MODEL_FILES.items():
        path = models / name
        if path.exists():
            with path.open("rb") as file:
                if hashlib.file_digest(file, "sha256").hexdigest() == digest:
                    continue
        temporary = path.with_suffix(path.suffix + ".download")
        hasher = hashlib.sha256()
        size = 0
        with urllib.request.urlopen(SOURCE + name, timeout=60) as response, temporary.open("wb") as file:
            while chunk := response.read(1024 * 1024):
                size += len(chunk)
                if size > 340 * 1024 * 1024:
                    raise RuntimeError("Unexpected model size")
                hasher.update(chunk)
                file.write(chunk)
        if hasher.hexdigest() != digest:
            temporary.unlink(missing_ok=True)
            raise RuntimeError("GigaAM checksum mismatch: " + name)
        temporary.replace(path)
    print("Original GigaAM weights verified and bundled")


if __name__ == "__main__":
    main()
