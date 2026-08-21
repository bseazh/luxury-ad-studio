import re
import time
from urllib.parse import urlparse

from flask import jsonify, request


SUNO_SHORT_STYLE_TAGS = (
    "short song, radio edit, around 60 seconds, exactly 60 seconds, one minute song, concise structure, "
    "no intro, single verse, single chorus, hard stop ending, no fade out"
)
SUNO_SHORT_NEGATIVE_TAGS = (
    "long intro, long outro, extended instrumental, instrumental break, guitar solo, "
    "bridge, second verse, repeated chorus, double chorus, long song, over 60 seconds, "
    "over 90 seconds, under 45 seconds, fade out, continue singing, extra verse"
)


def build_suno_generate_payload(body):
    mode = body.get("mode", "inspiration")
    model_map = {
        "chirp-v4": "V4_5",
        "chirp-v4-5": "V4_5",
        "chirp-v4.5": "V4_5",
        "chirp-fenix": "V5_5",
        "chirp-v5": "V5",
        "chirp-v5-5": "V5_5",
        "V4": "V4",
        "V4_5": "V4_5",
        "V4_5PLUS": "V4_5PLUS",
        "V4_5ALL": "V4_5ALL",
        "V5": "V5",
        "V5_5": "V5_5",
    }
    raw_model = body.get("mv", "V4_5")
    model = model_map.get(raw_model, "V4_5")

    if mode == "custom":
        style = ", ".join(
            part.strip()
            for part in [body.get("tags", ""), SUNO_SHORT_STYLE_TAGS]
            if str(part or "").strip()
        )
        negative_tags = ", ".join(
            part.strip()
            for part in [body.get("negativeTags") or body.get("negative_tags") or "", SUNO_SHORT_NEGATIVE_TAGS]
            if str(part or "").strip()
        )
        payload = {
            "customMode": True,
            "instrumental": False,
            "prompt": body.get("lyrics", body.get("inspiration_prompt", "")),
            "style": style[:1000],
            "title": body.get("title", ""),
            "model": model,
            "callBackUrl": "https://httpbin.org/post",
            "negativeTags": negative_tags[:1000],
            # Lower weights keep Suno closer to the supplied concise structure.
            "styleWeight": float(body.get("styleWeight", 0.75)),
            "weirdnessConstraint": float(body.get("weirdnessConstraint", 0.35)),
        }
    else:
        payload = {
            "customMode": False,
            "instrumental": False,
            "prompt": body.get("inspiration_prompt", body.get("lyrics", "")),
            "model": model,
            "callBackUrl": "https://httpbin.org/post",
        }
    return payload


def build_suno_cover_payload(body):
    prompt = body.get("prompt", "")
    custom_mode = body.get("customMode")
    if custom_mode is None:
        custom_mode = bool(body.get("style", "") or prompt)
    style = ", ".join(
        part.strip()
        for part in [body.get("style", ""), SUNO_SHORT_STYLE_TAGS if custom_mode else ""]
        if str(part or "").strip()
    )
    negative_tags = ", ".join(
        part.strip()
        for part in [body.get("negativeTags") or body.get("negative_tags") or "", SUNO_SHORT_NEGATIVE_TAGS if custom_mode else ""]
        if str(part or "").strip()
    )
    return {
        "uploadUrl": body.get("uploadUrl", "").strip(),
        "prompt": prompt[:700] if prompt else "",
        "style": style[:1000],
        "title": body.get("title", "翻唱")[:80],
        "customMode": bool(custom_mode),
        "instrumental": bool(body.get("instrumental", False)),
        "model": body.get("model", "V4_5"),
        "callBackUrl": "https://httpbin.org/post",
        "negativeTags": negative_tags[:1000],
        "styleWeight": float(body.get("styleWeight", 0.65)),
        "weirdnessConstraint": float(body.get("weirdnessConstraint", 0.2)),
        "audioWeight": float(body.get("audioWeight", 0.95)),
    }


