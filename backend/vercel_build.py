"""Production release step; the Django preset installs dependencies and collects static."""

import os
import subprocess
import sys
from pathlib import Path

from config.vercel_hosting import validate_environment


def main():
    # Fail before Django imports or DB access. Preview never touches the production DB.
    validate_environment(os.environ)
    if os.environ.get("SPEECH_EXECUTION") == "request":
        subprocess.run([sys.executable, str(Path(__file__).with_name("prepare_speech_bundle.py"))], check=True)
    subprocess.run(
        [sys.executable, "manage.py", "migrate", "--noinput"],
        cwd=Path(__file__).resolve().parent,
        check=True,
    )


if __name__ == "__main__":
    main()
