import base64
import io
import json
import re
import threading
import time
import uuid
import zipfile
from pathlib import Path
from urllib.parse import urlparse

import requests
from flask import jsonify, request, send_file, send_from_directory

try:
    from PIL import Image, ImageDraw, ImageFont
except Exception:  # pragma: no cover
    Image = None
    ImageDraw = None
    ImageFont = None

from server_services.config_store import (
    load_config,
    get_gemini_key,
    get_gemini_keys,
    get_openai_next_key,
    get_default_video_resolution,
    get_deepseek_key,
    get_deepseek_base_url,
    get_deepseek_model,
)
from server_services.deepseek_client import call_deepseek_json, DeepSeekError
from server_services.public_upload import public_upload_enabled, upload_public_reference


def _is_gemini_capacity_error(message):
    text = str(message or "").lower()
    markers = [
        "gemini 503",
        "code': 503",
        '"code": 503',
        "high demand",
        "unavailable",
        "temporarily unavailable",
        "overloaded",
        "resource_exhausted",
        "rate_limit",
        "429",
    ]
    return any(marker in text for marker in markers)


def _safe_name(value, fallback="item", limit=80):
    text = str(value or fallback)
    text = re.sub(r"[^\w\-（）()【】一-鿿]+", "_", text).strip("_")
    return (text or fallback)[:limit]


def _asset_project_from_state(project_dir, template_path):
    state_path = project_dir / "ad_project_state.json"
    if state_path.exists():
        try:
            return json.loads(state_path.read_text(encoding="utf-8"))
        except Exception:
            pass
    if template_path.exists():
        return json.loads(template_path.read_text(encoding="utf-8"))
    return {}


def _split_data_url(value):
    text = str(value or "")
    mime = "image/jpeg"
    if text.startswith("data:") and "," in text:
        head, b64 = text.split(",", 1)
        mime = head.split(";", 1)[0].replace("data:", "") or mime
        return b64, mime
    return text, mime


def _data_url_from_bytes(data, mime="image/jpeg"):
    return f"data:{mime};base64," + base64.b64encode(data).decode("ascii")


def _get_path(data, path):
    if not path:
        return None
    cur = data
    for part in str(path).split("."):
        if cur is None:
            return None
        if isinstance(cur, list):
            try:
                cur = cur[int(part)]
            except Exception:
                return None
        elif isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
    return cur


def _first_common_image_value(data):
    common_paths = [
        "data.0.b64_json", "data.0.base64", "data.0.url", "data.images.0.url", "data.images.0.base64",
        "images.0.url", "images.0.base64", "result.image", "result.url", "result.base64",
        "output.image", "output.url", "output.results.0.url", "output.results.0.base64",
        "image_url", "url", "base64", "b64_json",
    ]
    for path in common_paths:
        val = _get_path(data, path)
        if val:
            return val
    return None


def _replace_tokens(obj, mapping):
    if isinstance(obj, str):
        if obj.startswith("{") and obj.endswith("}") and obj.count("{") == 1 and obj.count("}") == 1:
            key = obj[1:-1]
            if key in mapping:
                return mapping[key]
        out = obj
        for key, value in mapping.items():
            token = "{" + key + "}"
            if token in out:
                out = out.replace(token, str(value))
        return out
    if isinstance(obj, list):
        return [_replace_tokens(x, mapping) for x in obj]
    if isinstance(obj, dict):
        return {k: _replace_tokens(v, mapping) for k, v in obj.items()}
    return obj


def _refs_as_inline_parts(reference_images, labels=None):
    parts = []
    for index, ref in enumerate(reference_images or []):
        b64, mime = _split_data_url(ref)
        if b64:
            label = ""
            if isinstance(labels, list) and index < len(labels):
                label = str(labels[index] or "").strip()
            parts.append({"text": f"Reference Image {index + 1}: {label or 'unlabeled reference image'}"})
            parts.append({"inline_data": {"mime_type": mime, "data": b64}})
    return parts


def _refs_as_url_parts(reference_images, labels=None, session_name="default"):
    parts = []
    for index, ref in enumerate(reference_images or []):
        label = ""
        if isinstance(labels, list) and index < len(labels):
            label = str(labels[index] or "").strip()
        b64, mime = _split_data_url(ref)
        if not b64:
            continue
        url = upload_public_reference(ref, name=label or f"reference_{index + 1}", mime=mime, session_name=session_name)
        parts.append({"text": f"Reference Image {index + 1}: {label or 'unlabeled reference image'}"})
        parts.append({"file_data": {"mime_type": mime, "file_uri": url}})
    return parts


def _reference_urls_as_parts(reference_urls, labels=None):
    parts = []
    for index, ref in enumerate(reference_urls or []):
        if isinstance(ref, dict):
            url = ref.get("url") or ""
            mime = ref.get("mime") or "image/jpeg"
            label = str(ref.get("label") or ref.get("name") or "").strip()
        else:
            url = str(ref or "")
            mime = "image/jpeg"
            label = ""
        if isinstance(labels, list) and index < len(labels) and not label:
            label = str(labels[index] or "").strip()
        if not url:
            continue
        parts.append({"text": f"Reference Image {index + 1}: {label or 'unlabeled reference image'}"})
        parts.append({"file_data": {"mime_type": mime, "file_uri": url}})
    return parts