def register_suno_routes(app, ctx):
    sunoapi = ctx["sunoapi"]
    download_bytes = ctx["download_bytes"]
    get_session_dir = ctx["get_session_dir"]
    call_gemini = ctx["call_gemini"]
    get_gemini_key = ctx["get_gemini_key"]

    @app.route("/api/suno-download", methods=["POST"])
    def suno_download():
        body = request.get_json()
        audio_url = body.get("audio_url", "")
        clip_id = body.get("clip_id", "")

        if not audio_url:
            return jsonify({"error": "audio_url required"}), 400

        if "audiopipe.suno.ai" in audio_url:
            m = re.search(r"item_id=([a-f0-9-]+)", audio_url)
            if m:
                audio_url = f"https://cdn1.suno.ai/{m.group(1)}.mp3"
                if not clip_id:
                    clip_id = m.group(1)

        if not clip_id:
            clip_id = re.sub(r"[^a-f0-9-]", "", audio_url.split("/")[-1].replace(".mp3", ""))[:36]

        music_dir = get_session_dir() / "music"
        music_dir.mkdir(parents=True, exist_ok=True)
        out_path = music_dir / f"{clip_id}.mp3"

        if out_path.exists():
            return jsonify({"ok": True, "filename": out_path.name})

        try:
            data = download_bytes(audio_url)
            with open(out_path, "wb") as f:
                f.write(data)
        except Exception as e:
            return jsonify({"error": f"download failed: {e}"}), 500

        return jsonify({"ok": True, "filename": out_path.name})

    @app.route("/api/suno-generate-lyrics", methods=["POST"])
    def suno_generate_lyrics():
        body = request.get_json()
        prompt = body.get("prompt", "")
        if not prompt:
            return jsonify({"error": "prompt required"}), 400
        try:
            r = sunoapi("POST", "/lyrics", json={"prompt": prompt[:200], "callBackUrl": "https://httpbin.org/post"})
            result = r.json()
        except Exception as e:
            return jsonify({"error": str(e)}), 500

        if result.get("code") != 200:
            return jsonify({"error": "lyrics submit failed", "detail": result}), 500

        task_id = result["data"]["taskId"]
        for _ in range(12):
            time.sleep(5)
            try:
                r2 = sunoapi("GET", "/lyrics/record-info", params={"taskId": task_id})
                d2 = r2.json().get("data") or {}
                if d2.get("status") == "SUCCESS":
                    items = (d2.get("response") or {}).get("data") or []
                    return jsonify({"lyrics": [{"title": i.get("title", ""), "text": i.get("text", "")} for i in items]})
                if "FAILED" in str(d2.get("status", "")):
                    return jsonify({"error": "lyrics generation failed", "detail": d2}), 500
            except Exception:
                pass
        return jsonify({"error": "timeout waiting for lyrics"}), 504

    @app.route("/api/suno-generate", methods=["POST"])
    def suno_generate():
        body = request.get_json()
        payload = build_suno_generate_payload(body)

        try:
            r = sunoapi("POST", "/generate", json=payload)
            result = r.json()
        except Exception as e:
            return jsonify({"error": str(e)}), 500

        if result.get("code") != 200:
            return jsonify({"error": "Suno submit failed", "detail": result}), 500

        task_id = result["data"]["taskId"]
        return jsonify({"task_id": task_id, "status": "IN_PROGRESS"})

    @app.route("/api/suno-status/<task_id>")
    def suno_status(task_id):
        try:
            r = sunoapi("GET", "/generate/record-info", params={"taskId": task_id})
            result = r.json()
        except Exception:
            return jsonify({
                "status": "IN_PROGRESS",
                "progress": "",
                "audio_urls": [],
                "titles": [],
                "image_urls": [],
                "durations": [],
                "done": False,
            })

        try:
            data = result.get("data") or {}
            status = data.get("status", "PENDING")
            clips = []
            resp = data.get("response") or {}
            if isinstance(resp, dict):
                clips = resp.get("sunoData") or resp.get("data") or []
            if not isinstance(clips, list):
                clips = []

            ready_clips = [
                c for c in clips
                if isinstance(c, dict) and (c.get("audioUrl") or c.get("audio_url"))
            ]
            audio_urls = [c.get("audioUrl") or c.get("audio_url", "") for c in ready_clips]
            titles = [c.get("title", "") for c in ready_clips]
            image_urls = [c.get("imageUrl") or c.get("image_url", "") for c in ready_clips]
            durations = [c.get("duration", 120) for c in ready_clips]

            done = status.upper() in ("SUCCESS", "COMPLETE", "SUCCEEDED")
            return jsonify({
                "status": status,
                "progress": "100%" if done else "...",
                "audio_urls": audio_urls,
                "titles": titles,
                "image_urls": image_urls,
                "durations": durations,
                "clip_count": len(audio_urls),
                "done": done,
            })
        except Exception as e:
            import traceback

            traceback.print_exc()
            return jsonify({"error": f"parse error: {e}", "raw": result}), 500

    @app.route("/api/generate-cover-lyrics", methods=["POST"])
    def generate_cover_lyrics():
        body = request.get_json() or {}
        idea = body.get("idea", "").strip()
        style = body.get("style", "").strip()
        max_duration = body.get("maxDuration")
        if not idea and not style:
            return jsonify({"error": "idea required"}), 400
        if not idea:
            idea = style

        duration_hint = f"歌曲总长度适合约 {max_duration} 秒的翻唱音频" if max_duration else "目标歌曲长度约 60 秒"

        style_hint = style or "不指定风格，优先顺着原曲旋律与用户表达的情绪来写"
        prompt = f"""你是一位专业中文词人。请根据用户想表达的内容，为 Suno 翻唱任务创作一首完整中文歌词，并总结 5 个好听的歌曲名候选。

用户想表达的内容：
{idea}

可选演唱感觉：
{style_hint}

【输出格式，必须严格遵守】
第一行输出主歌名（2-6个字，有意境，不要太直白），格式为：
TITLE: 歌名

第二行输出 5 个歌名候选，用中文竖线分隔，格式为：
TITLE_OPTIONS: 歌名一｜歌名二｜歌名三｜歌名四｜歌名五

然后空一行，输出完整歌词，结构如下（每个段落之间空一行）：
[Verse]
（写 2 行歌词）

[Chorus]
（写 2-3 行歌词，这是副歌，最有感染力的部分）

[End]

要求：
- {duration_hint}
- 实际歌词总行数（不含 [] 标签行）控制在 4-5 行
- 每行歌词控制在 7-14 个字
- 不要写 [Pre-Chorus]、[Bridge]、[Verse 2]、[Outro]
- 不要重复副歌，不要长前奏，不要长尾
- 最后一行必须有明确收束感，适合在 60 秒内停止
- 短歌词优先，留出换气与旋律空间
- 歌词意境、人物情绪、叙事走向必须贴合用户想表达的内容
- 5 个候选歌名都要有画面感或情绪感，像真实歌曲名（如"晚安城市""雨停之后""月光快递"）
- 候选歌名之间不要重复，避免太直白的说明文标题
- 除了 TITLE、TITLE_OPTIONS 行和歌词，不要输出任何解释或前缀"""

        gemini_key = get_gemini_key()
        if not gemini_key:
            return jsonify({"error": "Gemini API key not configured"}), 500
        gemini_body = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"maxOutputTokens": 8192, "temperature": 0.9},
        }
        try:
            result = call_gemini("gemini-2.5-pro", gemini_key, gemini_body, timeout=90)
            raw = result["candidates"][0]["content"]["parts"][0]["text"].strip()
            title = ""
            title_options = []
            lyrics = raw
            if raw.startswith("TITLE:"):
                lines = raw.splitlines()
                title = lines[0].replace("TITLE:", "").strip()
                lyric_start = 1
                if len(lines) > 1 and lines[1].startswith("TITLE_OPTIONS:"):
                    raw_options = lines[1].replace("TITLE_OPTIONS:", "").strip()
                    title_options = [
                        item.strip()
                        for item in re.split(r"[｜|,，、/]+", raw_options)
                        if item.strip()
                    ]
                    lyric_start = 2
                lyrics = "\n".join(lines[lyric_start:]).strip()
            if title and title not in title_options:
                title_options = [title] + title_options
            title_options = list(dict.fromkeys(title_options))[:5]
            return jsonify({"ok": True, "lyrics": lyrics, "title": title, "titleOptions": title_options})
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    @app.route("/api/suno-upload-cover", methods=["POST"])
    def suno_upload_cover():
        body = request.get_json() or {}
        upload_url = body.get("uploadUrl", "").strip()
        if not upload_url:
            return jsonify({"error": "uploadUrl required — must be a publicly accessible mp3 URL"}), 400
        parsed = urlparse(upload_url)
        if parsed.scheme not in ("http", "https"):
            return jsonify({"error": "uploadUrl must start with http:// or https://"}), 400
        host = (parsed.hostname or "").lower()
        if host in {"localhost", "127.0.0.1", "0.0.0.0"} or host.endswith(".local"):
            return jsonify({"error": "uploadUrl 不能是本机地址。Suno 翻唱必须使用公网可访问的 mp3 URL。"}), 400

        payload = build_suno_cover_payload(body)
        try:
            r = sunoapi("POST", "/generate/upload-cover", json=payload)
            result = r.json()
        except Exception as e:
            return jsonify({"error": str(e)}), 500

        if result.get("code") != 200:
            return jsonify({"error": "submit failed", "detail": result}), 500

        return jsonify({"ok": True, "taskId": result["data"]["taskId"]})
