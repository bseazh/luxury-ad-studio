import base64
import io
import json
import re
import time
import zipfile
from pathlib import Path

from flask import jsonify, request, send_file, send_from_directory


def _safe_export_name(value, fallback="untitled", max_len=80):
    text = str(value or fallback).strip() or fallback
    text = re.sub(r"[\\/:*?\"<>|\r\n\t]+", "_", text)
    text = re.sub(r"\s+", "_", text)
    text = re.sub(r"_+", "_", text).strip("._ ")
    return (text or fallback)[:max_len]


def _format_seconds(seconds):
    try:
        value = int(round(float(seconds)))
    except (TypeError, ValueError):
        return ""
    minutes = value // 60
    rest = value % 60
    return f"{minutes}m{rest:02d}s"


def _clip_tokens(url):
    text = str(url or "")
    tokens = set(re.findall(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}", text, flags=re.I))
    tail = text.split("?", 1)[0].rstrip("/").rsplit("/", 1)[-1]
    stem = Path(tail).stem
    if stem:
        tokens.add(stem)
    return {token.lower() for token in tokens if token}


def _match_clip_file(files, clip):
    tokens = _clip_tokens(clip.get("audio_url") or clip.get("audioUrl") or "")
    for f in files:
        stem = f.stem.lower()
        if stem in tokens or any(token and token in stem for token in tokens):
            return f
    return None


def _zip_write_unique(zf, source_path, arcname, used_names):
    base = arcname
    path = Path(arcname)
    counter = 2
    while arcname in used_names:
        arcname = str(path.with_name(f"{path.stem}_{counter}{path.suffix}"))
        counter += 1
    used_names.add(arcname)
    zf.write(source_path, arcname)
    return arcname


def register_media_routes(app, ctx):
    get_session_dir = ctx["get_session_dir"]
    projects_dir = ctx["projects_dir"]
    output_dir = ctx["output_dir"]
    port = ctx["port"]
    suno_client = ctx.get("suno_client")
    display_path = ctx.get("display_path", lambda path: Path(path).name)

    @app.route("/api/video-file/<filename>")
    def video_file(filename):
        session_dir = get_session_dir()
        for subdir in ["video", "music", "characters", "storyboard", ""]:
            f = session_dir / subdir / filename if subdir else session_dir / filename
            if f.exists():
                return send_from_directory(str(f.parent), filename)
        for root in (projects_dir, output_dir):
            if not root.exists():
                continue
            for proj in sorted(root.iterdir(), reverse=True):
                if not proj.is_dir():
                    continue
                for subdir in ["video", "music", "characters", "storyboard", ""]:
                    f = proj / subdir / filename if subdir else proj / filename
                    if f.exists():
                        return send_from_directory(str(f.parent), filename)
        return jsonify({"error": "file not found"}), 404

    @app.route("/api/save-image", methods=["POST"])
    def save_image():
        body = request.get_json()
        b64 = body.get("base64", "")
        name = body.get("name", "image")
        ext = body.get("ext", "jpg")
        kind = body.get("type", "characters")
        if not b64:
            return jsonify({"error": "base64 required"}), 400
        if "," in b64:
            b64 = b64.split(",", 1)[1]
        safe_name = "".join(c if c.isalnum() or c in "-_." else "_" for c in name)
        filename = f"{safe_name}.{ext}"
        session_dir = get_session_dir()
        sub_dir = session_dir / kind
        sub_dir.mkdir(parents=True, exist_ok=True)
        out_path = sub_dir / filename
        try:
            out_path.write_bytes(base64.b64decode(b64))
        except Exception as e:
            return jsonify({"error": str(e)}), 500
        return jsonify({
            "ok": True,
            "filename": filename,
            "session": session_dir.name,
            "project_id": session_dir.name,
            "relative_path": f"{kind}/{filename}",
        })

    @app.route("/api/export-project", methods=["POST"])
    def export_project():
        body = request.get_json()
        title = body.get("title", "mv_project")
        images = body.get("images", [])
        state = body.get("state") or {}
        session_dir = get_session_dir()
        safe_title = _safe_export_name(title, "mv_project")

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            used_names = set()
            summary_lines = [
                f"项目：{title or '未命名MV'}",
                f"导出时间：{time.strftime('%Y-%m-%d %H:%M:%S')}",
                "",
                "已采用音频：",
            ]

            selected_audio_url = state.get("sunoAudioUrl", "")
            selected_audio_title = state.get("sunoTitle") or state.get("songTitle") or title
            selected_duration = _format_seconds(state.get("songDuration"))
            selected_kind = "律动翻唱" if state.get("coverClips") and selected_audio_url in [
                c.get("audio_url") for c in state.get("coverClips") or [] if isinstance(c, dict)
            ] else "Suno生成"
            summary_lines.append(f"- 来源：{selected_kind}")
            summary_lines.append(f"- 标题：{selected_audio_title or '未选择'}")
            if selected_duration:
                summary_lines.append(f"- 时长：{selected_duration}")
            if selected_audio_url:
                summary_lines.append(f"- 原始URL：{selected_audio_url}")

            summary_lines.extend(["", "已采用视频："])
            for i, seg in enumerate(state.get("segments") or [], start=1):
                if not isinstance(seg, dict):
                    continue
                if seg.get("vidFilename"):
                    summary_lines.append(f"- {i:02d} {seg.get('label') or seg.get('id')}: {seg.get('vidFilename')}")

            zf.writestr("00_导出说明.txt", "\n".join(summary_lines) + "\n")
            zf.writestr("00_project_state.json", json.dumps(state, ensure_ascii=False, indent=2))

            music_files = sorted((session_dir / "music").glob("*.mp3"), key=lambda p: p.stat().st_mtime if p.exists() else 0)
            exported_music = set()
            clip_sources = []
            for kind_label, clips, adopted_idx in [
                ("Suno生成", state.get("sunoClips") or [], state.get("adoptedClipIdx", 0)),
                ("律动翻唱", state.get("coverClips") or [], state.get("coverAdoptedIdx", 0)),
            ]:
                if not isinstance(clips, list):
                    continue
                for idx, clip in enumerate(clips):
                    if isinstance(clip, dict):
                        clip_sources.append((kind_label, idx, int(adopted_idx or 0), clip))

            for kind_label, idx, adopted_idx, clip in clip_sources:
                matched = _match_clip_file(music_files, clip)
                if not matched or matched in exported_music:
                    continue
                is_selected = (clip.get("audio_url") or "") == selected_audio_url if selected_audio_url else idx == adopted_idx
                selected_tag = "已采用" if is_selected else "备选"
                duration = _format_seconds(clip.get("duration"))
                duration_part = f"_{duration}" if duration else ""
                name = _safe_export_name(clip.get("title") or selected_audio_title or f"音乐{idx + 1}")
                arc = f"01_音乐/{selected_tag}_{kind_label}_{idx + 1:02d}_{name}{duration_part}.mp3"
                _zip_write_unique(zf, matched, arc, used_names)
                exported_music.add(matched)

            for idx, f in enumerate([p for p in music_files if p not in exported_music], start=1):
                arc = f"01_音乐/未匹配_{idx:02d}_{_safe_export_name(f.stem)}{f.suffix}"
                _zip_write_unique(zf, f, arc, used_names)

            video_dir = session_dir / "video"
            for i, seg in enumerate(state.get("segments") or [], start=1):
                if not isinstance(seg, dict):
                    continue
                label = _safe_export_name(seg.get("label") or seg.get("id") or f"段落{i}", f"段落{i}")
                filename = seg.get("vidFilename")
                if filename:
                    f = video_dir / Path(filename).name
                    if f.exists():
                        arc = f"02_视频/{i:02d}_{label}_已采用视频.mp4"
                        _zip_write_unique(zf, f, arc, used_names)
                for j, rev in enumerate(seg.get("videoRevisions") or [], start=1):
                    if not isinstance(rev, dict) or not rev.get("filename"):
                        continue
                    f = video_dir / Path(rev.get("filename")).name
                    if f.exists():
                        arc = f"02_视频/{i:02d}_{label}_修改版{j}_{_safe_export_name(rev.get('note') or rev.get('id') or 'revision', 'revision', 28)}.mp4"
                        _zip_write_unique(zf, f, arc, used_names)

            for subdir in ["characters", "storyboard"]:
                sub = session_dir / subdir
                if sub.exists():
                    for f in sub.iterdir():
                        if f.is_file():
                            _zip_write_unique(zf, f, f"03_图像素材/{subdir}/{f.name}", used_names)
            for img in images:
                b64 = img.get("base64", "")
                if "," in b64:
                    b64 = b64.split(",", 1)[1]
                name = img.get("name", "image")
                ext = img.get("ext", "jpg")
                kind = img.get("type", "characters")
                safe = "".join(c if c.isalnum() or c in "-_." else "_" for c in name)
                try:
                    zf.writestr(f"03_图像素材/{kind}/{safe}.{ext}", base64.b64decode(b64))
                except Exception:
                    pass

        buf.seek(0)
        return send_file(
            buf,
            mimetype="application/zip",
            as_attachment=True,
            download_name=f"{safe_title}.zip",
        )

    @app.route("/api/upload-audio", methods=["POST"])
    def upload_audio():
        if "file" not in request.files:
            return jsonify({"error": "no file"}), 400
        f = request.files["file"]
        if not f.filename:
            return jsonify({"error": "empty filename"}), 400

        session_dir = get_session_dir()
        upload_dir = session_dir / "uploads"
        upload_dir.mkdir(parents=True, exist_ok=True)
        safe_name = re.sub(r"[^\w.\-]", "_", f.filename)[:80]
        dest = upload_dir / f"{int(time.time())}_{safe_name}"
        f.save(str(dest))

        if suno_client is None:
            local_url = f"http://localhost:{port}/audio/{dest.name}"
            return jsonify({
                "ok": True,
                "url": local_url,
                "path": display_path(dest),
                "local_path": f"uploads/{dest.name}",
                "project_id": session_dir.name,
                "hosted": False,
                "warning": "当前服务未配置 Suno 临时托管客户端，只能生成本机预览 URL。",
            })

        try:
            with open(dest, "rb") as stream:
                hosted = suno_client.upload_file_stream(
                    stream,
                    filename=Path(dest).name,
                    upload_path=f"audio/mv-workbench/{session_dir.name}",
                )
            result = hosted.json()
        except Exception as exc:
            return jsonify({
                "error": f"音频临时托管失败：{exc}",
                "path": display_path(dest),
                "local_path": f"uploads/{dest.name}",
                "project_id": session_dir.name,
            }), 500

        if hosted.status_code >= 400 or result.get("code") not in (None, 200):
            return jsonify({
                "error": "音频临时托管失败",
                "detail": result,
                "path": display_path(dest),
                "local_path": f"uploads/{dest.name}",
                "project_id": session_dir.name,
            }), 500

        data = result.get("data") or result
        public_url = data.get("downloadUrl") or data.get("url")
        if not public_url:
            return jsonify({
                "error": "音频临时托管没有返回 downloadUrl",
                "detail": result,
                "path": display_path(dest),
                "local_path": f"uploads/{dest.name}",
                "project_id": session_dir.name,
            }), 500

        return jsonify({
            "ok": True,
            "url": public_url,
            "downloadUrl": public_url,
            "path": display_path(dest),
            "local_path": f"uploads/{dest.name}",
            "project_id": session_dir.name,
            "hosted": True,
            "expiresIn": "3 days",
        })

    @app.route("/audio/<filename>")
    def serve_audio(filename):
        upload_dir = get_session_dir() / "uploads"
        return send_from_directory(str(upload_dir), filename)
