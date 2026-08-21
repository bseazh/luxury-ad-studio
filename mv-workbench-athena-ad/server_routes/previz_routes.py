import base64
import json
import re
import time
import threading

from flask import jsonify, request

from server_services.video_providers import (
    ProviderAPIError,
    kie_upload_base64,
    kie_upload_file_stream,
    poll_kie_once,
    submit_kie_seedance2_video_revision,
)
from server_services.gemini_files import (
    upload_video_to_gemini,
    delete_gemini_file,
)

# 镜头语言定义：把大白话映射到固定的相机运动 + 景别。
# move: push(推/推进) pull(拉/后退) pan(摇/原地转) truck(移/横移) orbit(环绕)
# shot: close(近/特写) medium(中景) wide(远/全景)
CAMERA_MOVES = ["push", "pull", "pan", "truck", "orbit"]
CAMERA_SHOTS = ["close", "medium", "wide"]

PLAN_SYSTEM = """你是一个分镜相机助理。用户用中文大白话描述一个固定场景里的镜头和人物站位，
你要输出一段严格的 JSON（不要任何解释、不要 markdown 代码块），结构如下：
{
  "camera": {"move": "push|pull|pan|truck|orbit", "shot": "close|medium|wide", "speed": 0.0~1.0},
  "actors": [{"id": 1, "x": 左负右正(米,-3~3), "z": 近小远大(米,-3~3), "facing": 朝向角度(0正前,90朝右,180朝后,270朝左)}],
  "duration": 录制秒数(5~20),
  "note": "一句话中文说明"
}
镜头术语对照：推=push(推进靠近)，拉=pull(后退远离)，摇=pan(原地左右转头)，
移=truck(横向平移)，环绕=orbit(绕着人物转)。
景别：特写/近景=close，中景=medium，远景/全景=wide。
没说到的字段用合理默认值：move=push, shot=medium, speed=0.5, duration=15。
actors 至少给 1 个，按用户描述的人数和站位摆放。"""

# 预设动作词表：Gemini 拉片时每个关键帧只能从这里选一个动作。
# 档1 只做整体走位/转向 + 触发预设姿态（不做逐帧骨架）。
ACTION_VOCAB = [
    "stand",    # 站立不动
    "walk",     # 行走（位置在移动）
    "turn",     # 转身/转头
    "raise",    # 抬手
    "wave",     # 挥手
    "crouch",   # 蹲下
    "sit",      # 坐下
    "jump",     # 跳
    "point",    # 指向
    "lean",     # 倾身
]

ANALYZE_SYSTEM = """你是一个专业的影视拉片助理。我会给你一段视频，请你逐镜头分析它，
输出一段严格的 JSON（不要任何解释、不要 markdown 代码块），用于驱动纸片人在固定场景里复刻这段视频的运镜和走位。

输出结构：
{
  "segments": [
    {
      "start": 段落起始秒,
      "end": 段落结束秒,
      "camera": {"move": "push|pull|pan|truck|orbit|static", "shot": "close|medium|wide"},
      "actors": [
        {
          "id": 1,
          "desc": "一句话外貌描述(用于跨段保持身份, 如:红衣短发女)",
          "keyframes": [
            {"t": 段内相对秒, "x": 左负右正(-3~3), "z": 近小远大(-3~3), "facing": 朝向(0正前,90右,180后,270左), "action": "动作词"}
          ]
        }
      ]
    }
  ],
  "summary": "整段视频一句话中文概述"
}

严格规则：
1. 分段要尽量"粗"：优先按镜头/段落切，每段 8~15 秒，不要切成大量 1~3 秒的碎段。整段视频通常 3~10 段就够。
2. camera.move 只能从这6个里选：push(推进) pull(后退) pan(摇/转头) truck(横移) orbit(环绕) static(不动)。
3. action 只能从这个词表里选，不要自创：%s。
4. 每个 actor 给 3~6 个 keyframe 即可（段首、关键动作点、段尾），不要逐拍铺满，我们只要宏观走位+运镜趋势。
5. 用 id + desc 在不同 segment 里保持同一个人的身份一致，不要张冠李戴。
6. 坐标是固定场景里的俯视坐标：x 左负右正，z 近小远大，单位米，范围 -3~3。
7. facing 是人物面朝方向的角度。
8. 只描述画面里真实可见的人物和运镜，看不清就用合理估计，不要编造不存在的人。
9. 如果人物很多(如群舞)，最多保留 5 个主要人物(主角 + 主要伴舞)，次要的省略。
10. 必须输出完整合法的 JSON，宁可少写几段也要保证结尾闭合，绝不能截断。""" % "/".join(ACTION_VOCAB)

