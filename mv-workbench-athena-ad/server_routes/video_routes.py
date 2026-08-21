import json
import re
import time
from pathlib import Path

from flask import jsonify, request

from server_services.config_store import get_bailian_key, get_kie_key, get_volcengine_key, get_volcengine_model, get_openai_next_key, get_openai_next_base_url, get_openai_next_model, get_openai_next_resolution
from server_services.public_upload import public_upload_enabled, upload_public_file, upload_public_reference
from server_services.task_supervisor import TaskSupervisor
from server_services.video_providers import (
    BAILIAN_MODEL,
    KIE_SEEDANCE2_MODEL,
    VOLCENGINE_SEEDANCE2_MODEL,
    OPENAI_NEXT_MODEL,
    ProviderAPIError,
    build_bailian_payload,
    build_bailian_payload_from_urls,
    build_volcengine_seedance2_payload,
    build_openai_next_seedance2_payload,
    build_openai_next_seedance2_r2v_payload,
    kie_upload_base64,
    kie_upload_file_stream,
    poll_bailian_once,
    poll_kie_once,
    poll_volcengine_once,
    poll_openai_next_once,
    submit_bailian,
    submit_kie_seedance2,
    submit_kie_seedance2_video_revision,
    submit_volcengine_seedance2,
    submit_openai_next_seedance2,
    submit_openai_next_seedance2_r2v,
    upload_bailian_base64_reference,
)

KIE_CLEAN_STORYBOARD_GUARD = (
    "极其重要的规则——故事板标注过滤：故事板参考图中的红色箭头、蓝色箭头、橙色标记、"
    "颜色标记、手写注释、面板编号、标题文字、边框和制作说明都只是导演标注层，"
    "绝对不能出现在最终视频画面中。最终视频必须是干净的真实场景，"
    "不包含任何文字、字幕、标签、箭头、UI、指示线或说明性符号。"
    "如果你在故事板图中看到箭头或文字标注，那是给导演看的参考，不是视频内容。\n\n"
)


def maybe_public_ref(ref, session_name):
    if ref.get("url"):
        return {**ref, "base64": ""}
    b64 = ref.get("base64") or ""
    if not b64 or not public_upload_enabled():
        return ref
    url = upload_public_reference(
        b64,
        name=ref.get("label") or ref.get("name") or ref.get("role") or "reference",
        mime=ref.get("mime") or "image/jpeg",
        session_name=session_name,
    )
    return {**ref, "url": url, "base64": ""}


def maybe_public_refs(refs, session_name):
    if not public_upload_enabled():
        return refs
    return [maybe_public_ref(ref, session_name) for ref in refs]


def public_or_provider_image_url(ref, session_name, provider_upload):
    if ref.get("url"):
        return ref.get("url")
    b64 = ref.get("base64") or ""
    if not b64:
        return ""
    if public_upload_enabled():
        return upload_public_reference(
            b64,
            name=ref.get("label") or ref.get("name") or ref.get("role") or "reference",
            mime=ref.get("mime") or "image/jpeg",
            session_name=session_name,
        )
    return provider_upload(b64, ref.get("mime") or "image/jpeg", ref.get("filename") or "reference.jpg")

KIE_VIDEO_REVISION_GUARD = (
    "这是对已有视频的定向修改任务。必须以参考视频为主，保留原视频的角色身份、场景关系、"
    "镜头节奏、故事板顺序和整体构图，只根据用户修改意见做必要调整。不要重写整段视频，"
    "不要改变角色核心外貌，不要加入无关新人物或新场景。最终视频必须干净，不包含任何文字、"
    "字幕、标签、箭头、UI、边框、指示线或制作标注。\n\n"
)


def provider_error_status(exc):
    if exc.status_code == 400 and isinstance(exc.detail, dict) and exc.detail.get("code") == "Arrearage":
        return 402
    if 400 <= exc.status_code < 500:
        return 400
    return 502


def is_quota_exhausted_error(value):
    text = str(value or "")
    return any(token in text for token in ("额度已用尽", "余额不足", "quota", "insufficient", "Arrearage"))


