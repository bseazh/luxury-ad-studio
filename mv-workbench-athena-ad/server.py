#!/usr/bin/env python3
"""
MV Workbench backend service
- 静态文件服务 (default port 8642)
- 视频生成 API (HappyHorse R2V via 百炼)
"""

import time
import os
import requests as _requests
from pathlib import Path
from flask import Flask, jsonify, redirect, send_from_directory, request
from flask_cors import CORS
from server_services.config_store import (
    get_bailian_key,
    get_gemini_key,
    get_kie_key,
    get_suno_key,
    get_volcengine_key,
    get_openai_next_key,
)
from server_services.gemini_client import call_gemini
from server_services.project_store import (
    project_dirs as _project_dirs,
    project_json_path as _project_json_path,
    project_payload as _project_payload,
    read_project_state as _read_project_state,
    safe_name as _safe,
    write_project_state as _write_project_state,
)
from server_services.task_store import TaskStore
from server_services.suno_client import SunoClient
from server_services.task_supervisor import TaskSupervisor
from server_routes.project_routes import register_project_routes
from server_routes.media_routes import register_media_routes
from server_routes.suno_routes import register_suno_routes
from server_routes.video_routes import register_video_routes
from server_routes.gemini_routes import register_gemini_routes
from server_routes.previz_routes import register_previz_routes
from server_routes.ad_routes import register_ad_routes

app = Flask(__name__, static_folder=".", static_url_path="")
CORS(app)


@app.before_request
def _block_sensitive_static_files():
    path = request.path.lstrip("/")
    sensitive_exact = {
        "config.json",
        "config.local.json",
        "config.private.json",
        ".env",
        ".env.local",
    }
    if path in sensitive_exact or path.startswith("secrets/") or path.endswith("/.env"):
        return jsonify({"error": "This local config file is not exposed over HTTP."}), 403

def _lax_session():
    """TLS-permissive requests.Session — fixes macOS SSLEOFError on external APIs.

    Also disables proxy auto-detection: a stale/dead HTTP(S)_PROXY in the
    environment causes ProxyError('Unable to connect to proxy', BrokenPipe).
    These external APIs are public HTTPS endpoints, so env proxies are skipped.
    """
    import ssl as _ssl, urllib3
    urllib3.disable_warnings()
    session = _requests.Session()
    session.trust_env = False
    session.proxies = {}
    try:
        ctx = _ssl.SSLContext(_ssl.PROTOCOL_TLS_CLIENT)
        ctx.check_hostname = False
        ctx.verify_mode = _ssl.CERT_NONE
        ctx.minimum_version = _ssl.TLSVersion.TLSv1_2
        from requests.adapters import HTTPAdapter
        class _LaxAdapter(HTTPAdapter):
            def init_poolmanager(self, *a, **kw):
                kw['ssl_context'] = ctx
                super().init_poolmanager(*a, **kw)
        session.mount('https://', _LaxAdapter())
    except Exception:
        pass
    return session

PORT       = int(os.environ.get("MV_WORKBENCH_PORT", "8642"))
BASE_DIR   = Path(__file__).resolve().parent


def _find_repo_root(base_dir: Path) -> Path:
    """Find the project root even when this workbench is installed as a skill.

    Normal development layout:
      Cartoon/mv-workbench

    Skill layout:
      Cartoon/.claude/skills/mv-workbench

    Runtime outputs are resolved relative to the checked-out project root.
    """
    if base_dir.name == "mv-workbench":
        return base_dir.parent
    for candidate in base_dir.parents:
        if (candidate / "README.md").exists() or (candidate / "assets").exists():
            return candidate
    return base_dir.parent


REPO_ROOT = Path(os.environ.get("MV_WORKBENCH_REPO_ROOT") or _find_repo_root(BASE_DIR)).expanduser().resolve()
DEFAULT_DATA_ROOT = BASE_DIR
OUT_DIR    = Path(os.environ.get("MV_WORKBENCH_OUTPUT_DIR", DEFAULT_DATA_ROOT / "mv-workbench-output")).expanduser()
PROJECTS_DIR = Path(os.environ.get("MV_WORKBENCH_PROJECTS_DIR", DEFAULT_DATA_ROOT / "mv-workbench-projects")).expanduser()
ACTIVE_PROJECT_FILE = PROJECTS_DIR / ".active_project"
PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