ACTION_SET = set(ACTION_VOCAB)
CAMERA_MOVES_ANALYZE = CAMERA_MOVES + ["static"]


def _extract_json(text):
    """从 Gemini 返回里抠出 JSON 对象，容忍 markdown 代码块。"""
    if not text:
        return None
    text = text.strip()
    text = re.sub(r"^```(?:json)?", "", text).strip()
    text = re.sub(r"```$", "", text).strip()
    m = re.search(r"\{.*\}", text, re.DOTALL)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


def _clamp(v, lo, hi, default):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v))


def _normalize_plan(plan):
    """把 Gemini 的输出兜底成前端可直接吃的结构。"""
    cam = plan.get("camera") or {}
    move = cam.get("move")
    if move not in CAMERA_MOVES:
        move = "push"
    shot = cam.get("shot")
    if shot not in CAMERA_SHOTS:
        shot = "medium"
    speed = _clamp(cam.get("speed"), 0.0, 1.0, 0.5)

    actors = []
    raw_actors = plan.get("actors")
    if isinstance(raw_actors, list):
        for i, a in enumerate(raw_actors):
            if not isinstance(a, dict):
                continue
            actors.append({
                "id": a.get("id") if isinstance(a.get("id"), int) else i + 1,
                "x": _clamp(a.get("x"), -3, 3, 0),
                "z": _clamp(a.get("z"), -3, 3, 0),
                "facing": _clamp(a.get("facing"), 0, 360, 0),
            })
    if not actors:
        actors = [{"id": 1, "x": 0, "z": 0, "facing": 0}]

    duration = int(_clamp(plan.get("duration"), 5, 20, 15))
    note = plan.get("note") if isinstance(plan.get("note"), str) else ""
    return {
        "camera": {"move": move, "shot": shot, "speed": speed},
        "actors": actors,
        "duration": duration,
        "note": note,
    }


def _normalize_timeline(raw):
    """把 Gemini 拉片输出兜底成前端可播放的时间线。
    强制每段≤15s、动作在词表内、坐标夹紧。"""
    out_segments = []
    raw_segments = raw.get("segments") if isinstance(raw, dict) else None
    if not isinstance(raw_segments, list):
        raw_segments = []

    for seg in raw_segments:
        if not isinstance(seg, dict):
            continue
        start = _clamp(seg.get("start"), 0, 100000, 0)
        end = _clamp(seg.get("end"), 0, 100000, start + 5)
        if end <= start:
            end = start + 5
        # 二次切分：超过15s的段拆成多段
        chunks = []
        s = start
        while s < end:
            e = min(s + 15, end)
            chunks.append((s, e))
            s = e

        cam = seg.get("camera") or {}
        move = cam.get("move")
        if move not in CAMERA_MOVES_ANALYZE:
            move = "static"
        shot = cam.get("shot")
        if shot not in CAMERA_SHOTS:
            shot = "medium"

        actors = _normalize_actors_kf(seg.get("actors"))

        for (cs, ce) in chunks:
            seg_len = ce - cs
            out_segments.append({
                "start": round(cs, 2),
                "end": round(ce, 2),
                "duration": round(seg_len, 2),
                "camera": {"move": move, "shot": shot},
                "actors": _reslice_actors(actors, cs - start, seg_len),
            })

    if not out_segments:
        out_segments = [{
            "start": 0, "end": 10, "duration": 10,
            "camera": {"move": "static", "shot": "medium"},
            "actors": [{"id": 1, "desc": "", "keyframes": [
                {"t": 0, "x": 0, "z": 0, "facing": 0, "action": "stand"},
                {"t": 10, "x": 0, "z": 0, "facing": 0, "action": "stand"},
            ]}],
        }]
    summary = raw.get("summary") if isinstance(raw.get("summary"), str) else ""
    return {"segments": out_segments, "summary": summary}