def register_video_routes(app, ctx):
    lax_session = ctx["lax_session"]
    download_bytes = ctx["download_bytes"]
    get_session_dir = ctx["get_session_dir"]
    projects_dir = ctx["projects_dir"]
    output_dir = ctx["output_dir"]
    get_tasks = ctx["get_tasks"]
    set_task = ctx["set_task"]
    save_tasks = ctx["save_tasks"]
    supervisor = ctx.get("task_supervisor") or TaskSupervisor()
    register_project_activation_callback = ctx.get("register_project_activation_callback")
    prompts_dir = Path(ctx.get("prompts_dir") or Path(__file__).resolve().parents[1] / "prompts")

    def fill_prompt_template(name: str, **values) -> str:
        text = (prompts_dir / f"{name}.md").read_text(encoding="utf-8")
        for key, value in values.items():
            text = text.replace("{{" + key + "}}", str(value))
        return text

    def download_task_video(video_url: str, task_id: str) -> str:
        out_path = get_session_dir() / "video" / f"{task_id}.mp4"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        data = download_bytes(video_url, max_bytes=500 * 1024 * 1024, timeout=180)
        out_path.write_bytes(data)
        return f"{task_id}.mp4"

    def find_local_video(filename: str) -> Path | None:
        safe_name = Path(str(filename or "")).name
        if not safe_name:
            return None
        session_dir = get_session_dir()
        for subdir in ("video", ""):
            candidate = session_dir / subdir / safe_name if subdir else session_dir / safe_name
            if candidate.exists() and candidate.is_file():
                return candidate
        for root in (projects_dir, output_dir):
            if not root.exists():
                continue
            for proj in sorted(root.iterdir(), reverse=True):
                if not proj.is_dir():
                    continue
                for subdir in ("video", ""):
                    candidate = proj / subdir / safe_name if subdir else proj / safe_name
                    if candidate.exists() and candidate.is_file():
                        return candidate
        return None

    def _sanitize_video_prompt_for_silent_video(prompt: str, duration: int | None = None) -> str:
        text = str(prompt or "").strip()
        text = re.sub(
            r"^[^\n。；;]*(?:BGM|背景音乐|配乐|soundtrack|background music)[^\n。；;]*(?:[\n。；;]|$)",
            "",
            text,
            flags=re.IGNORECASE | re.MULTILINE,
        )
        text = re.sub(
            r"(?:，|,|。|；|;)?[^。；;\n]*(?:不要生成|无需|不需要|无)(?:任何)?(?:BGM|背景音乐|配乐|音频|声音|soundtrack|background music)[^。；;\n]*(?:。|；|;)?",
            "",
            text,
            flags=re.IGNORECASE,
        )
        if duration:
            text = re.sub(r"\d+\s*(?:秒|s)\s*视频", f"{duration} 秒视频", text, flags=re.IGNORECASE)
            text = re.sub(r"压缩到\s*\d+\s*(?:秒|s)", f"压缩到 {duration} 秒", text, flags=re.IGNORECASE)
        text = re.sub(r"\n{3,}", "\n\n", text)
        return text.strip()

    def build_video_revision_prompt(original_prompt: str, revision_note: str, segment_label: str = "") -> str:
        original_prompt = _sanitize_video_prompt_for_silent_video(original_prompt, duration=10)
        revision_note = _sanitize_video_prompt_for_silent_video(revision_note, duration=10)
        return (
            KIE_CLEAN_STORYBOARD_GUARD
            + KIE_VIDEO_REVISION_GUARD
            + f"段落：{segment_label or '未命名段落'}\n\n"
            + "时长要求：生成 10 秒视频；不要按原视频提示词中的 15 秒或其他时长执行。\n"
            + "音频要求：只生成无声画面，不要生成 BGM、背景音乐、配乐、音效或任何音频。\n\n"
            + "原视频提示词：\n"
            + (original_prompt or "（无原提示词）").strip()
            + "\n\n用户修改意见：\n"
            + revision_note.strip()
            + "\n\n执行要求：以参考视频为第一优先级，故事板图、角色图和环境图只用于校准构图、身份、世界观与材质。"
              "只修改用户指出的问题，其余内容尽量保持原样。"
        )

    @app.route("/api/generate-video", methods=["POST"])
    def generate_video():
        body = request.get_json(silent=True) or {}
        storyboard_b64 = body.get("storyboardBase64")
        storyboard_mime = body.get("storyboardMime", "image/jpeg")
        storyboard_url = body.get("storyboardUrl") or ""
        storyboard_refs = body.get("storyboardRefs") or []
        character_b64 = body.get("characterBase64")
        character_mime = body.get("characterMime", "image/jpeg")
        character_url = body.get("characterUrl") or ""
        character_refs = body.get("characterRefs") or []
        environment_b64 = body.get("environmentBase64") or ""
        environment_mime = body.get("environmentMime", "image/jpeg")
        environment_url = body.get("environmentUrl") or ""
        prop_refs = body.get("propRefs") or []
        prompt = body.get("prompt", "")
        try:
            duration = int(body.get("duration", 15))
        except (TypeError, ValueError):
            return jsonify({"error": "视频时长参数无效", "detail": body.get("duration")}), 400
        ratio = body.get("ratio", "16:9")
        provider = body.get("provider", "openai-next-seedance2")
        resolution = body.get("resolution") or get_openai_next_resolution() or "720p"

        if provider == "openai-next-seedance2":
            return generate_openai_next_seedance2_video(
                prompt,
                duration,
                ratio,
                resolution,
                storyboard_b64=storyboard_b64,
                storyboard_mime=storyboard_mime,
                storyboard_url=storyboard_url,
                storyboard_refs=storyboard_refs,
                character_b64=character_b64,
                character_mime=character_mime,
                character_url=character_url,
                character_refs=character_refs,
                environment_b64=environment_b64,
                environment_mime=environment_mime,
                environment_url=environment_url,
                prop_refs=prop_refs,
            )

        if not storyboard_b64 or not character_b64:
            return jsonify({"error": "需要故事板图和角色图"}), 400
        if provider in ("kie-seedance2", "kie-omni"):
            return generate_kie_seedance2_video(
                storyboard_b64,
                storyboard_mime,
                character_b64,
                character_mime,
                prompt,
                duration,
                ratio,
                character_refs,
                environment_b64,
                environment_mime,
                prop_refs,
            )
        if provider == "volcengine-seedance2":
            return generate_volcengine_seedance2_video(
                storyboard_b64,
                storyboard_mime,
                character_b64,
                character_mime,
                prompt,
                duration,
                ratio,
                character_refs,
                environment_b64,
                environment_mime,
                prop_refs,
            )

        bailian_key = get_bailian_key()
        if not bailian_key:
            return jsonify({"error": "未配置百炼 API Key。请在 config.json 中设置 bailian_api_key。"}), 400

        if not prompt.strip():
            prompt = fill_prompt_template("video-default-bailian", duration=duration)

        try:
            session = lax_session()
            session_name = get_session_dir().name
            def bailian_ref_url(b64, mime, filename):
                return upload_bailian_base64_reference(session, bailian_key, b64, mime, Path(filename).stem)

            media_refs = []
            storyboard_ref = {
                "label": "故事板参考图",
                "base64": storyboard_b64,
                "mime": storyboard_mime,
                "filename": "storyboard.jpg",
            }
            media_refs.append({
                "label": "故事板参考图",
                "url": public_or_provider_image_url(storyboard_ref, session_name, bailian_ref_url),
            })
            for idx, ref in enumerate(prop_refs[:4], start=1):
                b64 = ref.get("base64") or ""
                if not b64:
                    continue
                ref = {
                    **ref,
                    "label": f"道具【{ref.get('name') or '道具' + str(idx)}】参考图",
                    "filename": f"prop_{idx}.jpg",
                }
                media_refs.append({
                    "label": ref["label"],
                    "url": public_or_provider_image_url(ref, session_name, bailian_ref_url),
                })
            refs = character_refs or []
            if refs:
                for idx, ref in enumerate(refs[:3], start=1):
                    b64 = ref.get("base64") or ""
                    if not b64:
                        continue
                    ref = {
                        **ref,
                        "label": f"角色【{ref.get('name') or '角色' + str(idx)}】参考图",
                        "filename": f"character_{idx}.jpg",
                    }
                    media_refs.append({
                        "label": ref["label"],
                        "url": public_or_provider_image_url(ref, session_name, bailian_ref_url),
                    })
            else:
                character_ref = {
                    "label": "主角色参考图",
                    "base64": character_b64,
                    "mime": character_mime,
                    "filename": "character.jpg",
                }
                media_refs.append({
                    "label": "主角色参考图",
                    "url": public_or_provider_image_url(character_ref, session_name, bailian_ref_url),
                })
            if environment_b64:
                environment_ref = {
                    "label": "环境参考图",
                    "base64": environment_b64,
                    "mime": environment_mime,
                    "filename": "environment.jpg",
                }
                media_refs.append({
                    "label": "环境参考图",
                    "url": public_or_provider_image_url(environment_ref, session_name, bailian_ref_url),
                })
            payload = build_bailian_payload_from_urls(prompt, media_refs, duration, ratio)
            payload_bytes = len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))
            print(
                f"[generate-video] submit model={BAILIAN_MODEL} duration={duration} ratio={ratio} "
                f"storyboard_b64={len(storyboard_b64)} character_refs={len(character_refs) or 1} "
                f"environment_ref={bool(environment_b64)} media_urls={len(media_refs)} "
                f"ref_transport={'public-url' if public_upload_enabled() else 'bailian-upload'} payload={payload_bytes}",
                flush=True,
            )
            task_id, _result = submit_bailian(session, bailian_key, payload)
        except ProviderAPIError as e:
            print(f"[generate-video] provider exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e), "detail": e.detail, "provider": e.provider}), provider_error_status(e)
        except Exception as e:
            print(f"[generate-video] submit exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e)}), 500

        set_task(task_id, status="PENDING", submitted_at=time.strftime("%H:%M:%S"), provider="bailian", resolution="720p")
        start_polling_task(task_id, "bailian", bailian_key)
        return jsonify({"task_id": task_id, "status": "PENDING", "provider": "bailian", "resolution": "720p"})

    def generate_openai_next_seedance2_video(
        prompt,
        duration,
        ratio,
        resolution="720p",
        storyboard_b64="",
        storyboard_mime="image/jpeg",
        storyboard_url="",
        storyboard_refs=None,
        character_b64="",
        character_mime="image/jpeg",
        character_url="",
        character_refs=None,
        environment_b64="",
        environment_mime="image/jpeg",
        environment_url="",
        prop_refs=None,
    ):
        api_key = get_openai_next_key()
        if not api_key:
            return jsonify({"error": "未配置 openai-next API Key。请在 config.json 中设置 openai_next_api_key，或设置 OPENAI_NEXT_API_KEY 环境变量。"}), 400

        if not prompt.strip():
            prompt = fill_prompt_template("video-default-bailian", duration=duration)
        prompt = _sanitize_video_prompt_for_silent_video(prompt, duration=duration)
        prompt = (
            "生成一段无声商品广告视频。只输出画面，不要生成 BGM、背景音乐、配乐、音效、旁白、人声、字幕、UI、Logo 或水印。\n"
            "请严格遵循下面分镜提示词的视觉内容、运镜、材质、光影和节奏。\n\n"
            + prompt.strip()
        )
        model = get_openai_next_model() or OPENAI_NEXT_MODEL
        base_url = get_openai_next_base_url()
        refs = []
        for idx, ref in enumerate((storyboard_refs or [])[:6], start=1):
            if ref.get("url") or ref.get("base64"):
                refs.append({"label": f"分镜参考图 storyboard {idx}: {ref.get('name') or ''}".strip(), "url": ref.get("url") or "", "base64": ref.get("base64") or "", "mime": ref.get("mime") or storyboard_mime, "role": "storyboard_reference"})
        if (storyboard_url or storyboard_b64) and not refs:
            refs.append({"label": "故事板参考图 storyboard", "url": storyboard_url, "base64": storyboard_b64 or "", "mime": storyboard_mime, "role": "storyboard_reference"})
        for idx, ref in enumerate((prop_refs or [])[:4], start=1):
            if ref.get("url") or ref.get("base64"):
                refs.append({"label": f"道具参考图 prop {idx}: {ref.get('name') or ''}".strip(), "url": ref.get("url") or "", "base64": ref.get("base64") or "", "mime": ref.get("mime") or "image/jpeg", "role": "prop_reference"})
        char_refs = character_refs or []
        if char_refs:
            for idx, ref in enumerate(char_refs[:3], start=1):
                if ref.get("url") or ref.get("base64"):
                    refs.append({"label": f"人物参考图 character {idx}: {ref.get('name') or ''}".strip(), "url": ref.get("url") or "", "base64": ref.get("base64") or "", "mime": ref.get("mime") or character_mime, "role": "character_reference"})
        elif character_url or character_b64:
            refs.append({"label": "主人物参考图 character", "url": character_url, "base64": character_b64 or "", "mime": character_mime, "role": "character_reference"})
        if environment_url or environment_b64:
            refs.append({"label": "环境参考图 environment", "url": environment_url, "base64": environment_b64 or "", "mime": environment_mime, "role": "environment_reference"})

        if refs:
            refs = maybe_public_refs(refs, get_session_dir().name)
            payload = build_openai_next_seedance2_r2v_payload(
                prompt,
                refs,
                model=model,
                duration=duration,
                ratio=ratio,
                resolution=resolution or "720p",
            )
            submit_fn = submit_openai_next_seedance2_r2v
            mode = "reference-to-video"
        else:
            payload = build_openai_next_seedance2_payload(
                prompt,
                model=model,
                duration=duration,
                ratio=ratio,
                resolution=resolution or "720p",
            )
            submit_fn = submit_openai_next_seedance2
            mode = "prompt-to-video"
        try:
            session = lax_session()
            print(
                f"[generate-video] submit provider=openai-next-seedance2 model={model} "
                f"mode={mode} duration={duration} resolution={resolution or '720p'} ratio={ratio} refs={len(refs)} "
                f"ref_transport={'public-url' if refs else 'none'}",
                flush=True,
            )
            task_id, result = submit_fn(session, api_key, base_url, payload)
        except ProviderAPIError as e:
            print(f"[generate-video] openai-next provider exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e), "detail": e.detail, "provider": e.provider}), provider_error_status(e)
        except Exception as e:
            print(f"[generate-video] openai-next submit exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e)}), 500

        set_task(
            task_id,
            status="PENDING",
            submitted_at=time.strftime("%H:%M:%S"),
            provider="openai-next-seedance2",
            model=model,
            resolution=resolution or "720p",
            mode=mode,
            refs=len(refs),
            detail=result,
        )
        start_polling_task(task_id, "openai-next-seedance2", api_key)
        return jsonify({"task_id": task_id, "status": "PENDING", "provider": "openai-next-seedance2", "resolution": resolution or "720p"})

    def generate_kie_seedance2_video(
        storyboard_b64,
        storyboard_mime,
        character_b64,
        character_mime,
        prompt,
        duration,
        ratio,
        character_refs=None,
        environment_b64="",
        environment_mime="image/jpeg",
        prop_refs=None,
    ):
        kie_key = get_kie_key()
        if not kie_key:
            return jsonify({"error": "未配置 KIE API Key。请在 config.json 中设置 kie_api_key。"}), 400

        duration = max(1, int(duration or 15))
        aspect_ratio = "9:16" if ratio == "9:16" else "16:9"

        if not prompt.strip():
            prompt = fill_prompt_template("video-default-kie", duration=duration)
        prompt = KIE_CLEAN_STORYBOARD_GUARD + prompt.strip()

        try:
            task_seed = str(int(time.time()))
            session = lax_session()
            session_name = get_session_dir().name
            def kie_ref_url(b64, mime, filename):
                return kie_upload_base64(session, b64, mime, filename, kie_key, session_name)

            storyboard_url = public_or_provider_image_url(
                {
                    "label": "故事板参考图",
                    "base64": storyboard_b64,
                    "mime": storyboard_mime,
                    "filename": f"{task_seed}_storyboard.jpg",
                },
                session_name,
                kie_ref_url,
            )
            character_urls = []
            refs = character_refs or []
            if refs:
                for idx, ref in enumerate(refs[:3], start=1):
                    b64 = ref.get("base64") or ""
                    if not b64:
                        continue
                    mime = ref.get("mime") or character_mime
                    character_urls.append(public_or_provider_image_url(
                        {
                            **ref,
                            "label": f"角色【{ref.get('name') or '角色' + str(idx)}】参考图",
                            "mime": mime,
                            "filename": f"{task_seed}_character_{idx}.jpg",
                        },
                        session_name,
                        kie_ref_url,
                    ))
            if not character_urls:
                character_urls.append(public_or_provider_image_url(
                    {
                        "label": "主角色参考图",
                        "base64": character_b64,
                        "mime": character_mime,
                        "filename": f"{task_seed}_character.jpg",
                    },
                    session_name,
                    kie_ref_url,
                ))
            environment_urls = []
            if environment_b64:
                environment_urls.append(public_or_provider_image_url(
                    {
                        "label": "环境参考图",
                        "base64": environment_b64,
                        "mime": environment_mime,
                        "filename": f"{task_seed}_environment.jpg",
                    },
                    session_name,
                    kie_ref_url,
                ))
            prop_urls = []
            for idx, ref in enumerate((prop_refs or [])[:4], start=1):
                b64 = ref.get("base64") or ""
                if not b64:
                    continue
                prop_urls.append(public_or_provider_image_url(
                    {
                        **ref,
                        "label": f"道具【{ref.get('name') or '道具' + str(idx)}】参考图",
                        "filename": f"{task_seed}_prop_{idx}.jpg",
                    },
                    session_name,
                    kie_ref_url,
                ))
            print(
                f"[generate-video] submit provider=kie-seedance2 model={KIE_SEEDANCE2_MODEL} "
                f"mode=reference-to-video duration={duration} resolution=720p ratio={aspect_ratio} "
                f"storyboard_b64={len(storyboard_b64)} character_refs={len(character_urls)} "
                f"environment_ref={bool(environment_urls)} prop_refs={len(prop_urls)} "
                f"ref_transport={'public-url' if public_upload_enabled() else 'kie-upload'}",
                flush=True,
            )
            task_id, _result = submit_kie_seedance2(session, kie_key, prompt, [storyboard_url, *prop_urls, *character_urls, *environment_urls], aspect_ratio, duration)
        except ProviderAPIError as e:
            print(f"[generate-video] KIE provider exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e), "detail": e.detail, "provider": e.provider}), provider_error_status(e)
        except Exception as e:
            print(f"[generate-video] KIE submit exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e)}), 500

        set_task(task_id, status="PENDING", submitted_at=time.strftime("%H:%M:%S"), provider="kie-seedance2")
        start_polling_task(task_id, "kie-seedance2", kie_key)
        return jsonify({"task_id": task_id, "status": "PENDING", "provider": "kie-seedance2", "resolution": "720p"})

    def generate_volcengine_seedance2_video(
        storyboard_b64,
        storyboard_mime,
        character_b64,
        character_mime,
        prompt,
        duration,
        ratio,
        character_refs=None,
        environment_b64="",
        environment_mime="image/jpeg",
        prop_refs=None,
    ):
        ark_key = get_volcengine_key()
        if not ark_key:
            return jsonify({"error": "未配置火山方舟 API Key。请在 config.json 中设置 volcengine_api_key。"}), 400

        if not prompt.strip():
            prompt = fill_prompt_template("video-default-bailian", duration=duration)
        prompt = KIE_CLEAN_STORYBOARD_GUARD + prompt.strip()

        refs = [{"label": "故事板参考图", "base64": storyboard_b64, "mime": storyboard_mime}]
        for idx, ref in enumerate((prop_refs or [])[:4], start=1):
            b64 = ref.get("base64") or ""
            if not b64:
                continue
            refs.append({
                "label": f"道具【{ref.get('name') or '道具' + str(idx)}】参考图",
                "base64": b64,
                "mime": ref.get("mime") or "image/jpeg",
            })
        char_refs = character_refs or []
        if char_refs:
            for idx, ref in enumerate(char_refs[:3], start=1):
                b64 = ref.get("base64") or ""
                if not b64:
                    continue
                refs.append({
                    "label": f"角色【{ref.get('name') or '角色' + str(idx)}】参考图",
                    "base64": b64,
                    "mime": ref.get("mime") or character_mime,
                })
        else:
            refs.append({"label": "主角色参考图", "base64": character_b64, "mime": character_mime})
        if environment_b64:
            refs.append({"label": "环境参考图", "base64": environment_b64, "mime": environment_mime})
        refs = maybe_public_refs(refs, get_session_dir().name)

        model = get_volcengine_model() or VOLCENGINE_SEEDANCE2_MODEL
        payload = build_volcengine_seedance2_payload(prompt, refs, model=model, duration=duration, ratio=ratio)
        try:
            session = lax_session()
            print(
                f"[generate-video] submit provider=volcengine-seedance2 model={model} "
                f"duration={duration} resolution=720p ratio={ratio} refs={len(refs)}",
                flush=True,
            )
            task_id, _result = submit_volcengine_seedance2(session, ark_key, payload)
        except ProviderAPIError as e:
            print(f"[generate-video] Volcengine provider exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e), "detail": e.detail, "provider": e.provider}), provider_error_status(e)
        except Exception as e:
            print(f"[generate-video] Volcengine submit exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e)}), 500

        set_task(
            task_id,
            status="PENDING",
            submitted_at=time.strftime("%H:%M:%S"),
            provider="volcengine-seedance2",
            model=model,
            resolution="720p",
        )
        start_polling_task(task_id, "volcengine-seedance2", ark_key)
        return jsonify({"task_id": task_id, "status": "PENDING", "provider": "volcengine-seedance2", "resolution": "720p"})

    @app.route("/api/revise-video", methods=["POST"])
    def revise_video():
        body = request.get_json() or {}
        seg_id = body.get("segmentId", "")
        segment_label = body.get("segmentLabel", seg_id)
        video_filename = body.get("videoFilename", "")
        original_prompt = body.get("originalPrompt", "")
        revision_note = body.get("revisionNote", "")
        storyboard_b64 = body.get("storyboardBase64")
        storyboard_mime = body.get("storyboardMime", "image/jpeg")
        character_b64 = body.get("characterBase64")
        character_mime = body.get("characterMime", "image/jpeg")
        environment_b64 = body.get("environmentBase64")
        environment_mime = body.get("environmentMime", "image/jpeg")
        ratio = body.get("ratio", "16:9")

        if not revision_note.strip():
            return jsonify({"error": "请填写视频修改意见"}), 400
        if not video_filename:
            return jsonify({"error": "缺少原视频文件名"}), 400
        if not storyboard_b64 or not character_b64:
            return jsonify({"error": "需要故事板图和角色图"}), 400

        video_path = find_local_video(video_filename)
        if not video_path:
            return jsonify({"error": "找不到原视频文件", "detail": video_filename}), 404

        kie_key = get_kie_key()
        if not kie_key:
            return jsonify({"error": "未配置 KIE API Key。请在 config.json 中设置 kie_api_key。"}), 400

        aspect_ratio = "9:16" if ratio == "9:16" else "16:9"
        prompt = build_video_revision_prompt(original_prompt, revision_note, segment_label)

        try:
            task_seed = str(int(time.time()))
            session = lax_session()
            session_name = get_session_dir().name
            if public_upload_enabled():
                video_url = upload_public_file(video_path, name=f"{task_seed}_{video_path.stem}", mime="video/mp4", session_name=session_name)
            else:
                with open(video_path, "rb") as video_stream:
                    video_url = kie_upload_file_stream(
                        session,
                        video_stream,
                        f"{task_seed}_{video_path.name}",
                        kie_key,
                        session_name,
                        "videos",
                    )
            def kie_revision_ref_url(b64, mime, filename):
                return kie_upload_base64(session, b64, mime, filename, kie_key, session_name)

            storyboard_url = public_or_provider_image_url(
                {
                    "label": "故事板参考图",
                    "base64": storyboard_b64,
                    "mime": storyboard_mime,
                    "filename": f"{task_seed}_revision_storyboard.jpg",
                },
                session_name,
                kie_revision_ref_url,
            )
            character_url = public_or_provider_image_url(
                {
                    "label": "角色参考图",
                    "base64": character_b64,
                    "mime": character_mime,
                    "filename": f"{task_seed}_revision_character.jpg",
                },
                session_name,
                kie_revision_ref_url,
            )
            image_urls = [storyboard_url, character_url]
            if environment_b64:
                env_url = public_or_provider_image_url(
                    {
                        "label": "环境参考图",
                        "base64": environment_b64,
                        "mime": environment_mime,
                        "filename": f"{task_seed}_revision_environment.jpg",
                    },
                    session_name,
                    kie_revision_ref_url,
                )
                image_urls.append(env_url)

            print(
                f"[revise-video] submit provider=kie-seedance2 model={KIE_SEEDANCE2_MODEL} "
                f"mode=video-input duration=10 resolution=720p ratio={aspect_ratio} "
                f"segment={seg_id} source={video_path.name} refs={len(image_urls)} "
                f"ref_transport={'public-url' if public_upload_enabled() else 'kie-upload'}",
                flush=True,
            )
            task_id, _result = submit_kie_seedance2_video_revision(
                session,
                kie_key,
                prompt,
                [video_url],
                image_urls,
                aspect_ratio,
            )
        except ProviderAPIError as e:
            print(f"[revise-video] KIE provider exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e), "detail": e.detail, "provider": e.provider}), provider_error_status(e)
        except Exception as e:
            print(f"[revise-video] KIE submit exception: {type(e).__name__}: {e}", flush=True)
            return jsonify({"error": str(e)}), 500

        set_task(
            task_id,
            status="PENDING",
            submitted_at=time.strftime("%H:%M:%S"),
            provider="kie-seedance2",
            kind="video-revision",
            segment_id=seg_id,
            source_video=Path(video_filename).name,
            revision_note=revision_note,
            resolution="720p",
        )
        start_polling_task(task_id, "kie-seedance2", kie_key)
        return jsonify({"task_id": task_id, "status": "PENDING", "provider": "kie-seedance2", "resolution": "720p"})

    POLL_ERROR_LIMIT = 4

    def poll_task(task_id, bailian_key=None):
        consecutive_errors = 0
        for _ in range(80):
            time.sleep(15)
            tasks = get_tasks()
            info = tasks.get(task_id)
            if info is None:
                return
            if str(info.get("status", "")).upper() == "CANCELED":
                save_tasks()
                return
            try:
                result = poll_bailian_once(lax_session(), task_id, bailian_key or get_bailian_key())
                consecutive_errors = 0
            except Exception as e:
                consecutive_errors += 1
                info["error"] = str(e)
                if consecutive_errors >= POLL_ERROR_LIMIT:
                    info["status"] = "FAILED"
                    info["error"] = f"连续 {consecutive_errors} 次查询任务状态失败，已停止等待：{e}"
                    save_tasks()
                    return
                save_tasks()
                continue

            status = result.get("status", "UNKNOWN")
            info["status"] = status
            save_tasks()

            if status == "SUCCEEDED":
                video_url = result.get("video_url", "")
                info["video_url"] = video_url
                try:
                    info["filename"] = download_task_video(video_url, task_id)
                    info["local_file"] = str(get_session_dir() / "video" / info["filename"])
                    info.pop("download_error", None)
                except Exception as e:
                    info["download_error"] = str(e)
                save_tasks()
                return

            if status in ("FAILED", "CANCELED"):
                info["detail"] = result.get("detail", result)
                save_tasks()
                return

        tasks = get_tasks()
        info = tasks.get(task_id)
        if info is not None and str(info.get("status", "")).upper() not in ("SUCCEEDED", "FAILED", "CANCELED"):
            info["status"] = "TIMEOUT"
            info["error"] = "轮询超过 20 分钟仍未完成，已停止等待。请稍后在服务商控制台确认任务状态。"
            save_tasks()

    def poll_kie_task(task_id, kie_key=None):
        consecutive_errors = 0
        for _ in range(80):
            time.sleep(15)
            tasks = get_tasks()
            info = tasks.get(task_id)
            if info is None:
                return
            if str(info.get("status", "")).upper() == "CANCELED":
                save_tasks()
                return
            try:
                result = poll_kie_once(lax_session(), task_id, kie_key or get_kie_key())
                consecutive_errors = 0
            except Exception as e:
                consecutive_errors += 1
                info["error"] = str(e)
                if consecutive_errors >= POLL_ERROR_LIMIT:
                    info["status"] = "FAILED"
                    info["error"] = f"连续 {consecutive_errors} 次查询 KIE 任务状态失败，已停止等待：{e}"
                    save_tasks()
                    return
                save_tasks()
                continue

            info["provider"] = info.get("provider") or "kie-seedance2"
            info["progress"] = result.get("progress")
            info["status"] = result.get("status", "PENDING")
            save_tasks()

            if info["status"] == "SUCCEEDED":
                video_url = result.get("video_url", "")
                info["video_url"] = video_url
                if not video_url:
                    info["status"] = "FAILED"
                    info["detail"] = result
                    info["error"] = "KIE 成功但未返回视频 URL"
                    save_tasks()
                    return
                try:
                    info["filename"] = download_task_video(video_url, task_id)
                    info["local_file"] = str(get_session_dir() / "video" / info["filename"])
                except Exception as e:
                    info["download_error"] = str(e)
                save_tasks()
                return

            if info["status"] in ("FAILED", "CANCELED"):
                info["detail"] = result.get("detail", result)
                info["error"] = result.get("error") or info.get("error", "")
                save_tasks()
                return

        tasks = get_tasks()
        info = tasks.get(task_id)
        if info is not None and str(info.get("status", "")).upper() not in ("SUCCEEDED", "FAILED", "CANCELED"):
            info["status"] = "TIMEOUT"
            info["error"] = "轮询超过 20 分钟仍未完成，已停止等待。请稍后在服务商控制台确认任务状态。"
            save_tasks()

    def poll_openai_next_task(task_id, api_key=None):
        consecutive_errors = 0
        for _ in range(80):
            time.sleep(15)
            tasks = get_tasks()
            info = tasks.get(task_id)
            if info is None:
                return
            if str(info.get("status", "")).upper() == "CANCELED":
                save_tasks()
                return
            try:
                result = poll_openai_next_once(lax_session(), task_id, api_key or get_openai_next_key(), get_openai_next_base_url())
                consecutive_errors = 0
            except Exception as e:
                if is_quota_exhausted_error(e):
                    info["status"] = "QUOTA_EXHAUSTED"
                    info["error"] = f"openai-next Seedance 额度已用尽，已暂停查询。充值或更换 key 后点刷新状态继续查询：{e}"
                    save_tasks()
                    return
                consecutive_errors += 1
                info["error"] = str(e)
                if consecutive_errors >= POLL_ERROR_LIMIT:
                    info["status"] = "FAILED"
                    info["error"] = f"连续 {consecutive_errors} 次查询 openai-next Seedance 任务状态失败，已停止等待：{e}"
                    save_tasks()
                    return
                save_tasks()
                continue

            info["provider"] = info.get("provider") or "openai-next-seedance2"
            info["progress"] = result.get("progress")
            info["status"] = result.get("status", "PENDING")
            save_tasks()

            if info["status"] == "SUCCEEDED":
                video_url = result.get("video_url", "")
                info["video_url"] = video_url
                if not video_url:
                    info["status"] = "FAILED"
                    info["detail"] = result
                    info["error"] = "openai-next Seedance 成功但未返回视频 URL"
                    save_tasks()
                    return
                try:
                    info["filename"] = download_task_video(video_url, task_id)
                    info["local_file"] = str(get_session_dir() / "video" / info["filename"])
                except Exception as e:
                    info["download_error"] = str(e)
                save_tasks()
                return

            if info["status"] in ("FAILED", "CANCELED"):
                info["detail"] = result.get("detail", result)
                info["error"] = result.get("error") or info.get("error", "")
                save_tasks()
                return

        tasks = get_tasks()
        info = tasks.get(task_id)
        if info is not None and str(info.get("status", "")).upper() not in ("SUCCEEDED", "FAILED", "CANCELED"):
            info["status"] = "TIMEOUT"
            info["error"] = "轮询超过 20 分钟仍未完成，已停止等待。请稍后在 openai-next 控制台确认任务状态。"
            save_tasks()

    def poll_volcengine_task(task_id, ark_key=None):
        consecutive_errors = 0
        for _ in range(80):
            time.sleep(15)
            tasks = get_tasks()
            info = tasks.get(task_id)
            if info is None:
                return
            if str(info.get("status", "")).upper() == "CANCELED":
                save_tasks()
                return
            try:
                result = poll_volcengine_once(lax_session(), task_id, ark_key or get_volcengine_key())
                consecutive_errors = 0
            except Exception as e:
                consecutive_errors += 1
                info["error"] = str(e)
                if consecutive_errors >= POLL_ERROR_LIMIT:
                    info["status"] = "FAILED"
                    info["error"] = f"连续 {consecutive_errors} 次查询火山任务状态失败，已停止等待：{e}"
                    save_tasks()
                    return
                save_tasks()
                continue

            info["provider"] = info.get("provider") or "volcengine-seedance2"
            info["progress"] = result.get("progress")
            info["status"] = result.get("status", "PENDING")
            save_tasks()

            if info["status"] == "SUCCEEDED":
                video_url = result.get("video_url", "")
                info["video_url"] = video_url
                if not video_url:
                    info["status"] = "FAILED"
                    info["detail"] = result
                    info["error"] = "火山成功但未返回视频 URL"
                    save_tasks()
                    return
                try:
                    info["filename"] = download_task_video(video_url, task_id)
                    info["local_file"] = str(get_session_dir() / "video" / info["filename"])
                except Exception as e:
                    info["download_error"] = str(e)
                save_tasks()
                return

            if info["status"] in ("FAILED", "CANCELED"):
                info["detail"] = result.get("detail", result)
                info["error"] = result.get("error") or info.get("error", "")
                save_tasks()
                return

        tasks = get_tasks()
        info = tasks.get(task_id)
        if info is not None and str(info.get("status", "")).upper() not in ("SUCCEEDED", "FAILED", "CANCELED"):
            info["status"] = "TIMEOUT"
            info["error"] = "轮询超过 20 分钟仍未完成，已停止等待。请稍后在火山控制台确认任务状态。"
            save_tasks()

    def start_polling_task(task_id, provider, api_key=None):
        if provider == "openai-next-seedance2":
            target = poll_openai_next_task
        elif provider == "volcengine-seedance2":
            target = poll_volcengine_task
        elif provider in ("kie-seedance2", "kie-omni"):
            target = poll_kie_task
        else:
            target = poll_task
        return supervisor.start(task_id, target, task_id, api_key)

    @app.route("/api/video-status/<task_id>")
    def video_status(task_id):
        tasks = get_tasks()
        info = tasks.get(task_id)
        def refresh_openai_next_if_quota_blocked():
            if not info or info.get("provider") != "openai-next-seedance2":
                return
            status = str(info.get("status", "")).upper()
            error = info.get("error", "")
            if status != "QUOTA_EXHAUSTED" and not (status == "FAILED" and is_quota_exhausted_error(error)):
                return
            try:
                result = poll_openai_next_once(lax_session(), task_id, get_openai_next_key(), get_openai_next_base_url())
            except Exception as e:
                if is_quota_exhausted_error(e):
                    info["status"] = "QUOTA_EXHAUSTED"
                    info["error"] = f"openai-next Seedance 额度已用尽，无法查询任务。充值或更换 key 后再点刷新状态：{e}"
                else:
                    info["error"] = str(e)
                save_tasks()
                return
            info["provider"] = info.get("provider") or "openai-next-seedance2"
            info["progress"] = result.get("progress")
            info["status"] = result.get("status", "PENDING")
            info.pop("error", None)
            if info["status"] == "SUCCEEDED":
                video_url = result.get("video_url", "")
                info["video_url"] = video_url
                if not video_url:
                    info["status"] = "FAILED"
                    info["detail"] = result
                    info["error"] = "openai-next Seedance 成功但未返回视频 URL"
                    save_tasks()
                    return
                try:
                    info["filename"] = download_task_video(video_url, task_id)
                    info["local_file"] = str(get_session_dir() / "video" / info["filename"])
                    info.pop("download_error", None)
                except Exception as e:
                    info["download_error"] = str(e)
            elif info["status"] in ("FAILED", "CANCELED"):
                info["detail"] = result.get("detail", result)
                info["error"] = result.get("error") or info.get("error", "")
            save_tasks()

        def recover_local_mp4():
            mp4 = get_session_dir() / "video" / f"{task_id}.mp4"
            if not mp4.exists():
                for root in (projects_dir, output_dir):
                    if not root.exists():
                        continue
                    for d in sorted(root.iterdir(), reverse=True):
                        candidate = d / "video" / f"{task_id}.mp4"
                        if not candidate.exists():
                            candidate = d / f"{task_id}.mp4"
                        if candidate.exists():
                            return candidate
            return mp4 if mp4.exists() else None

        if not info:
            mp4 = recover_local_mp4()
            if mp4:
                info = {
                    "status": "SUCCEEDED",
                    "filename": f"{task_id}.mp4",
                    "local_file": str(mp4),
                    "recovered": True,
                }
                tasks[task_id] = info
                save_tasks()
            else:
                return jsonify({"error": "task not found"}), 404
        refresh_openai_next_if_quota_blocked()
        if info.get("status") == "SUCCEEDED" and not info.get("filename"):
            mp4 = recover_local_mp4()
            if mp4:
                info["filename"] = f"{task_id}.mp4"
                info["local_file"] = str(mp4)
                info.pop("download_error", None)
                save_tasks()
        if info.get("status") == "SUCCEEDED" and info.get("video_url") and not info.get("filename"):
            try:
                info["filename"] = download_task_video(info["video_url"], task_id)
                info["local_file"] = str(get_session_dir() / "video" / info["filename"])
                info.pop("download_error", None)
                save_tasks()
            except Exception as e:
                info["download_error"] = str(e)
                save_tasks()
        return jsonify(info)

    @app.route("/api/video-task/<task_id>/cancel", methods=["POST"])
    def cancel_video_task(task_id):
        tasks = get_tasks()
        info = tasks.get(task_id)
        if not info:
            return jsonify({"error": "task not found"}), 404
        info["status"] = "CANCELED"
        info["canceled_at"] = time.strftime("%H:%M:%S")
        info["cancel_local_only"] = True
        save_tasks()
        return jsonify({"ok": True, "task_id": task_id, "status": "CANCELED"})

    def resume_pending_tasks():
        resumable = {"PENDING", "RUNNING", "IN_PROGRESS", "UNKNOWN"}
        for task_id, info in list(get_tasks().items()):
            if not isinstance(info, dict):
                continue
            status = str(info.get("status", "")).upper()
            if status not in resumable:
                continue
            provider = info.get("provider") or "bailian"
            started = start_polling_task(task_id, provider)
            if started:
                info["resumed_at"] = time.strftime("%H:%M:%S")
        save_tasks()

    resume_pending_tasks()
    if callable(register_project_activation_callback):
        register_project_activation_callback(resume_pending_tasks)