# Active project directory — set via /api/set-project, defaults to timestamped fallback
def _default_session_dir():
    try:
        active_id = ACTIVE_PROJECT_FILE.read_text().strip()
        active_dir = PROJECTS_DIR / active_id
        if active_id and active_dir.exists():
            return active_dir
    except Exception:
        pass
    return PROJECTS_DIR / time.strftime("%Y%m%d_%H%M%S")

SESSION_DIR = _default_session_dir()
SESSION_DIR.mkdir(parents=True, exist_ok=True)
try:
    ACTIVE_PROJECT_FILE.write_text(SESSION_DIR.name)
except Exception:
    pass

import subprocess as _subprocess

def _download_bytes(url, max_bytes=10*1024*1024, timeout=60):
    """Download URL bytes via curl (avoids Python SSLEOFError on macOS)."""
    for attempt in range(3):
        cmd = ["curl", "-sk", "--max-time", str(timeout), "-L",
               "--retry", "2", "--retry-delay", "1",
               "-H", "User-Agent: Mozilla/5.0", url]
        r = _subprocess.run(cmd, capture_output=True, timeout=timeout + 10)
        if r.returncode == 0 and r.stdout:
            return r.stdout[:max_bytes]
        # exit 35 = SSL error, retry immediately
        if r.returncode not in (35, 28) or attempt == 2:
            raise RuntimeError(f"curl exit {r.returncode}: {r.stderr.decode()[:200]}")
    raise RuntimeError("curl failed after retries")

task_store = TaskStore(lambda: SESSION_DIR)
suno_client = SunoClient(get_suno_key)
task_supervisor = TaskSupervisor()
_project_activation_callbacks = []

def _display_path(path: Path) -> str:
    """Return a portable path for API responses; keep absolute paths internal."""
    try:
        return Path(path).resolve().relative_to(REPO_ROOT.resolve()).as_posix()
    except Exception:
        try:
            return os.path.relpath(Path(path).resolve(), Path.cwd().resolve()).replace(os.sep, "/")
        except Exception:
            return Path(path).name

@app.route("/api/config")
def get_config():
    """Expose config readiness only. API keys are read from local config.json."""
    gemini_key = get_gemini_key()
    bailian_key = get_bailian_key()
    kie_key = get_kie_key()
    suno_key = get_suno_key()
    volcengine_key = get_volcengine_key()
    return jsonify({
        "ok": True,
        "gemini_key_set": bool(gemini_key),
        "bailian_key_set": bool(bailian_key),
        "kie_key_set": bool(kie_key),
        "suno_key_set": bool(suno_key),
        "volcengine_key_set": bool(volcengine_key),
        "openai_next_key_set": bool(get_openai_next_key()),
    })

# ── Static files ──────────────────────────────────────────────
@app.route("/")
def index():
    return send_from_directory(".", "mv-workbench.html")

@app.route("/mv-workbench.html")
def workbench_page():
    return send_from_directory(".", "mv-workbench.html")

@app.route("/real-person-workbench.html")
def real_person_workbench_page():
    target = os.environ.get(
        "REAL_PERSON_WORKBENCH_URL",
        "http://127.0.0.1:8652/real-person-workbench.html",
    )
    return redirect(target)

@app.route("/prompts/<filename>")
def serve_prompt(filename):
    """Serve prompt template files."""
    return send_from_directory("prompts", filename)

@app.route("/favicon.ico")
def favicon():
    return '', 204

# ── Health check ──────────────────────────────────────────────
@app.route("/api/ping")
def ping():
    return jsonify({"ok": True, "time": time.strftime("%H:%M:%S"), "session": SESSION_DIR.name})

