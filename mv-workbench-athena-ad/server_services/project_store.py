import base64
import json
import time
from pathlib import Path

from server_services.project_migrations import PROJECT_SCHEMA_VERSION, migrate_project_payload


def safe_name(value: str) -> str:
    return "".join(c if c.isalnum() or c in "-_（）()【】" else "_" for c in value).strip("_")


def project_dirs(base: Path):
    dirs = {
        "characters": base / "characters",
        "storyboard": base / "storyboard",
        "music": base / "music",
        "video": base / "video",
    }
    for d in dirs.values():
        d.mkdir(parents=True, exist_ok=True)
    return dirs


def project_json_path(base: Path):
    return base / "project.json"


def read_project_state(project_dir: Path):
    p = project_json_path(project_dir)
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text())
        return migrate_project_payload(data)
    except Exception:
        return {}


def split_image_data(value: str):
    if not value:
        return "", "image/jpeg"
    if "," in value and value.startswith("data:"):
        head, b64 = value.split(",", 1)
        mime = head.split(";", 1)[0].replace("data:", "") or "image/jpeg"
        return b64, mime
    return value, "image/jpeg"


def save_state_image(project_dir: Path, rel_path: str, value: str):
    if not value:
        return ""
    b64, _mime = split_image_data(value)
    out_path = project_dir / rel_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        out_path.write_bytes(base64.b64decode(b64))
        return rel_path
    except Exception:
        return ""


def read_image_b64(project_dir: Path, rel_path: str):
    if not rel_path:
        return ""
    p = project_dir / rel_path
    if not p.exists():
        return ""
    try:
        return base64.b64encode(p.read_bytes()).decode()
    except Exception:
        return ""


def assetize_project_state(project_dir: Path, state: dict):
    state = json.loads(json.dumps(state or {}, ensure_ascii=False))

    for char in state.get("characters") or []:
        cid = safe_name(char.get("id") or char.get("name") or "character")
        if char.get("imageData"):
            rel = save_state_image(project_dir, f"characters/{cid}_reference.jpg", char.get("imageData"))
            if rel:
                char["imageDataPath"] = rel
                char["imageData"] = ""
        for field, suffix in [
            ("generatedImage", "generated"),
            ("generatedImageA", "generated_A"),
            ("generatedImageB", "generated_B"),
        ]:
            if char.get(field):
                rel = save_state_image(project_dir, f"characters/{cid}_{suffix}.jpg", char.get(field))
                if rel:
                    char[f"{field}Path"] = rel
                    char[field] = ""
        for rev in char.get("revisions") or []:
            version = safe_name(rev.get("version") or rev.get("id") or "v0")
            if rev.get("resultImage"):
                rel = save_state_image(project_dir, f"characters/{cid}_{version}.jpg", rev.get("resultImage"))
                if rel:
                    rev["resultImagePath"] = rel
                    rev["resultImage"] = ""

    for seg in state.get("segments") or []:
        sid = safe_name(seg.get("id") or seg.get("label") or "segment")
        if seg.get("sbImage"):
            rel = save_state_image(project_dir, f"storyboard/{sid}_storyboard.jpg", seg.get("sbImage"))
            if rel:
                seg["sbImagePath"] = rel
                seg["sbImage"] = ""
        for rev in seg.get("sbRevisions") or []:
            version = safe_name(rev.get("version") or rev.get("id") or "v0")
            if rev.get("resultImage"):
                rel = save_state_image(project_dir, f"storyboard/{sid}_{version}.jpg", rev.get("resultImage"))
                if rel:
                    rev["resultImagePath"] = rel
                    rev["resultImage"] = ""

    return state


def hydrate_project_state(project_dir: Path, state: dict):
    state = json.loads(json.dumps(state or {}, ensure_ascii=False))

    for char in state.get("characters") or []:
        if not char.get("imageData") and char.get("imageDataPath"):
            b64 = read_image_b64(project_dir, char.get("imageDataPath"))
            if b64:
                char["imageData"] = f"data:image/jpeg;base64,{b64}"
        for field in ["generatedImage", "generatedImageA", "generatedImageB"]:
            if not char.get(field) and char.get(f"{field}Path"):
                b64 = read_image_b64(project_dir, char.get(f"{field}Path"))
                if b64:
                    char[field] = b64
        for rev in char.get("revisions") or []:
            if not rev.get("resultImage") and rev.get("resultImagePath"):
                b64 = read_image_b64(project_dir, rev.get("resultImagePath"))
                if b64:
                    rev["resultImage"] = b64

    for seg in state.get("segments") or []:
        if not seg.get("sbImage") and seg.get("sbImagePath"):
            b64 = read_image_b64(project_dir, seg.get("sbImagePath"))
            if b64:
                seg["sbImage"] = b64
        for rev in seg.get("sbRevisions") or []:
            if not rev.get("resultImage") and rev.get("resultImagePath"):
                b64 = read_image_b64(project_dir, rev.get("resultImagePath"))
                if b64:
                    rev["resultImage"] = b64

    return state


def write_project_state(project_dir: Path, title: str, state: dict):
    project_dirs(project_dir)
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    existing = read_project_state(project_dir)
    stored_state = assetize_project_state(project_dir, state or existing.get("state") or {})
    payload = {
        "schemaVersion": existing.get("schemaVersion") or PROJECT_SCHEMA_VERSION,
        "id": project_dir.name,
        "title": title or existing.get("title") or project_dir.name,
        "createdAt": existing.get("createdAt") or now,
        "updatedAt": now,
        "state": stored_state,
    }
    project_json_path(project_dir).write_text(json.dumps(payload, ensure_ascii=False, indent=2))
    return payload


def project_payload(project_dir: Path):
    data = read_project_state(project_dir)
    if data.get("state"):
        data["state"] = hydrate_project_state(project_dir, data["state"])
    return data