def _reference_debug_summary(reference_images):
    summary = []
    for ref in reference_images or []:
        if isinstance(ref, dict):
            url = ref.get("url") or ref.get("image_url") or ref.get("href") or ""
            summary.append({"url": bool(url), "label": ref.get("label") or ref.get("name") or ""})
            continue
        b64, mime = _split_data_url(ref)
        summary.append({"mime": mime, "base64_chars": len(b64 or "")})
    return summary


def _normalize_reference_urls(refs):
    urls = []
    for ref in refs or []:
        if isinstance(ref, dict):
            url = ref.get("url") or ref.get("image_url") or ref.get("href")
        else:
            url = str(ref or "")
        if url:
            urls.append(url)
    return urls


def _compress_reference_images(reference_images, max_side=1280, quality=82):
    if Image is None:
        return reference_images or []
    compressed = []
    for ref in reference_images or []:
        b64, mime = _split_data_url(ref)
        if not b64:
            continue
        try:
            raw = base64.b64decode(b64)
            img = Image.open(io.BytesIO(raw))
            img.load()
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            elif img.mode == "L":
                img = img.convert("RGB")
            w, h = img.size
            scale = min(1.0, float(max_side) / max(w, h))
            if scale < 1.0:
                img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=int(quality), optimize=True)
            compressed.append(_data_url_from_bytes(buf.getvalue(), "image/jpeg"))
        except Exception:
            compressed.append(ref)
    return compressed


LUXURY_AD_AI_SYSTEM = """你是一个资深奢侈品广告创意总监和分镜导演。
你只输出严格 JSON，不输出 Markdown，不输出解释文字。
广告类型聚焦高端奢侈品、珠宝、腕表、香水、皮具、美妆等。
你的方案要适合后续 AI 生图/生视频：章节清晰、产品可见、参考图优先、镜头语言明确、避免空泛口号。
所有视频默认无音频、无字幕、无生成文字；品牌字和 slogan 后期再叠加。"""


def _compact_refs(project):
    refs = []
    for asset in project.get("assets") or []:
        refs.append({
            "id": asset.get("id"),
            "label": asset.get("label"),
            "use": asset.get("use"),
        })
    return refs[:40]


def _compact_shots(project):
    shots = []
    for shot in project.get("storyboard_shots") or []:
        shots.append({
            "id": shot.get("id"),
            "title": shot.get("title"),
            "timecode": shot.get("timecode"),
            "duration": shot.get("duration"),
            "visual": shot.get("visual"),
            "environment_id": shot.get("environment_id"),
            "character_ids": shot.get("character_ids") or [],
            "prop_ids": shot.get("prop_ids") or [],
        })
    return shots


def _brand_brief_from_body(body):
    brief = body.get("brand_brief") or {}
    project = body.get("project") or {}
    return {
        "brand_name": brief.get("brand_name") or project.get("title") or "",
        "product_name": brief.get("product_name") or project.get("film_title") or "",
        "product_category": brief.get("product_category") or "luxury jewelry",
        "audience": brief.get("audience") or "high-end consumers",
        "duration_seconds": brief.get("duration_seconds") or project.get("duration_seconds") or 90,
        "style_keywords": brief.get("style_keywords") or "cinematic realism, old money luxury, editorial fashion film, premium product macro",
        "selling_points": brief.get("selling_points") or "",
        "brand_story": brief.get("brand_story") or "",
        "creative_brief": brief.get("creative_brief") or brief.get("free_text") or "",
        "must_show": brief.get("must_show") or "",
        "must_avoid": brief.get("must_avoid") or "no generated text, no subtitles, no logo, no watermark, no arrows, no storyboard panels",
    }


def _extract_gemini_inline_image(result):
    parts = result.get("candidates", [{}])[0].get("content", {}).get("parts", []) if isinstance(result, dict) else []
    for part in parts:
        inline = part.get("inlineData") or part.get("inline_data")
        if inline and inline.get("data"):
            mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
            return _data_url_from_bytes(base64.b64decode(inline["data"]), mime)
    return ""


def _save_data_url(project_dir, kind, item_id, data_url):
    b64, mime = _split_data_url(data_url)
    ext = "png" if "png" in mime else "webp" if "webp" in mime else "jpg"
    folder = project_dir / "ad-generated" / kind
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"{_safe_name(item_id)}.{ext}"
    out_path = folder / filename
    out_path.write_bytes(base64.b64decode(b64))
    return out_path, f"ad-generated/{kind}/{filename}"


