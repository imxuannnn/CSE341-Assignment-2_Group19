"""Runner script for the SpeakSteps (PPDK USM) application."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
APP_DIR = ROOT_DIR / "SpeakSteps"
BACKEND_ENV = APP_DIR / "backend" / ".env"
BACKEND_ENV_EXAMPLE = APP_DIR / "backend" / ".env.example"


def find_npm() -> str:
    npm_path = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm_path:
        print("Error: 'npm' was not found in PATH. Please install Node.js (v20.19+ or v22.12+).", file=sys.stderr)
        sys.exit(1)
    return npm_path


def run_npm(npm_bin: str, args: list[str]) -> int:
    cmd = [npm_bin, *args]
    print(f"> {' '.join(cmd)} (cwd={APP_DIR})")
    proc = subprocess.run(cmd, cwd=APP_DIR)
    return proc.returncode


def ensure_env_file() -> None:
    if not BACKEND_ENV.exists():
        if BACKEND_ENV_EXAMPLE.exists():
            shutil.copyfile(BACKEND_ENV_EXAMPLE, BACKEND_ENV)
            print(f"Created {BACKEND_ENV} from .env.example.")
        else:
            print(f"Warning: {BACKEND_ENV} does not exist.", file=sys.stderr)
            return

    content = BACKEND_ENV.read_text(encoding="utf-8")
    has_db_url = any(
        line.strip().startswith("DATABASE_URL=") and len(line.strip().split("=", 1)[1].strip().strip('"').strip("'")) > 0
        for line in content.splitlines()
        if not line.strip().startswith("#")
    )
    if not has_db_url:
        print(
            f"Note: DATABASE_URL is currently empty in {BACKEND_ENV}.\n"
            "      Fill in your Supabase DATABASE_URL and DIRECT_URL before using database features."
        )


def dependencies_installed() -> bool:
    return all(
        (path / "node_modules").is_dir()
        for path in (APP_DIR, APP_DIR / "backend", APP_DIR / "frontend")
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the SpeakSteps backend and frontend.")
    parser.add_argument("--install", action="store_true", help="Run 'npm run install:all' before starting.")
    parser.add_argument("--db", action="store_true", help="Run 'npm run db:generate' and 'npm run db:push' before starting.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--backend", action="store_true", help="Start only the backend dev server.")
    mode.add_argument("--frontend", action="store_true", help="Start only the frontend dev server.")
    args = parser.parse_args()

    if not APP_DIR.is_dir():
        print(f"Error: SpeakSteps directory not found at {APP_DIR}", file=sys.stderr)
        return 1

    npm_bin = find_npm()
    ensure_env_file()

    if args.install or not dependencies_installed():
        print("Installing dependencies...")
        rc = run_npm(npm_bin, ["run", "install:all"])
        if rc != 0:
            return rc

    if args.db:
        for script in ("db:generate", "db:push"):
            rc = run_npm(npm_bin, ["run", script])
            if rc != 0:
                return rc

    script = "dev"
    if args.backend:
        script = "dev:backend"
    elif args.frontend:
        script = "dev:frontend"

    try:
        return run_npm(npm_bin, ["run", script])
    except KeyboardInterrupt:
        print("\nStopped SpeakSteps.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
