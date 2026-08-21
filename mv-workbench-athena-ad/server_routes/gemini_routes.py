import base64
import json
import re
import time
import threading
import uuid

from flask import jsonify, request


def register_gemini_routes(app, ctx):
    get_gemini_key = ctx["get_gemini_key"]
    call_gemini = ctx["call_gemini"]
    download_bytes = ctx["download_bytes"]
    get_session_dir = ctx["get_session_dir"]
    projects_dir = ctx["projects_dir"]
    output_dir = ctx["output_dir"]
    read_project_state = ctx.get("read_project_state")
    write_project_state = ctx.get("write_project_state")
    safe_name = ctx.get("safe_name", lambda value: re.sub(r"[^\w（）()【】\-]", "_", str(value or "")).strip("_"))
    gemini_tasks = {}
    gemini_tasks_lock = threading.Lock()

    def save_lyrics(title, lines, source):
        safe_title = re.sub(r"[^\w一-鿿\-]", "_", title or "untitled")[:40]
        fname = f"lyrics_{safe_title}_{source}_{time.strftime('%H%M%S')}.json"
        out_path = get_session_dir() / fname
        payload = {"title": title, "source": source, "lines": lines}
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2))
        return str(out_path)

    def persist_lyrics_to_project(body, lines, source, duration):
        if not (read_project_state and write_project_state):
            return False
        project_id = safe_name(body.get("project_id") or "")
        if not project_id:
            return False
        project_dir = projects_dir / project_id
        if not project_dir.exists():
            return False

        data = read_project_state(project_dir) or {}
        state = dict(data.get("state") or {})
        prefix = str(body.get("prefix") or "")
        try:
            clip_idx = int(body.get("clip_idx"))
        except (TypeError, ValueError):
            clip_idx = None
        if clip_idx is None:
            return False

        store_key = f"{prefix}{clip_idx}"
        lyrics_store = dict(state.get("lyricsStore") or {})
        normalized_lines = [
            {"time": round(float(line.get("time", 0)), 1), "text": str(line.get("text", "")).strip()}
            for line in lines
            if str(line.get("text", "")).strip()
        ]
        lyrics_store[store_key] = {"lines": normalized_lines, "source": source}
        state["lyricsStore"] = lyrics_store

        adopted_key = "coverAdoptedIdx" if prefix else "adoptedClipIdx"
        adopted_idx = state.get(adopted_key, 0)
        try:
            adopted_idx = int(adopted_idx)
        except (TypeError, ValueError):
            adopted_idx = 0
        if clip_idx == adopted_idx:
            state["timedLyrics"] = normalized_lines
            state["timedLyricsOnly"] = [
                line for line in normalized_lines
                if not re.match(r"^\[.*\]$", line.get("text", "").strip())
            ]
            state["timedLyricsSource"] = source
            try:
                numeric_duration = float(duration or 0)
            except (TypeError, ValueError):
                numeric_duration = 0
            if numeric_duration > 10:
                state["songDuration"] = round(numeric_duration)

        title = data.get("title") or state.get("projectTitle") or state.get("songTitle") or project_dir.name
        write_project_state(project_dir, title, state)
        return True

    def build_lyrics_result(lines, source, title, request_body=None, duration=None):
        def is_section(text):
            return bool(re.match(r"^\[.*\]$", text.strip()))

        lyrics_only = [line for line in lines if not is_section(line.get("text", ""))]
        segments = []
        if lyrics_only:
            window = 15.0
            t_start = lyrics_only[0]["time"]
            t_end = lyrics_only[-1]["time"] + window
            t = t_start
            while t < t_end:
                bucket = [line for line in lyrics_only if t <= line["time"] < t + window]
                if bucket:
                    segments.append({
                        "start": round(t, 1),
                        "end": round(t + window, 1),
                        "lines": bucket,
                    })
                t += window

        out_path = save_lyrics(title, lines, source)
        project_saved = persist_lyrics_to_project(request_body or {}, lines, source, duration or 0)
        return {
            "ok": True,
            "lyrics": lines,
            "lyrics_only": lyrics_only,
            "segments": segments,
            "source": source,
            "file": out_path,
            "project_saved": project_saved,
        }

    @app.route("/api/gemini", methods=["POST"])
    def gemini_proxy():
        body = request.get_json()
        gemini_key = body.pop("gemini_key", "") or get_gemini_key()
        if not gemini_key:
            return jsonify({"error": "No Gemini API key configured"}), 400
        model = body.pop("model", "gemini-2.5-pro")
        try:
            result = call_gemini(model, gemini_key, body, timeout=300)
            return jsonify(result)
        except Exception as e:
            import traceback, pathlib
            tb = traceback.format_exc()
            traceback.print_exc()
            log_path = pathlib.Path(__file__).parent.parent / "gemini_error.log"
            with open(log_path, "a") as f:
                f.write(f"\n{'='*60}\n{tb}\n")
            return jsonify({"error": str(e), "model": model}), 500

    @app.route("/api/gemini-task", methods=["POST"])
    def gemini_task_submit():
        body = request.get_json() or {}
        gemini_key = body.pop("gemini_key", "") or get_gemini_key()
        if not gemini_key:
            return jsonify({"error": "No Gemini API key configured"}), 400
        model = body.pop("model", "gemini-2.5-pro")
        task_id = uuid.uuid4().hex
        created_at = time.time()
        with gemini_tasks_lock:
            gemini_tasks[task_id] = {
                "status": "running",
                "model": model,
                "createdAt": created_at,
                "updatedAt": created_at,
            }

        def run_task():
            try:
                result = call_gemini(model, gemini_key, body, timeout=300)
                payload = {"status": "success", "result": result}
            except Exception as exc:
                import traceback, pathlib
                tb = traceback.format_exc()
                traceback.print_exc()
                log_path = pathlib.Path(__file__).parent.parent / "gemini_error.log"
                with open(log_path, "a") as f:
                    f.write(f"\n{'='*60}\nTASK {task_id}\n{tb}\n")
                payload = {"status": "error", "error": str(exc)}
            with gemini_tasks_lock:
                current = gemini_tasks.get(task_id, {})
                current.update(payload)
                current["updatedAt"] = time.time()
                gemini_tasks[task_id] = current
                cutoff = time.time() - 3600
                for old_id, old_task in list(gemini_tasks.items()):
                    if old_task.get("updatedAt", 0) < cutoff:
                        gemini_tasks.pop(old_id, None)

        threading.Thread(target=run_task, daemon=True).start()
        return jsonify({"ok": True, "taskId": task_id, "status": "running"})

    @app.route("/api/gemini-task/<task_id>")
    def gemini_task_status(task_id):
        with gemini_tasks_lock:
            task = dict(gemini_tasks.get(task_id) or {})
        if not task:
            return jsonify({"error": "Gemini task not found"}), 404
        return jsonify(task)

    @app.route("/api/transcribe-lyrics", methods=["POST"])
    def transcribe_lyrics():
        body = request.get_json()
        audio_url = body.get("audio_url", "")
        title = body.get("title", "")
        known_lyrics = body.get("known_lyrics", "").strip()
        if not audio_url:
            return jsonify({"error": "audio_url required"}), 400

        gemini_key = body.get("gemini_key", "") or get_gemini_key()
        if not gemini_key:
            return jsonify({"error": "Gemini API key not found"}), 500

        clip_id = body.get("clip_id", "")
        if not clip_id:
            m = re.search(r"item_id=([a-f0-9-]+)", audio_url)
            if m:
                clip_id = m.group(1)
        if not clip_id:
            clip_id = re.sub(r"[^a-f0-9-]", "", audio_url.split("/")[-1].replace(".mp3", ""))[:36]

        session_dir = get_session_dir()
        local_mp3 = session_dir / "music" / f"{clip_id}.mp3" if clip_id else None
        if local_mp3 and local_mp3.exists():
            audio_bytes = local_mp3.read_bytes()
        else:
            try:
                audio_bytes = download_bytes(audio_url)
                if clip_id:
                    cache_dir = session_dir / "music"
                    cache_dir.mkdir(parents=True, exist_ok=True)
                    (cache_dir / f"{clip_id}.mp3").write_bytes(audio_bytes)
            except Exception as e:
                found = None
                for root in (projects_dir, output_dir):
                    if not root.exists():
                        continue
                    for p in sorted(root.glob(f"*/music/{clip_id}.mp3")):
                        found = p
                if found:
                    audio_bytes = found.read_bytes()
                else:
                    return jsonify({"error": f"download failed: {e}"}), 500

        audio_b64 = base64.b64encode(audio_bytes).decode()
        duration = body.get("duration", 120)

        if known_lyrics:
            ref_lines = [line.strip() for line in known_lyrics.splitlines() if line.strip()]
            lines_numbered = "\n".join(f"{idx + 1}. {line}" for idx, line in enumerate(ref_lines))
            prompt = (
                f"请仔细聆听这首歌曲《{title}》，为以下每行歌词找出它在音频中开始演唱的时间点（秒）。\n\n"
                f"参考歌词（共 {len(ref_lines)} 行，按顺序出现在歌曲中）：\n"
                f"---\n{lines_numbered}\n---\n\n"
                "任务要求：\n"
                "1. 仔细聆听音频，按顺序找出每行歌词实际开始演唱的时间点\n"
                "2. 段落标注行（如 [主歌]、[副歌]）的时间戳与紧随其后的第一行歌词相同\n"
                "3. 歌曲开头可能有 AI 语音朗读风格描述词，不是歌词，跳过\n"
                f"4. 必须返回恰好 {len(ref_lines)} 个时间戳，与上方歌词行一一对应\n"
                "5. 返回JSON数组（不要markdown代码块，不要任何其他文字），格式：\n"
                '[{"line": 1, "time": 10.5}, {"line": 2, "time": 13.2}, ...]\n'
                "6. time 是该行开始演唱的时间（秒），精确到0.1秒\n"
                "7. 只返回JSON数组，不要任何前缀、后缀或解释"
            )
        else:
            prompt = (
                f"请仔细聆听这首歌曲《{title}》，转录演唱的歌词并给出每行的准确时间戳。\n"
                "严格要求：\n"
                "1. 只转录人声演唱的歌词正文。歌曲开头可能有一段 AI 语音朗读风格描述词（如曲风、情绪标签），"
                "这段语音不是歌词，必须完全忽略，不要转录。\n"
                "2. 使用简体中文\n"
                "3. 按歌曲结构分段，每段前加一行结构标注：[前奏] [主歌] [预副歌] [副歌] [桥段] [间奏] [尾奏]\n"
                "4. 副歌重复出现时，每次都要列出\n"
                "5. 返回JSON数组（不要markdown代码块，不要任何其他文字），格式：\n"
                '[{"time": 0.5, "text": "[主歌]"}, {"time": 1.2, "text": "第一行歌词"}, {"time": 4.8, "text": "第二行歌词"}, ...]\n'
                "6. time 是该行开始演唱/出现的时间（秒），精确到0.1秒\n"
                "7. 只返回JSON数组，不要任何前缀、后缀或解释"
            )

        gemini_body = {
            "contents": [{
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": "audio/mp3", "data": audio_b64}},
                ],
            }],
            "generationConfig": {"temperature": 0.0, "maxOutputTokens": 16384},
        }

        try:
            result = call_gemini("gemini-2.5-pro", gemini_key, gemini_body, timeout=240)
        except Exception as e:
            import traceback

            traceback.print_exc()
            return jsonify({"error": f"Gemini call failed: {e}"}), 500

        try:
            parts = result["candidates"][0]["content"]["parts"]
            text = next((p["text"] for p in parts if "text" in p and not p.get("thought")), "").strip()
            cleaned = re.sub(r"^```(?:json)?\s*", "", text, flags=re.MULTILINE)
            cleaned = re.sub(r"```\s*$", "", cleaned, flags=re.MULTILINE).strip()
            if cleaned and not cleaned.startswith("["):
                match = re.search(r"\[[\s\S]*\]", cleaned)
                if match:
                    cleaned = match.group(0)

            if known_lyrics:
                ref_lines = [line.strip() for line in known_lyrics.splitlines() if line.strip()]
                try:
                    ts_data = json.loads(cleaned)
                    if isinstance(ts_data, list) and ts_data and "line" in ts_data[0]:
                        ts_map = {
                            int(item["line"]): float(item["time"])
                            for item in ts_data
                            if "line" in item and "time" in item
                        }
                        ts_vals = list(ts_map.values())
                        max_t = max(ts_vals) if ts_vals else 0
                        if max_t < 2.0 and duration > 30:
                            scale = duration / max(max_t, 1.0)
                            ts_map = {key: round(value * scale, 1) for key, value in ts_map.items()}
                        elif max_t > duration * 1.1 and duration > 15:
                            scale = (duration - 2) / max(max_t, 1.0)
                            ts_map = {key: round(value * scale, 1) for key, value in ts_map.items()}
                        cleaned_lines = []
                        for idx, ref_text in enumerate(ref_lines):
                            t = ts_map.get(idx + 1)
                            if t is None:
                                t = cleaned_lines[-1]["time"] + 0.5 if cleaned_lines else 0.0
                            cleaned_lines.append({"time": round(t, 1), "text": ref_text})
                        return jsonify(build_lyrics_result(cleaned_lines, "timestamps", title, body, duration))
                except (json.JSONDecodeError, ValueError, TypeError, KeyError):
                    pass

                n_ref = len(ref_lines)
                lyric_only = [line for line in ref_lines if not (line.startswith("[") and line.endswith("]"))]
                step = duration / max(len(lyric_only), 1)
                lyric_idx = 0
                fallback_lines = []
                for line in ref_lines:
                    is_section = line.startswith("[") and line.endswith("]")
                    t = round(lyric_idx * step, 1)
                    fallback_lines.append({"time": t, "text": line})
                    if not is_section:
                        lyric_idx += 1
                return jsonify(build_lyrics_result(fallback_lines, "estimated", title, body, duration))

            try:
                lines = json.loads(cleaned)
                if isinstance(lines, list) and all(isinstance(line, dict) and "time" in line and "text" in line for line in lines):
                    times = [float(line["time"]) for line in lines if "time" in line]
                    max_t = max(times) if times else 0
                    if max_t < 2.0 and duration > 30:
                        scale = duration / max(max_t, 1.0)
                        for line in lines:
                            line["time"] = round(float(line["time"]) * scale, 1)
                    elif max_t > duration * 1.1 and duration > 15:
                        scale = (duration - 2) / max(max_t, 1.0)
                        for line in lines:
                            line["time"] = round(float(line["time"]) * scale, 1)
                    cleaned_lines = []
                    for line in lines:
                        lyric_text = str(line.get("text", "")).strip()
                        if not lyric_text:
                            continue
                        lyric_text = re.sub(r"\s+[A-Za-z]+$", "", lyric_text).strip() or lyric_text
                        if "·" in lyric_text or re.fullmatch(r"[A-Za-z ]+", lyric_text):
                            continue
                        cleaned_lines.append({"time": round(float(line["time"]), 1), "text": lyric_text})
                    return jsonify(build_lyrics_result(cleaned_lines, "timestamps", title, body, duration))
            except (json.JSONDecodeError, ValueError, TypeError):
                pass

            raw_lines = [line.strip() for line in text.splitlines() if line.strip()]
            raw_lines = [
                line for line in raw_lines
                if not line.startswith("```")
                and not line.startswith("{")
                and not line.startswith("}")
                and not line.startswith("[{")
                and not re.match(r'^"time"\s*:', line)
                and not re.match(r'^"text"\s*:', line)
                and not re.match(r'^\[?\s*\{?\s*"(line|time)"', line)
                and not re.fullmatch(r"[\s,\{\}\[\]]+", line)
                and not re.fullmatch(r"[A-Za-z ]+", line)
                and "·" not in line
            ]
            raw_lines = [re.sub(r"\s+[A-Za-z]+$", "", line).strip() or line for line in raw_lines]

            lyric_lines = [line for line in raw_lines if not (line.startswith("[") and line.endswith("]"))]
            step = duration / max(len(lyric_lines), 1)
            lines = []
            lyric_idx = 0
            for line in raw_lines:
                is_section = line.startswith("[") and line.endswith("]")
                t = round(lyric_idx * step, 1)
                if not is_section:
                    lyric_idx += 1
                lines.append({"time": t, "text": line})

            return jsonify(build_lyrics_result(lines, "estimated", title, body, duration))
        except Exception as e:
            return jsonify({"error": f"parse failed: {e}", "raw_text": text[:500]}), 500