def _mock_image(title, subtitle, prompt, width=1280, height=720):
    if Image is None:
        raise RuntimeError("Pillow is not available for mock image generation")
    img = Image.new("RGB", (width, height), (26, 22, 18))
    draw = ImageDraw.Draw(img)
    try:
        font_title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 46)
        font_small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 26)
    except Exception:
        font_title = ImageFont.load_default()
        font_small = ImageFont.load_default()
    # simple old-money looking placeholder card
    draw.rectangle([40, 40, width - 40, height - 40], outline=(189, 151, 84), width=4)
    draw.ellipse([width // 2 - 120, 120, width // 2 + 120, 360], outline=(222, 178, 88), width=8)
    draw.text((70, 70), title[:40], fill=(235, 214, 170), font=font_title)
    draw.text((70, 132), subtitle[:90], fill=(184, 162, 126), font=font_small)
    text = re.sub(r"\s+", " ", str(prompt or ""))[:520]
    lines = []
    while text:
        lines.append(text[:78])
        text = text[78:]
    y = 410
    for line in lines[:6]:
        draw.text((80, y), line, fill=(210, 198, 174), font=font_small)
        y += 38
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    return _data_url_from_bytes(buf.getvalue(), "image/jpeg")


def _call_custom_image_api(session, cfg, body, download_bytes):
    api = cfg.get("image_api") or {}
    url = api.get("url") or api.get("endpoint") or api.get("base_url")
    if not url:
        raise RuntimeError("config.json 缺少 image_api.url / endpoint / base_url")
    api_key = api.get("api_key") or api.get("key") or ""
    model = body.get("model") or api.get("model") or ""
    size = api.get("force_size") or body.get("size") or api.get("size") or "1024x576"
    inline_refs = body.get("reference_images") or body.get("refs") or []
    url_refs = body.get("reference_urls") or body.get("ref_urls") or []
    refs = inline_refs or url_refs
    if refs and api.get("supports_reference_images") is False:
        raise RuntimeError(
            "当前自定义生图接口未声明支持参考图上传；已阻止生成，避免产生没有参考原图的假结果。"
            "请配置 gemini_api_key 后选择 Gemini / Nano Banana，或把 image_api.supports_reference_images 改为 true 并配置该服务商真实支持的参考图 payload。"
        )
    reference_image_urls = _normalize_reference_urls(url_refs)
    mapping = {
        "prompt": body.get("prompt", ""),
        "negative_prompt": body.get("negative_prompt", ""),
        "size": size,
        "model": model,
        "ratio": body.get("ratio") or "16:9",
        "reference_images": refs,
        "reference_image_urls": reference_image_urls,
        "reference_urls": reference_image_urls,
    }
    headers = api.get("headers") or {"Authorization": "Bearer {api_key}", "Content-Type": "application/json"}
    headers = _replace_tokens(headers, {**mapping, "api_key": api_key})
    payload_template = api.get("payload") or {
        "model": "{model}",
        "prompt": "{prompt}",
        "negative_prompt": "{negative_prompt}",
        "size": "{size}",
        "reference_images": "{reference_images}",
    }
    payload = _replace_tokens(payload_template, mapping)
    if refs and isinstance(payload, dict) and not any(k in payload for k in ("reference_images", "refs", "images", "input_image", "reference_urls")):
        payload["reference_images"] = reference_image_urls or refs
    timeout = int(api.get("timeout", 180))
    max_retries = int(api.get("max_retries", 3))
    print(
        f"[ad-generate-image] provider=custom kind={body.get('kind')} id={body.get('id')} "
        f"refs={len(refs)} url_refs={len(reference_image_urls)} ref_summary={_reference_debug_summary(refs)} "
        f"payload_ref_count={len(payload.get('reference_images') or []) if isinstance(payload, dict) else 0} "
        f"payload_keys={list(payload.keys()) if isinstance(payload, dict) else type(payload).__name__}",
        flush=True,
    )
    resp = None
    last_exc = None
    started = time.perf_counter()
    for attempt in range(max_retries + 1):
        try:
            resp = session.post(url, headers=headers, json=payload, timeout=timeout)
            break
        except requests.RequestException as exc:
            last_exc = exc
            if attempt >= max_retries:
                raise RuntimeError(f"生图 API 连接失败，已重试 {max_retries} 次: {exc}")
            time.sleep(min(2 ** attempt, 8))
    if resp is None:
        raise RuntimeError(f"生图 API 连接失败: {last_exc}")
    elapsed = time.perf_counter() - started
    print(
        f"[ad-generate-image] custom_http status={resp.status_code} elapsed={elapsed:.1f}s "
        f"kind={body.get('kind')} id={body.get('id')}",
        flush=True,
    )
    if not resp.ok:
        raise RuntimeError(f"生图 API HTTP {resp.status_code}: {resp.text[:500]}")
    data = resp.json()
    value = None
    for path_key in ("image_base64_path", "image_url_path", "result_path"):
        if api.get(path_key):
            value = _get_path(data, api[path_key])
            if value:
                break
    value = value or _first_common_image_value(data)
    if not value:
        raise RuntimeError(f"生图 API 返回中没有找到图片字段，请在 config.json 设置 image_base64_path 或 image_url_path。返回: {str(data)[:500]}")
    value = str(value)
    value_kind = "url" if value.startswith(("http://", "https://")) else "data-url" if value.startswith("data:image") else "base64"
    print(
        f"[ad-generate-image] custom_result value_kind={value_kind} chars={len(value)} "
        f"kind={body.get('kind')} id={body.get('id')}",
        flush=True,
    )
    if value.startswith("http://") or value.startswith("https://"):
        img_bytes = download_bytes(value, max_bytes=30 * 1024 * 1024, timeout=120)
        # Guess mime from URL extension.
        path = urlparse(value).path.lower()
        mime = "image/png" if path.endswith(".png") else "image/webp" if path.endswith(".webp") else "image/jpeg"
        return _data_url_from_bytes(img_bytes, mime)
    if value.startswith("data:image"):
        return value
    return "data:image/png;base64," + value


def _call_gemini_image(call_gemini, gemini_key, body, session_name="default"):
    prompt = body.get("prompt") or ""
    reference_urls = body.get("reference_urls") or body.get("ref_urls") or []
    original_refs = body.get("reference_images") or body.get("refs") or []
    refs = _compress_reference_images(original_refs, max_side=960, quality=78)
    labels = body.get("reference_image_labels") or body.get("ref_labels") or []
    cfg = load_config()
    model = body.get("model") or cfg.get("gemini_image_model") or "nano-banana-pro-preview"
    parts = [{"text": prompt}]
    if reference_urls:
        parts.extend(_reference_urls_as_parts(reference_urls, labels))
        ref_transport = "public-url"
    elif refs:
        parts.extend(_refs_as_inline_parts(refs, labels))
        ref_transport = "inline-compressed"
    else:
        ref_transport = "none"
    print(
        f"[ad-generate-image] provider=gemini kind={body.get('kind')} id={body.get('id')} "
        f"model={model} refs={len(reference_urls) or len(refs)} ref_transport={ref_transport} ref_labels={labels} "
        f"original_ref_summary={_reference_debug_summary(original_refs)} compressed_ref_summary={_reference_debug_summary(refs)}",
        flush=True,
    )
    gemini_body = {
        "model": model,
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"responseModalities": ["IMAGE", "TEXT"]},
    }
    started = time.perf_counter()
    try:
        result = call_gemini(gemini_body.pop("model"), gemini_key, gemini_body, timeout=180, max_retries=4)
    finally:
        elapsed = time.perf_counter() - started
        print(
            f"[ad-generate-image] gemini_elapsed={elapsed:.1f}s kind={body.get('kind')} "
            f"id={body.get('id')} ref_transport={ref_transport}",
            flush=True,
        )
    data_url = _extract_gemini_inline_image(result)
    if not data_url:
        raise RuntimeError("Gemini 未返回图片数据")
    return data_url, {
        "model": model,
        "ref_transport": ref_transport,
        "reference_count": len(reference_urls) or len(refs),
        "reference_labels": labels,
    }


def _export_markdown(project):
    lines = []
    lines.append(f"# {project.get('title', 'Ad Project')} · Prompt Pack")
    lines.append("")
    lines.append(f"- 时长：{project.get('duration_seconds', '')} 秒")
    lines.append(f"- 结构：{project.get('structure', '')}")
    lines.append(f"- 视频声音规则：{project.get('silent_video_rule', '')}")
    lines.append("")
    lines.append("## 1. 道具生图提示词")
    for item in project.get("prop_prompts") or []:
        lines.append(f"### {item.get('id')} · {item.get('name')} / {item.get('role','')}")
        lines.append("```text")
        lines.append(item.get("prompt", ""))
        lines.append("```")
        lines.append("")
    lines.append("## 2. 环境生图提示词")
    for item in project.get("environment_prompts") or []:
        lines.append(f"### {item.get('id')} · {item.get('name')}")
        lines.append("```text")
        lines.append(item.get("prompt", ""))
        lines.append("```")
        lines.append("")
    lines.append("## 3. 人物生图提示词")
    for item in project.get("character_prompts") or []:
        lines.append(f"### {item.get('id')} · {item.get('name')} / {item.get('role','')}")
        lines.append("```text")
        lines.append(item.get("prompt", ""))
        lines.append("```")
        lines.append("")
    lines.append("## 4. 故事板提示词")
    for item in project.get("storyboard_shots") or []:
        lines.append(f"### {item.get('id')} · {item.get('title')} · {item.get('timecode')}")
        lines.append("```text")
        lines.append(item.get("storyboard_prompt", ""))
        lines.append("```")
        lines.append("")
    lines.append("## 5. 视频提示词（无BGM/无音频）")
    for item in project.get("storyboard_shots") or []:
        lines.append(f"### {item.get('id')} · {item.get('title')} · {item.get('duration')}s")
        lines.append("```text")
        lines.append(item.get("video_prompt", ""))
        lines.append("```")
        lines.append("")
    return "\n".join(lines)


def register_ad_routes(app, ctx):
    base_dir = Path(ctx.get("base_dir") or Path(__file__).resolve().parents[1])
    get_session_dir = ctx["get_session_dir"]
    lax_session = ctx.get("lax_session") or requests.Session
    download_bytes = ctx.get("download_bytes")
    call_gemini = ctx.get("call_gemini")
    template_path = base_dir / "ad-data" / "athena_90s_ad_project.json"

    @app.route("/ad-workbench.html")
    def ad_workbench_page():
        return app.send_static_file("ad-workbench.html")

    @app.route("/api/ad/config")
    def ad_config():
        cfg = load_config()
        image_api = cfg.get("image_api") or {}
        default_image_provider = cfg.get("default_image_provider")
        if not default_image_provider:
            default_image_provider = "gemini" if get_gemini_key() else ("custom" if image_api.get("url") else "mock")
        openai_next_set = bool(get_openai_next_key())
        deepseek_set = bool(get_deepseek_key())
        return jsonify({
            "ok": True,
            "gemini_key_set": bool(get_gemini_key()),
            "gemini_image_model": cfg.get("gemini_image_model") or "nano-banana-pro-preview",
            "public_reference_url_enabled": public_upload_enabled(cfg),
            "public_reference_provider": (cfg.get("public_url_upload") or {}).get("provider") or "",
            "public_reference_bucket": (cfg.get("public_url_upload") or {}).get("bucket") or "",
            "image_api_set": bool(image_api.get("url") or image_api.get("endpoint") or image_api.get("base_url")),
            "image_provider_name": image_api.get("provider_name") or image_api.get("provider_id") or "自定义生图API",
            "image_model": image_api.get("model", ""),
            "image_api_reference_supported": bool(image_api.get("supports_reference_images")),
            "video_api_set": openai_next_set or bool((cfg.get("video_api") or {}).get("create_url") or (cfg.get("video_api") or {}).get("url") or cfg.get("volcengine_api_key") or cfg.get("kie_api_key") or cfg.get("bailian_api_key")),
            "openai_next_key_set": openai_next_set,
            "openai_next_model": cfg.get("openai_next_seedance_model") or "doubao-seedance-2-0-260128",
            "openai_next_resolution": get_default_video_resolution(),
            "deepseek_key_set": deepseek_set,
            "deepseek_model": get_deepseek_model(),
            "default_video_resolution": get_default_video_resolution(),
            "default_image_provider": default_image_provider,
            "default_video_provider": "openai-next-seedance2" if openai_next_set else "volcengine-seedance2",
            "has_template": template_path.exists(),
        })

    @app.route("/api/ad/ai/script-options", methods=["POST"])
    def ad_ai_script_options():
        body = request.get_json(silent=True) or {}
        project = body.get("project") or json.loads(template_path.read_text(encoding="utf-8"))
        brief = _brand_brief_from_body({**body, "project": project})
        refs = _compact_refs(project)
        count = int(body.get("count") or 4)
        user_prompt = f"""请基于以下品牌/产品资料，为奢侈品广告片生成 {count} 个不同剧本方案。

品牌资料 JSON:
{json.dumps(brief, ensure_ascii=False, indent=2)}

当前参考图摘要 JSON:
{json.dumps(refs, ensure_ascii=False, indent=2)}

输出严格 JSON，格式：
{{
  "options": [
    {{
      "id": "S1",
      "title": "方案标题",
      "positioning": "一句话创意定位",
      "story": "完整广告剧情，120-220字",
      "visual_style": "视觉风格",
      "chapter_direction": ["章节方向1", "章节方向2"],
      "reference_strategy": "如何使用参考图",
      "risk_notes": ["可能跑偏点"],
      "best_for": "适合什么目标"
    }}
  ]
}}"""
        try:
            result, _raw = call_deepseek_json(
                lax_session(),
                get_deepseek_key(),
                get_deepseek_base_url(),
                get_deepseek_model(),
                LUXURY_AD_AI_SYSTEM,
                user_prompt,
            )
            return jsonify({"ok": True, "result": result, "model": get_deepseek_model()})
        except DeepSeekError as e:
            return jsonify({"ok": False, "error": str(e)}), 502
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    @app.route("/api/ad/ai/chapter-plan", methods=["POST"])
    def ad_ai_chapter_plan():
        body = request.get_json(silent=True) or {}
        project = body.get("project") or json.loads(template_path.read_text(encoding="utf-8"))
        brief = _brand_brief_from_body({**body, "project": project})
        selected = body.get("selected_script") or {}
        refs = _compact_refs(project)
        shots = _compact_shots(project)
        user_prompt = f"""请把选中的奢侈品广告剧本拆成可执行章节，用于后续生成章节关键帧和视频。

品牌资料 JSON:
{json.dumps(brief, ensure_ascii=False, indent=2)}

选中剧本 JSON:
{json.dumps(selected, ensure_ascii=False, indent=2)}

参考图摘要 JSON:
{json.dumps(refs, ensure_ascii=False, indent=2)}

当前可复用源镜头 JSON:
{json.dumps(shots, ensure_ascii=False, indent=2)}

要求：
- 章节必须按剧情推进，不要机械按固定秒数切。
- 每章必须有明确产品露出方式、参考图建议、镜头语言。
- 如果当前可复用源镜头适合这个剧本，请在每章的 source_shot_ids 里引用对应镜头；如果不适合，可以留空并给出新的视觉章节。
- 视频阶段只使用“章节干净关键帧”作为画面主参考，所以每章要能生成一张干净关键帧图。
- 真实产品图永远是身份锁定，生成图冲突时必须纠正。

输出严格 JSON，格式：
{{
  "chapters": [
    {{
      "id": "C01",
      "title": "章节标题",
      "duration_seconds": 8,
      "source_shot_ids": ["S01", "S02"],
      "narrative_goal": "这一章的剧情作用",
      "visual_summary": "画面描述",
      "camera_language": "运镜",
      "lighting": "光影",
      "product_role": "产品如何出现",
      "recommended_ref_types": ["product_front", "wearing", "material"],
      "recommended_ref_ids": ["如能从参考图摘要判断则填id"],
      "keyframe_prompt_brief": "给章节关键帧生成器的简短提示",
      "video_prompt_brief": "给视频生成器的简短提示",
      "must_avoid": ["禁止项"]
    }}
  ],
  "product_lock": {{
    "must_match": ["必须匹配的产品特征"],
    "must_avoid": ["禁止误生成内容"]
  }}
}}"""
        try:
            result, _raw = call_deepseek_json(
                lax_session(),
                get_deepseek_key(),
                get_deepseek_base_url(),
                get_deepseek_model(),
                LUXURY_AD_AI_SYSTEM,
                user_prompt,
            )
            return jsonify({"ok": True, "result": result, "model": get_deepseek_model()})
        except DeepSeekError as e:
            return jsonify({"ok": False, "error": str(e)}), 502
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    @app.route("/api/ad/ai/chapter-prompts", methods=["POST"])
    def ad_ai_chapter_prompts():
        body = request.get_json(silent=True) or {}
        project = body.get("project") or json.loads(template_path.read_text(encoding="utf-8"))
        brief = _brand_brief_from_body({**body, "project": project})
        selected = body.get("selected_script") or {}
        chapter_plan = body.get("chapter_plan") or ((project.get("ad_strategy") or {}).get("chapter_plan") or {})
        refs = _compact_refs(project)
        shots = _compact_shots(project)
        user_prompt = f"""请基于广告剧本、章节规划和参考图摘要，为每个章节生成后续 AI 生图/生视频要用的最终提示词草案。

品牌资料 JSON:
{json.dumps(brief, ensure_ascii=False, indent=2)}

选中剧本 JSON:
{json.dumps(selected, ensure_ascii=False, indent=2)}

章节规划 JSON:
{json.dumps(chapter_plan, ensure_ascii=False, indent=2)}

参考图摘要 JSON:
{json.dumps(refs, ensure_ascii=False, indent=2)}

可复用源镜头 JSON:
{json.dumps(shots, ensure_ascii=False, indent=2)}

要求：
- 你不是直接生图，而是在“先生提示词，用户确认后再生图/生视频”的流程里生成可执行提示词。
- 每个章节必须输出 2 条提示词：chapter_keyframe_prompt 和 video_prompt。
- chapter_keyframe_prompt 用于生成“章节干净关键帧参考图”：可以是一张包含多个连续关键帧的参考图；必须无箭头、无文字、无边框、无导演标注；真实产品参考图权重最高。
- video_prompt 用于提交给视频模型：必须是连续广告片段的摄影指导，不要出现 storyboard、grid、panel、arrow、label 等会让模型画进画面的词；要把镜头语言写成 push-in、pan、macro focus pull、light sweep 等真实摄影动作。
- 参考图必须写清楚怎么用：哪些是产品身份锁定，哪些是材质/佩戴/场景/人物/光影参考。能判断 ref id 时写入 recommended_ref_ids。
- 剧情要和产品卖点绑定：每章说明它推进了什么情绪/情节，以及产品在画面里承担什么角色。
- 语言可以中英混合，但直接给模型的提示词尽量清晰、可执行、少抽象口号。
- 所有视频默认无音频、无字幕、无生成文字；品牌字和 slogan 后期再叠加。

输出严格 JSON，格式：
{{
  "chapter_prompts": [
    {{
      "id": "C01",
      "title": "章节标题",
      "story_intent": "这一章如何推进故事",
      "reference_strategy": "本章参考图使用策略",
      "recommended_ref_ids": ["参考图id"],
      "chapter_keyframe_prompt": "用于生成章节干净关键帧参考图的完整提示词",
      "video_prompt": "用于视频模型的完整提示词",
      "negative_prompt": "本章生图/视频通用禁止项"
    }}
  ],
  "global_reference_rule": "全片参考图总规则",
  "global_negative_prompt": "全片通用禁止项"
}}"""
        try:
            result, _raw = call_deepseek_json(
                lax_session(),
                get_deepseek_key(),
                get_deepseek_base_url(),
                get_deepseek_model(),
                LUXURY_AD_AI_SYSTEM,
                user_prompt,
            )
            return jsonify({"ok": True, "result": result, "model": get_deepseek_model()})
        except DeepSeekError as e:
            return jsonify({"ok": False, "error": str(e)}), 502
        except Exception as e:
            return jsonify({"ok": False, "error": str(e)}), 500

    @app.route("/api/ad/upload-reference", methods=["POST"])
    def ad_upload_reference():
        if not public_upload_enabled():
            return jsonify({"error": "public_url_upload 未启用，不能用 base64 作为模型参考图。"}), 400
        body = request.get_json(silent=True) or {}
        data = body.get("data") or body.get("base64") or ""
        if not data:
            return jsonify({"error": "reference data required"}), 400
        label = body.get("label") or body.get("name") or "reference"
        mime = body.get("mime") or _split_data_url(data)[1] or "image/jpeg"
        compressed = _compress_reference_images([data], max_side=1280, quality=82)
        upload_data = compressed[0] if compressed else data
        _, upload_mime = _split_data_url(upload_data)
        started = time.perf_counter()
        try:
            url = upload_public_reference(upload_data, name=label, mime=upload_mime or mime, session_name=get_session_dir().name)
        except Exception as e:
            return jsonify({"error": f"TOS 上传参考图失败: {e}"}), 502
        elapsed = time.perf_counter() - started
        print(
            f"[ad-upload-reference] label={label} mime={upload_mime or mime} "
            f"original_chars={len(data)} uploaded_chars={len(upload_data)} elapsed={elapsed:.2f}s",
            flush=True,
        )
        return jsonify({"ok": True, "url": url, "mime": upload_mime or mime, "label": label})

    @app.route("/api/ad/upload-asset", methods=["POST"])
    def ad_upload_asset():
        file = request.files.get("file")
        if not file or not file.filename:
            return jsonify({"error": "file required"}), 400
        label = request.form.get("label") or Path(file.filename).stem
        use = request.form.get("use") or "用户上传参考图"
        ext = Path(file.filename).suffix.lower()
        if ext not in (".jpg", ".jpeg", ".png", ".webp"):
            return jsonify({"error": "只支持 jpg/png/webp 图片"}), 400
        asset_id = f"user_ref_{int(time.time())}_{uuid.uuid4().hex[:8]}"
        out_dir = get_session_dir() / "ad-assets"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_path = out_dir / f"{asset_id}{ext}"
        file.save(out_path)
        asset = {
            "id": asset_id,
            "label": label,
            "path": str(out_path),
            "use": use,
            "type": request.form.get("type") or "reference",
            "tags": [x.strip() for x in str(request.form.get("tags") or "").split(",") if x.strip()],
            "uploaded": True,
        }
        return jsonify({"ok": True, "asset": asset})

    @app.route("/api/ad/template")
    def ad_template():
        if not template_path.exists():
            return jsonify({"error": "ad template not found"}), 404
        return jsonify(json.loads(template_path.read_text(encoding="utf-8")))

    @app.route("/api/ad/asset/<asset_id>")
    def ad_asset(asset_id):
        project = _asset_project_from_state(get_session_dir(), template_path)
        asset = next((item for item in project.get("assets") or [] if item.get("id") == asset_id), None)
        if not asset:
            return jsonify({"error": "asset not found"}), 404
        path = Path(asset.get("path", "")).expanduser()
        if not path.is_absolute():
            path = base_dir / path
        allowed_roots = [
            (base_dir / "ad-assets").resolve(),
            Path("/Users/Apple/Documents/Project/seedance-video/Assets").resolve(),
            get_session_dir().resolve(),
        ]
        resolved = path.resolve()
        if not any(str(resolved).startswith(str(root) + "/") or resolved == root for root in allowed_roots):
            return jsonify({"error": "asset path is not allowed"}), 403
        if not resolved.exists() or not resolved.is_file():
            return jsonify({"error": "asset file not found"}), 404
        return send_file(resolved, mimetype="image/jpeg")

    @app.route("/api/ad/generate-image", methods=["POST"])
    def ad_generate_image():
        body = request.get_json(silent=True) or {}
        prompt = (body.get("prompt") or "").strip()
        if not prompt:
            return jsonify({"error": "prompt required"}), 400
        provider = body.get("provider") or "mock"
        kind = _safe_name(body.get("kind") or "image")
        item_id = _safe_name(body.get("id") or uuid.uuid4().hex[:8])
        title = body.get("title") or item_id
        subtitle = body.get("subtitle") or kind
        provider_meta = {}
        try:
            if provider == "mock":
                data_url = _mock_image(str(title), str(subtitle), prompt)
            elif provider == "gemini":
                if not call_gemini:
                    raise RuntimeError("Gemini proxy is not available")
                gemini_keys = [body.get("gemini_key")] if body.get("gemini_key") else get_gemini_keys()
                gemini_keys = [key for key in gemini_keys if key]
                if not gemini_keys:
                    raise RuntimeError("未配置 gemini_api_key")
                last_exc = None
                for key_index, gemini_key in enumerate(gemini_keys, start=1):
                    try:
                        data_url, provider_meta = _call_gemini_image(call_gemini, gemini_key, body, session_name=get_session_dir().name)
                        if key_index > 1:
                            print(f"[ad-generate-image] gemini fallback key #{key_index} succeeded kind={kind} id={item_id}", flush=True)
                        break
                    except Exception as exc:
                        last_exc = exc
                        if key_index >= len(gemini_keys):
                            raise
                        print(
                            f"[ad-generate-image] gemini key #{key_index} failed, trying fallback key #{key_index + 1}: {exc}",
                            flush=True,
                        )
            elif provider == "custom":
                data_url = _call_custom_image_api(lax_session(), load_config(), body, download_bytes)
                provider_meta = {}
            else:
                raise RuntimeError(f"未知生图 provider: {provider}")
            project_dir = get_session_dir()
            out_path, rel = _save_data_url(project_dir, kind, item_id, data_url)
            try:
                web_url = "/" + out_path.resolve().relative_to(base_dir.resolve()).as_posix()
            except Exception:
                web_url = ""
            return jsonify({
                "ok": True,
                "provider": provider,
                "id": item_id,
                "kind": kind,
                "data_url": data_url,
                "web_url": web_url,
                "relative_path": rel,
                "filename": out_path.name,
                "local_file": str(out_path),
                "provider_meta": provider_meta,
            })
        except Exception as exc:
            msg = str(exc)
            status = 503 if provider == "gemini" and _is_gemini_capacity_error(msg) else 500
            if status == 503:
                msg = "Gemini / Nano Banana 当前高峰拥塞，模型暂时不可用；请稍后重试，或先切到 Mock/其它生图接口继续搭流程。原始错误：" + msg
            print(f"[ad-generate-image:error] provider={provider} kind={kind} id={item_id} status={status} error={msg}", flush=True)
            return jsonify({"error": msg, "provider": provider, "retryable": status == 503}), status

    @app.route("/api/ad/save-state", methods=["POST"])
    def ad_save_state():
        body = request.get_json(silent=True) or {}
        project = body.get("project") or body
        project_dir = get_session_dir()
        project_dir.mkdir(parents=True, exist_ok=True)
        out_path = project_dir / "ad_project_state.json"
        out_path.write_text(json.dumps(project, ensure_ascii=False, indent=2), encoding="utf-8")
        return jsonify({"ok": True, "path": str(out_path), "project_id": project_dir.name})

    @app.route("/api/ad/load-state")
    def ad_load_state():
        project_dir = get_session_dir()
        state_path = project_dir / "ad_project_state.json"
        if not state_path.exists():
            return jsonify({"ok": False, "error": "saved state not found"}), 404
        return jsonify({
            "ok": True,
            "project_id": project_dir.name,
            "project": json.loads(state_path.read_text(encoding="utf-8")),
        })

    @app.route("/api/ad/export-prompts", methods=["POST"])
    def ad_export_prompts():
        body = request.get_json(silent=True) or {}
        project = body.get("project") or json.loads(template_path.read_text(encoding="utf-8"))
        safe_title = _safe_name(project.get("title") or "ad_prompt_pack", "ad_prompt_pack")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("00_project.json", json.dumps(project, ensure_ascii=False, indent=2))
            zf.writestr("01_all_prompts.md", _export_markdown(project))
            zf.writestr("02_prop_prompts.json", json.dumps(project.get("prop_prompts") or [], ensure_ascii=False, indent=2))
            zf.writestr("03_environment_prompts.json", json.dumps(project.get("environment_prompts") or [], ensure_ascii=False, indent=2))
            zf.writestr("04_character_prompts.json", json.dumps(project.get("character_prompts") or [], ensure_ascii=False, indent=2))
            zf.writestr("05_storyboard_shots.json", json.dumps(project.get("storyboard_shots") or [], ensure_ascii=False, indent=2))
            csv_lines = ["id,title,timecode,duration,environment_id,character_ids,prop_ids,voiceover,visual"]
            for s in project.get("storyboard_shots") or []:
                def q(v):
                    return '"' + str(v or "").replace('"', '""').replace("\n", " ") + '"'
                csv_lines.append(",".join([
                    q(s.get("id")), q(s.get("title")), q(s.get("timecode")), q(s.get("duration")),
                    q(s.get("environment_id")), q(";".join(s.get("character_ids") or [])), q(";".join(s.get("prop_ids") or [])), q(s.get("voiceover")), q(s.get("visual")),
                ]))
            zf.writestr("06_storyboard_table.csv", "\n".join(csv_lines))
            for asset in project.get("assets") or []:
                p = base_dir / asset.get("path", "")
                if p.exists() and p.is_file():
                    zf.write(p, f"99_reference_assets/{p.name}")
        buf.seek(0)
        return send_file(buf, mimetype="application/zip", as_attachment=True, download_name=f"{safe_title}_prompts.zip")

    @app.route("/api/ad/export-videos", methods=["POST"])
    def ad_export_videos():
        body = request.get_json(silent=True) or {}
        project = body.get("project") or json.loads(template_path.read_text(encoding="utf-8"))
        videos = body.get("videos") or []
        safe_title = _safe_name(project.get("title") or "Athena_chapter_videos", "Athena_chapter_videos")
        session_dir = get_session_dir()

        def find_video_file(filename):
            safe = Path(str(filename or "")).name
            if not safe:
                return None
            for subdir in ("video", ""):
                candidate = session_dir / subdir / safe if subdir else session_dir / safe
                if candidate.exists() and candidate.is_file():
                    return candidate
            return None

        buf = io.BytesIO()
        exported = []
        missing = []
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            manifest = {
                "project_title": project.get("title") or "",
                "exported_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                "videos": videos,
            }
            for index, item in enumerate(videos, start=1):
                if not isinstance(item, dict):
                    continue
                filename = item.get("filename") or ""
                path = find_video_file(filename)
                shot_ids = "-".join(item.get("shot_ids") or [])
                name = _safe_name(item.get("title") or item.get("id") or f"video_{index}", f"video_{index}", 48)
                arcname = f"{index:02d}_{_safe_name(item.get('id') or f'V{index:02d}', f'V{index:02d}', 12)}_{name}"
                if shot_ids:
                    arcname += f"_{_safe_name(shot_ids, 'shots', 40)}"
                arcname += ".mp4"
                if path:
                    zf.write(path, arcname)
                    exported.append({"id": item.get("id"), "filename": filename, "archive_name": arcname})
                else:
                    missing.append({"id": item.get("id"), "filename": filename})
            manifest["exported"] = exported
            manifest["missing"] = missing
            zf.writestr("00_video_manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
            lines = [
                f"项目：{project.get('title') or ''}",
                f"导出时间：{manifest['exported_at']}",
                "",
                f"已导出视频：{len(exported)}",
                f"缺失视频：{len(missing)}",
                "",
                "命名规则：序号_段落ID_段落标题_源镜头ID.mp4",
            ]
            for item in exported:
                lines.append(f"- {item['archive_name']}")
            if missing:
                lines.extend(["", "缺失："])
                for item in missing:
                    lines.append(f"- {item.get('id')}: {item.get('filename') or '无本地文件名'}")
            zf.writestr("00_视频导出说明.txt", "\n".join(lines) + "\n")
        buf.seek(0)
        return send_file(buf, mimetype="application/zip", as_attachment=True, download_name=f"{safe_title}_chapter_videos.zip")