def _normalize_actors_kf(raw_actors):
    actors = []
    if not isinstance(raw_actors, list):
        return actors
    for i, a in enumerate(raw_actors):
        if not isinstance(a, dict):
            continue
        kfs = []
        for kf in (a.get("keyframes") or []):
            if not isinstance(kf, dict):
                continue
            action = kf.get("action")
            if action not in ACTION_SET:
                action = "stand"
            kfs.append({
                "t": _clamp(kf.get("t"), 0, 15, 0),
                "x": _clamp(kf.get("x"), -3, 3, 0),
                "z": _clamp(kf.get("z"), -3, 3, 0),
                "facing": _clamp(kf.get("facing"), 0, 360, 0),
                "action": action,
            })
        if not kfs:
            kfs = [{"t": 0, "x": 0, "z": 0, "facing": 0, "action": "stand"}]
        kfs.sort(key=lambda k: k["t"])
        actors.append({
            "id": a.get("id") if isinstance(a.get("id"), int) else i + 1,
            "desc": a.get("desc") if isinstance(a.get("desc"), str) else "",
            "keyframes": kfs,
        })
    return actors


def _reslice_actors(actors, offset, seg_len):
    """把原段关键帧按子段窗口 [offset, offset+seg_len] 裁剪并重设 t 起点。"""
    result = []
    for a in actors:
        kfs = [dict(k) for k in a["keyframes"] if offset - 0.01 <= k["t"] <= offset + seg_len + 0.01]
        if not kfs:
            kfs = [dict(a["keyframes"][0])]
        for k in kfs:
            k["t"] = round(max(0, k["t"] - offset), 2)
        result.append({"id": a["id"], "desc": a["desc"], "keyframes": kfs})
    return result