# ── Project persistence ───────────────────────────────────────
def _set_active_project(project_dir: Path):
    global SESSION_DIR
    SESSION_DIR = project_dir
    _project_dirs(SESSION_DIR)
    ACTIVE_PROJECT_FILE.write_text(SESSION_DIR.name)
    task_store.reload(SESSION_DIR)
    for callback in list(_project_activation_callbacks):
        try:
            callback()
        except Exception as exc:
            print(f"[project] activation callback failed: {exc}", flush=True)

register_project_routes(app, {
    "projects_dir": PROJECTS_DIR,
    "active_project_file": ACTIVE_PROJECT_FILE,
    "get_session_dir": lambda: SESSION_DIR,
    "set_active_project": _set_active_project,
    "project_dirs": _project_dirs,
    "project_json_path": _project_json_path,
    "project_payload": _project_payload,
    "read_project_state": _read_project_state,
    "write_project_state": _write_project_state,
    "safe_name": _safe,
    "display_path": _display_path,
})

register_media_routes(app, {
    "get_session_dir": lambda: SESSION_DIR,
    "projects_dir": PROJECTS_DIR,
    "output_dir": OUT_DIR,
    "port": PORT,
    "suno_client": suno_client,
    "display_path": _display_path,
})

register_suno_routes(app, {
    "sunoapi": suno_client.request,
    "download_bytes": _download_bytes,
    "get_session_dir": lambda: SESSION_DIR,
    "call_gemini": lambda *args, **kwargs: call_gemini(*args, session_factory=_lax_session, **kwargs),
    "get_gemini_key": get_gemini_key,
})

register_video_routes(app, {
    "lax_session": _lax_session,
    "download_bytes": _download_bytes,
    "get_session_dir": lambda: SESSION_DIR,
    "projects_dir": PROJECTS_DIR,
    "output_dir": OUT_DIR,
    "get_tasks": task_store.all,
    "set_task": task_store.set,
    "save_tasks": task_store.save,
    "task_supervisor": task_supervisor,
    "register_project_activation_callback": _project_activation_callbacks.append,
})

register_gemini_routes(app, {
    "get_gemini_key": get_gemini_key,
    "call_gemini": lambda *args, **kwargs: call_gemini(*args, session_factory=_lax_session, **kwargs),
    "download_bytes": _download_bytes,
    "get_session_dir": lambda: SESSION_DIR,
    "projects_dir": PROJECTS_DIR,
    "output_dir": OUT_DIR,
    "read_project_state": _read_project_state,
    "write_project_state": _write_project_state,
    "safe_name": _safe,
})

register_previz_routes(app, {
    "get_gemini_key": get_gemini_key,
    "call_gemini": lambda *args, **kwargs: call_gemini(*args, session_factory=_lax_session, **kwargs),
    "get_kie_key": get_kie_key,
    "lax_session": _lax_session,
    "get_session_dir": lambda: SESSION_DIR,
})

register_ad_routes(app, {
    "base_dir": BASE_DIR,
    "lax_session": _lax_session,
    "download_bytes": _download_bytes,
    "get_session_dir": lambda: SESSION_DIR,
    "call_gemini": lambda *args, **kwargs: call_gemini(*args, session_factory=_lax_session, **kwargs),
})

from flask import request as _request
from werkzeug.exceptions import HTTPException as _HTTPException

@app.errorhandler(Exception)
def _json_error_handler(e):
    """Ensure /api/* routes always return JSON, never an HTML error page.
    Without this an unhandled exception yields Flask's HTML 500, and the
    frontend's parseJson() throws '接口返回非 JSON（HTTP 500）'."""
    status = e.code if isinstance(e, _HTTPException) else 500
    if not _request.path.startswith("/api/"):
        if isinstance(e, _HTTPException):
            return e
        return ("Internal Server Error", 500)
    import traceback
    print(f"[error] {_request.method} {_request.path} -> {type(e).__name__}: {e}", flush=True)
    if status >= 500:
        traceback.print_exc()
    return jsonify({"error": str(e) or type(e).__name__}), status

if __name__ == "__main__":
    print(f"MV Workbench backend started -> http://127.0.0.1:{PORT}")
    app.run(host="127.0.0.1", port=PORT, debug=False)
