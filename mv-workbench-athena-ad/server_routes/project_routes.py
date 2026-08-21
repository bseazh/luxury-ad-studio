import shutil
import time

from flask import jsonify, request


def register_project_routes(app, ctx):
    """Register project persistence routes.

    ctx is a small adapter owned by server.py so this module does not mutate
    global server state directly.
    """

    projects_dir = ctx["projects_dir"]
    active_project_file = ctx["active_project_file"]
    get_session_dir = ctx["get_session_dir"]
    set_active_project = ctx["set_active_project"]
    project_dirs = ctx["project_dirs"]
    project_json_path = ctx["project_json_path"]
    project_payload = ctx["project_payload"]
    read_project_state = ctx["read_project_state"]
    write_project_state = ctx["write_project_state"]
    safe_name = ctx["safe_name"]
    display_path = ctx.get("display_path", lambda path: path.name)

    def project_response(project_dir, **extra):
        payload = {
            "ok": True,
            "project": project_payload(project_dir),
            "project_id": project_dir.name,
            "project_dir": display_path(project_dir),
        }
        payload.update(extra)
        return jsonify(payload)

    def _unique_project_dir(base_name: str):
        candidate = projects_dir / base_name
        if not candidate.exists():
            return candidate
        suffix = time.strftime("%Y%m%d_%H%M%S")
        candidate = projects_dir / f"{base_name}_{suffix}"
        counter = 2
        while candidate.exists():
            candidate = projects_dir / f"{base_name}_{suffix}_{counter}"
            counter += 1
        return candidate

    def _normalize_project_title(title: str):
        return " ".join(str(title or "").strip().split()).casefold()

    def _iter_project_records():
        if not projects_dir.exists():
            return
        for d in projects_dir.iterdir():
            if not d.is_dir() or not project_json_path(d).exists():
                continue
            data = read_project_state(d)
            yield d, data

    def _find_project_by_title(title: str, exclude_id: str = ""):
        wanted = _normalize_project_title(title)
        if not wanted:
            return None
        excluded = safe_name(exclude_id) if exclude_id else ""
        for d, data in _iter_project_records():
            if excluded and d.name == excluded:
                continue
            if _normalize_project_title(data.get("title") or d.name) == wanted:
                return d
        return None

    def _unique_duplicate_title(base_title: str):
        base = f"{base_title}_副本"
        title = base
        counter = 2
        while _find_project_by_title(title):
            title = f"{base}{counter}"
            counter += 1
        return title

    def create_or_open_project(title: str, project_id: str = "", force_new: bool = False, carry_session_files: bool = True):
        safe = safe_name(project_id or title)
        if not safe:
            safe = time.strftime("%Y%m%d_%H%M%S")
        new_dir = _unique_project_dir(safe) if force_new else projects_dir / safe
        new_dir.mkdir(exist_ok=True)
        project_dirs(new_dir)
        if not project_json_path(new_dir).exists():
            write_project_state(new_dir, title or safe, {})

        session_dir = get_session_dir()
        if carry_session_files and session_dir != new_dir and session_dir.exists():
            ext_map = {
                ".jpg": "characters",
                ".jpeg": "characters",
                ".png": "characters",
                ".mp3": "music",
                ".mp4": "video",
            }
            for f in list(session_dir.iterdir()):
                if f.is_file():
                    sub = ext_map.get(f.suffix.lower(), "")
                    dest = (new_dir / sub / f.name) if sub else (new_dir / f.name)
                    if not dest.exists():
                        f.rename(dest)
            try:
                session_dir.rmdir()
            except OSError:
                pass
        set_active_project(new_dir)
        return new_dir

    @app.route("/api/projects", methods=["GET"])
    def list_projects():
        projects = []
        for d in sorted(projects_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
            if not d.is_dir():
                continue
            if not project_json_path(d).exists():
                continue
            data = read_project_state(d)
            projects.append({
                "id": d.name,
                "title": data.get("title") or d.name,
                "updatedAt": data.get("updatedAt", ""),
                "currentStep": (data.get("state") or {}).get("currentStep", 1),
            })
        session_dir = get_session_dir()
        active = session_dir.name if session_dir.exists() else ""
        return jsonify({"projects": projects, "active": active})

    @app.route("/api/projects", methods=["POST"])
    def create_project():
        body = request.get_json() or {}
        title = (body.get("title") or "未命名MV").strip()
        existing = _find_project_by_title(title)
        if existing:
            return jsonify({
                "error": "项目名已存在，请换一个名称",
                "code": "DUPLICATE_PROJECT_TITLE",
                "project": project_payload(existing),
            }), 409
        project_dir = create_or_open_project(title, force_new=True, carry_session_files=False)
        return project_response(project_dir)

    @app.route("/api/projects/<project_id>", methods=["GET"])
    def get_project(project_id):
        project_dir = projects_dir / safe_name(project_id)
        if not project_dir.exists():
            return jsonify({"error": "project not found"}), 404
        set_active_project(project_dir)
        return project_response(project_dir)

    @app.route("/api/projects/<project_id>", methods=["POST"])
    def save_project(project_id):
        body = request.get_json() or {}
        project_dir = projects_dir / safe_name(project_id)
        if not project_dir.exists():
            project_dir.mkdir(parents=True, exist_ok=True)
        set_active_project(project_dir)
        state = body.get("state") or {}
        title = (body.get("title") or state.get("songTitle") or project_dir.name).strip()
        existing = _find_project_by_title(title, exclude_id=project_dir.name)
        if existing:
            return jsonify({
                "error": "项目名已存在，请换一个名称",
                "code": "DUPLICATE_PROJECT_TITLE",
                "project": project_payload(existing),
            }), 409
        write_project_state(project_dir, title, state)
        return project_response(project_dir)

    @app.route("/api/projects/<project_id>/rename", methods=["POST"])
    def rename_project(project_id):
        body = request.get_json() or {}
        title = (body.get("title") or "").strip()
        if not title:
            return jsonify({"error": "title required"}), 400
        old_dir = projects_dir / safe_name(project_id)
        if not old_dir.exists():
            return jsonify({"error": "project not found"}), 404
        existing = _find_project_by_title(title, exclude_id=old_dir.name)
        if existing:
            return jsonify({
                "error": "项目名已存在，请换一个名称",
                "code": "DUPLICATE_PROJECT_TITLE",
                "project": project_payload(existing),
            }), 409
        new_id = safe_name(title)
        new_dir = projects_dir / new_id
        if new_dir != old_dir:
            if new_dir.exists():
                suffix = time.strftime("%H%M%S")
                new_dir = projects_dir / f"{new_id}_{suffix}"
            old_dir.rename(new_dir)
        data = read_project_state(new_dir)
        write_project_state(new_dir, title, data.get("state") or {})
        set_active_project(new_dir)
        return project_response(new_dir)

    @app.route("/api/projects/<project_id>/duplicate", methods=["POST"])
    def duplicate_project(project_id):
        src = projects_dir / safe_name(project_id)
        if not src.exists():
            return jsonify({"error": "project not found"}), 404
        data = read_project_state(src)
        base_title = _unique_duplicate_title(data.get("title") or src.name)
        dest_id = safe_name(base_title)
        dest = projects_dir / dest_id
        if dest.exists():
            dest = projects_dir / f"{dest_id}_{time.strftime('%H%M%S')}"
        shutil.copytree(src, dest)
        copied = read_project_state(dest)
        write_project_state(dest, base_title, copied.get("state") or {})
        set_active_project(dest)
        return project_response(dest)

    @app.route("/api/projects/<project_id>", methods=["DELETE"])
    def delete_project(project_id):
        project_dir = projects_dir / safe_name(project_id)
        if not project_dir.exists():
            return jsonify({"error": "project not found"}), 404
        shutil.rmtree(project_dir)
        if get_session_dir() == project_dir:
            try:
                active_project_file.unlink()
            except FileNotFoundError:
                pass
        return jsonify({"ok": True})

    @app.route("/api/active-project")
    def active_project():
        session_dir = get_session_dir()
        if session_dir.exists() and project_json_path(session_dir).exists():
            return project_response(session_dir)
        return jsonify({"ok": False})

    @app.route("/api/set-project", methods=["POST"])
    def set_project():
        body = request.get_json() or {}
        title = body.get("title", "").strip()
        if not title:
            return jsonify({"error": "title required"}), 400
        existing = _find_project_by_title(title)
        if existing:
            return jsonify({
                "error": "项目名已存在，请换一个名称",
                "code": "DUPLICATE_PROJECT_TITLE",
                "project": project_payload(existing),
            }), 409
        project_dir = create_or_open_project(title)
        return jsonify({
            "ok": True,
            "project_id": project_dir.name,
            "project_dir": display_path(get_session_dir()),
            "name": project_dir.name,
        })