def register_previz_routes(app, ctx):
    get_gemini_key = ctx["get_gemini_key"]
    call_gemini = ctx["call_gemini"]
    get_kie_key = ctx["get_kie_key"]
    lax_session = ctx["lax_session"]
    get_session_dir = ctx["get_session_dir"]

    previz_tasks = {}
    previz_lock = threading.Lock()

    @app.route("/api/previz/plan", methods=["POST"])
    def previz_plan():
        body = request.get_json() or {}
        text = (body.get("text") or "").strip()
        if not text:
            return jsonify({"error": "缺少 text（大白话描述）"}), 400
        gemini_key = body.get("gemini_key", "") or get_gemini_key()
        if not gemini_key:
            return jsonify({"error": "未配置 Gemini API key"}), 400

        gemini_body = {
            "contents": [{
                "role": "user",
                "parts": [{"text": f"{PLAN_SYSTEM}\n\n用户描述：{text}"}],
            }],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 2048},
        }
        try:
            result = call_gemini("gemini-2.5-pro", gemini_key, gemini_body, timeout=120)
        except Exception as e:
            return jsonify({"error": f"Gemini 调用失败: {e}"}), 500

        try:
            parts = result["candidates"][0]["content"]["parts"]
            raw = next((p["text"] for p in parts if "text" in p and not p.get("thought")), "")
        except (KeyError, IndexError, TypeError):
            raw = ""
        plan = _extract_json(raw)
        if plan is None:
            return jsonify({"error": "解析失败", "raw_text": raw[:500]}), 502
        return jsonify({"ok": True, "plan": _normalize_plan(plan)})

    @app.route("/api/previz/analyze", methods=["POST"])
    def previz_analyze():
        """拉片：接收本地视频 → 上传 Gemini Files API → 让 Gemini 拉片
        → 返回时间线 JSON(多段≤15s, 每段镜头+走位+预设动作)。"""
        gemini_key = request.form.get("gemini_key", "") or get_gemini_key()
        if not gemini_key:
            return jsonify({"error": "未配置 Gemini API key"}), 400
        video_file = request.files.get("video")
        if video_file is None:
            return jsonify({"error": "缺少视频文件 video"}), 400

        # 存到 session 临时目录再上传
        tmp_dir = get_session_dir() / "previz_analyze"
        tmp_dir.mkdir(parents=True, exist_ok=True)
        safe = re.sub(r"[^\w.\-]", "_", video_file.filename or "clip.mp4")
        tmp_path = tmp_dir / f"{int(time.time())}_{safe}"
        video_file.save(str(tmp_path))

        file_info = None
        try:
            file_info = upload_video_to_gemini(
                str(tmp_path), gemini_key, session_factory=lax_session
            )
        except Exception as e:
            return jsonify({"error": f"视频上传 Gemini 失败: {e}"}), 502

        gemini_body = {
            "contents": [{
                "role": "user",
                "parts": [
                    {"text": ANALYZE_SYSTEM},
                    {"fileData": {"fileUri": file_info["uri"], "mimeType": file_info["mime"]}},
                ],
            }],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 32768},
        }
        try:
            result = call_gemini("gemini-2.5-pro", gemini_key, gemini_body, timeout=300)
        except Exception as e:
            return jsonify({"error": f"Gemini 拉片失败: {e}"}), 500
        finally:
            if file_info:
                delete_gemini_file(file_info["name"], gemini_key, session_factory=lax_session)
            try:
                tmp_path.unlink()
            except Exception:
                pass

        try:
            cand = result["candidates"][0]
            parts = cand["content"]["parts"]
            raw = next((p["text"] for p in parts if "text" in p and not p.get("thought")), "")
        except (KeyError, IndexError, TypeError):
            cand = {}
            raw = ""
        data = _extract_json(raw)
        if data is None:
            return jsonify({
                "error": "拉片解析失败",
                "finishReason": cand.get("finishReason", ""),
                "raw_len": len(raw),
                "raw_text": raw[:800],
            }), 502
        return jsonify({"ok": True, "timeline": _normalize_timeline(data)})

    @app.route("/api/previz/render", methods=["POST"])
    def previz_render():
        """接收前端录制的 previz 视频，喂给 SeedDance 2 video-revision。
        previz 视频提供相机运动，角色参考图提供外观。"""
        kie_key = request.form.get("kie_key", "") or get_kie_key()
        if not kie_key:
            return jsonify({"error": "未配置 KIE API key"}), 400
        video_file = request.files.get("video")
        if video_file is None:
            return jsonify({"error": "缺少录制视频文件 video"}), 400
        prompt = (request.form.get("prompt") or "").strip()
        aspect_ratio = request.form.get("aspect_ratio", "16:9")
        image_b64 = request.form.get("image_b64", "")
        image_mime = request.form.get("image_mime", "image/jpeg")

        session = lax_session()
        sess_name = get_session_dir().name
        try:
            video_url = kie_upload_file_stream(
                session, video_file.stream, "previz.webm", kie_key, sess_name, "videos"
            )
        except Exception as e:
            return jsonify({"error": f"previz 视频上传失败: {e}"}), 502

        image_urls = []
        if image_b64:
            try:
                image_urls.append(
                    kie_upload_base64(session, image_b64, image_mime, "char_ref.jpg", kie_key, sess_name)
                )
            except Exception as e:
                return jsonify({"error": f"角色参考图上传失败: {e}"}), 502

        try:
            task_id, _ = submit_kie_seedance2_video_revision(
                session, kie_key, prompt, [video_url], image_urls, aspect_ratio=aspect_ratio
            )
        except ProviderAPIError as e:
            return jsonify({"error": str(e), "detail": e.detail}), 502
        except Exception as e:
            return jsonify({"error": f"提交失败: {e}"}), 502

        with previz_lock:
            previz_tasks[task_id] = {"status": "RUNNING", "createdAt": time.time()}
        return jsonify({"ok": True, "taskId": task_id, "videoUrl": video_url})

    @app.route("/api/previz/render/<task_id>")
    def previz_render_status(task_id):
        kie_key = request.args.get("kie_key", "") or get_kie_key()
        if not kie_key:
            return jsonify({"error": "未配置 KIE API key"}), 400
        session = lax_session()
        try:
            st = poll_kie_once(session, task_id, kie_key)
        except Exception as e:
            return jsonify({"error": f"查询失败: {e}"}), 502
        return jsonify({
            "ok": True,
            "taskId": task_id,
            "status": st["status"],
            "videoUrl": st.get("video_url", ""),
            "progress": st.get("progress"),
            "error": st.get("error", ""),
        })
