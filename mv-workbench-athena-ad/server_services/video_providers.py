import base64
import json
import re
import subprocess
import time
from uuid import uuid4


def _post_with_retry(session, *args, attempts=3, backoff=1.5, **kwargs):
    """POST that retries only transient connection/TLS failures.

    Covers ProxyError (dead HTTP(S)_PROXY → BrokenPipe) and SSLEOFError
    (interrupted TLS handshake). These fail before the request reaches the
    server, so retrying is safe for uploads (no duplicate side effects).
    Any HTTP response — including 4xx/5xx — is returned, never retried here.
    """
    from requests.exceptions import ConnectionError as _ConnError, ProxyError, SSLError, Timeout
    last_err = None
    for attempt in range(1, attempts + 1):
        try:
            return session.post(*args, **kwargs)
        except (ProxyError, SSLError, _ConnError, Timeout) as e:
            last_err = e
            if attempt >= attempts:
                break
            time.sleep(backoff * attempt)
    raise last_err


BAILIAN_CREATE_URL = "https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis"
BAILIAN_QUERY_URL = "https://dashscope.aliyuncs.com/api/v1/tasks/{task_id}"
BAILIAN_UPLOAD_URL = "https://dashscope.aliyuncs.com/api/v1/uploads"
BAILIAN_MODEL = "happyhorse-1.0-r2v"
BAILIAN_PROMPT_MAX_CHARS = 2500

KIE_CREATE_URL = "https://api.kie.ai/api/v1/jobs/createTask"
KIE_QUERY_URL = "https://api.kie.ai/api/v1/jobs/recordInfo"
KIE_UPLOAD_URL = "https://kieai.redpandaai.co/api/file-base64-upload"
KIE_UPLOAD_STREAM_URL = "https://kieai.redpandaai.co/api/file-stream-upload"
KIE_SEEDANCE2_MODEL = "bytedance/seedance-2-fast"

VOLCENGINE_CREATE_URL = "https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks"
VOLCENGINE_QUERY_URL = "https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks/{task_id}"
VOLCENGINE_SEEDANCE2_MODEL = "doubao-seedance-2-0-fast-260128"

OPENAI_NEXT_BASE_URL = "https://api.openai-next.com/seedance"
OPENAI_NEXT_CREATE_PATH = "/v1/video/generations"
OPENAI_NEXT_R2V_CREATE_PATH = "/api/v3/contents/generations/tasks"
OPENAI_NEXT_MODEL = "doubao-seedance-2-0-260128"


class ProviderAPIError(RuntimeError):
    def __init__(self, provider, status_code, detail, message):
        super().__init__(message)
        self.provider = provider
        self.status_code = status_code
        self.detail = detail


def _provider_error_message(provider_name, action, status_code, detail):
    code = detail.get("code") if isinstance(detail, dict) else ""
    message = detail.get("message") if isinstance(detail, dict) else str(detail)
    if code == "Arrearage":
        return (
            f"{provider_name}{action}失败：账号欠费或余额不足。"
            "请先到服务商控制台充值/确认账号状态后再提交视频任务。"
        )
    if code == "InputImageSensitiveContentDetected.PrivacyInformation":
        return (
            f"{provider_name}{action}失败：火山检测到输入参考图可能包含真人或隐私信息，"
            "官网 Seedance 2.0 链路拒绝了这组图片。请先在 Step 2 采用一张非真人/动画化角色图，"
            "或移除真人参考图后再提交。"
        )
    return f"{provider_name}{action}失败 HTTP {status_code}: {detail}"


def _raise_provider_http_error(provider, provider_name, action, resp):
    try:
        detail = resp.json()
    except Exception:
        detail = resp.text[:1000]
    message = _provider_error_message(provider_name, action, resp.status_code, detail)
    raise ProviderAPIError(provider, resp.status_code, detail, message)


def build_bailian_payload(
    prompt,
    storyboard_b64,
    storyboard_mime,
    character_b64,
    character_mime,
    duration,
    ratio,
    character_refs=None,
    environment_b64="",
    environment_mime="image/jpeg",
):
    media = []
    media_labels = []
    media.append({"type": "reference_image", "url": f"data:{storyboard_mime};base64,{storyboard_b64}"})
    media_labels.append("故事板参考图")
    refs = character_refs or []
    if refs:
        for ref in refs[:3]:
            b64 = ref.get("base64") or ""
            mime = ref.get("mime") or character_mime
            if b64:
                media.append({"type": "reference_image", "url": f"data:{mime};base64,{b64}"})
                media_labels.append(f"角色【{ref.get('name') or '角色'}】参考图")
    else:
        media.append({"type": "reference_image", "url": f"data:{character_mime};base64,{character_b64}"})
        media_labels.append("主角色参考图")
    if environment_b64:
        media.append({"type": "reference_image", "url": f"data:{environment_mime};base64,{environment_b64}"})
        media_labels.append("环境参考图")
    prompt = adapt_bailian_reference_prompt(prompt, media_labels)
    return {
        "model": BAILIAN_MODEL,
        "input": {
            "prompt": prompt,
            "media": media,
        },
        "parameters": {
            "resolution": "720P",
            "ratio": ratio,
            "duration": duration,
            "watermark": False,
        },
    }


def build_bailian_payload_from_urls(prompt, media_refs, duration, ratio):
    labels = [ref.get("label") or f"参考图{idx}" for idx, ref in enumerate(media_refs, start=1)]
    prompt = adapt_bailian_reference_prompt(prompt, labels)
    return {
        "model": BAILIAN_MODEL,
        "input": {
            "prompt": prompt,
            "media": [
                {"type": "reference_image", "url": ref["url"]}
                for ref in media_refs
                if ref.get("url")
            ],
        },
        "parameters": {
            "resolution": "720P",
            "ratio": ratio,
            "duration": duration,
            "watermark": False,
        },
    }


def adapt_bailian_reference_prompt(prompt, media_labels):
    """Adapt local Image-N prompt wording to HappyHorse's characterN reference convention."""
    prompt = str(prompt or "").strip()
    mapping = "；".join(
        f"character{idx}={label}" for idx, label in enumerate(media_labels, start=1)
    )
    if mapping:
        prompt = f"参考图对应关系：{mapping}。\n请严格按 character1、character2 等引用对应参考图，不要把故事板中的文字、箭头、边框生成到视频里。\n\n{prompt}"
    for idx in range(1, len(media_labels) + 1):
        prompt = prompt.replace(f"[Image {idx}]", f"character{idx}")
        prompt = prompt.replace(f"Image {idx}", f"character{idx}")
    if len(prompt) > BAILIAN_PROMPT_MAX_CHARS:
        prompt = prompt[:BAILIAN_PROMPT_MAX_CHARS]
    return prompt


def _decode_data_url_or_base64(data):
    text = str(data or "")
    if "," in text and text.startswith("data:"):
        text = text.split(",", 1)[1]
    return base64.b64decode(text)


def _extension_for_mime(mime):
    mime = (mime or "").lower()
    if "png" in mime:
        return "png"
    if "webp" in mime:
        return "webp"
    return "jpg"


def _safe_upload_name(name):
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(name or "image")).strip("._")
    return cleaned[:48] or "image"


def get_bailian_upload_policy(session, bailian_key, model=BAILIAN_MODEL):
    headers = {
        "Authorization": f"Bearer {bailian_key}",
        "Content-Type": "application/json",
    }
    resp = session.get(
        BAILIAN_UPLOAD_URL,
        headers=headers,
        params={"action": "getPolicy", "model": model},
        timeout=30,
    )
    if not resp.ok:
        _raise_provider_http_error("bailian", "百炼", "获取上传凭证", resp)
    data = resp.json().get("data") or {}
    required = ("policy", "signature", "upload_dir", "upload_host", "oss_access_key_id")
    missing = [key for key in required if not data.get(key)]
    if missing:
        raise RuntimeError(f"百炼上传凭证缺少字段: {missing}")
    return data


def upload_bailian_base64_reference(session, bailian_key, image_b64, mime, name, model=BAILIAN_MODEL):
    policy = get_bailian_upload_policy(session, bailian_key, model)
    ext = _extension_for_mime(mime)
    filename = f"{_safe_upload_name(name)}_{int(time.time())}_{uuid4().hex[:8]}.{ext}"
    key = f"{policy['upload_dir'].rstrip('/')}/{filename}"
    form = {
        "OSSAccessKeyId": policy["oss_access_key_id"],
        "Signature": policy["signature"],
        "policy": policy["policy"],
        "key": key,
        "success_action_status": "200",
    }
    if policy.get("x_oss_object_acl"):
        form["x-oss-object-acl"] = policy["x_oss_object_acl"]
    if policy.get("x_oss_forbid_overwrite"):
        form["x-oss-forbid-overwrite"] = policy["x_oss_forbid_overwrite"]
    if policy.get("x_oss_security_token"):
        form["x-oss-security-token"] = policy["x_oss_security_token"]

    image_bytes = _decode_data_url_or_base64(image_b64)
    resp = _post_with_retry(
        session,
        policy["upload_host"],
        data=form,
        files={"file": (filename, image_bytes, mime or "image/jpeg")},
        timeout=120,
    )
    if not 200 <= resp.status_code < 300:
        raise RuntimeError(f"百炼临时文件上传失败 HTTP {resp.status_code}: {resp.text[:500]}")
    return f"oss://{key}"


def submit_bailian(session, bailian_key, payload):
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {bailian_key}",
        "X-DashScope-Async": "enable",
        "X-DashScope-OssResourceResolve": "enable",
    }
    resp = session.post(BAILIAN_CREATE_URL, headers=headers, json=payload, timeout=90)
    if not resp.ok:
        _raise_provider_http_error("bailian", "百炼", "提交", resp)
    result = resp.json()
    task_id = result.get("output", {}).get("task_id")
    if not task_id:
        raise RuntimeError(f"百炼提交失败: {result}")
    return task_id, result


def poll_bailian_once(session, task_id, bailian_key):
    headers = {"Authorization": f"Bearer {bailian_key}"}
    resp = session.get(BAILIAN_QUERY_URL.format(task_id=task_id), headers=headers, timeout=30)
    resp.raise_for_status()
    result = resp.json()
    output = result.get("output", {})
    return {
        "status": output.get("task_status", "UNKNOWN"),
        "video_url": output.get("video_url", ""),
        "detail": result,
    }


def kie_upload_base64(session, image_b64, mime, file_name, kie_key, session_name):
    data_url = image_b64 if image_b64.startswith("data:") else f"data:{mime};base64,{image_b64}"
    body = {
        "base64Data": data_url,
        "uploadPath": f"images/mv-workbench/{session_name}",
        "fileName": file_name,
    }
    headers = {"Authorization": f"Bearer {kie_key}", "Content-Type": "application/json"}
    resp = _post_with_retry(session, KIE_UPLOAD_URL, headers=headers, json=body, timeout=120)
    if not resp.ok:
        raise RuntimeError(f"KIE 文件上传失败 HTTP {resp.status_code}: {resp.text[:500]}")
    data = resp.json()
    url = data.get("data", {}).get("downloadUrl") or data.get("downloadUrl")
    if not url:
        raise RuntimeError(f"KIE 文件上传没有返回 downloadUrl: {data}")
    return url


def kie_upload_file_stream(session, file_obj, file_name, kie_key, session_name, upload_kind="videos"):
    upload_path = f"{upload_kind}/mv-workbench/{session_name}"
    headers = {"Authorization": f"Bearer {kie_key}"}
    resp = session.post(
        KIE_UPLOAD_STREAM_URL,
        headers=headers,
        files={"file": (file_name, file_obj)},
        data={"uploadPath": upload_path, "fileName": file_name},
        timeout=300,
    )
    if not resp.ok:
        raise RuntimeError(f"KIE 文件流上传失败 HTTP {resp.status_code}: {resp.text[:500]}")
    data = resp.json()
    url = data.get("data", {}).get("downloadUrl") or data.get("downloadUrl") or data.get("url")
    if not url:
        raise RuntimeError(f"KIE 文件流上传没有返回 downloadUrl: {data}")
    return url


def build_kie_seedance2_reference_payload(prompt, reference_image_urls, aspect_ratio="16:9", duration=15):
    """Build KIE SeedDance 2 multimodal reference-to-video payload.

    KIE documents first/last-frame i2v and multimodal reference-to-video as
    separate scenarios. This workbench uses reference images only.
    """
    payload = {
        "model": KIE_SEEDANCE2_MODEL,
        "input": {
            "prompt": prompt,
            "reference_image_urls": reference_image_urls,
            "duration": int(duration or 15),
            "aspect_ratio": aspect_ratio,
            "resolution": "720p",
            "generate_audio": False,
            "web_search": False,
        },
    }
    return payload


def build_kie_seedance2_video_revision_payload(prompt, reference_video_urls, reference_image_urls, aspect_ratio="16:9"):
    """Build KIE SeedDance 2 video-input revision payload.

    This intentionally uses multimodal references only. It must not include
    first_frame_url or last_frame_url, which belong to a separate i2v mode.
    """
    payload = {
        "model": KIE_SEEDANCE2_MODEL,
        "input": {
            "prompt": prompt,
            "reference_video_urls": reference_video_urls,
            "reference_image_urls": reference_image_urls,
            "duration": 10,
            "aspect_ratio": aspect_ratio,
            "resolution": "720p",
            "generate_audio": False,
            "web_search": False,
        },
    }
    return payload


def _volcengine_data_url(image_b64, mime="image/jpeg"):
    text = str(image_b64 or "")
    if text.startswith("data:"):
        return text
    return f"data:{mime or 'image/jpeg'};base64,{text}"


def build_volcengine_seedance2_payload(
    prompt,
    reference_images,
    model=VOLCENGINE_SEEDANCE2_MODEL,
    duration=10,
    ratio="16:9",
):
    content = [{"type": "text", "text": str(prompt or "").strip()}]
    for ref in reference_images or []:
        url = ref.get("url") or _volcengine_data_url(ref.get("base64"), ref.get("mime") or "image/jpeg")
        if url:
            content.append({
                "type": "image_url",
                "image_url": {"url": url},
                "role": ref.get("role") or "reference_image",
            })
    duration = int(duration or 15)
    ratio = "9:16" if ratio == "9:16" else "16:9"
    return {
        "model": model or VOLCENGINE_SEEDANCE2_MODEL,
        "content": content,
        "duration": duration,
        "ratio": ratio,
        "resolution": "720p",
        "watermark": False,
        "generate_audio": False,
        "parameters": {
            "duration": duration,
            "ratio": ratio,
            "resolution": "720p",
            "watermark": False,
            "generate_audio": False,
        },
    }


def _extract_volcengine_task_id(result):
    if not isinstance(result, dict):
        return ""
    return (
        result.get("id")
        or result.get("task_id")
        or result.get("taskId")
        or (result.get("data") or {}).get("id")
        or (result.get("data") or {}).get("task_id")
        or (result.get("data") or {}).get("taskId")
        or ""
    )


def _extract_volcengine_video_url(result):
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except Exception:
            return result if result.startswith("http") else ""
    if not isinstance(result, dict):
        return ""
    for key in ("video_url", "videoUrl", "url", "result_url", "resultUrl"):
        value = result.get(key)
        if isinstance(value, str) and value.startswith("http"):
            return value
    for key in ("urls", "video_urls", "videoUrls", "result_urls", "resultUrls"):
        value = result.get(key)
        if isinstance(value, list) and value:
            first = value[0]
            if isinstance(first, str):
                return first
            if isinstance(first, dict):
                nested = _extract_volcengine_video_url(first)
                if nested:
                    return nested
    for key in ("content", "output", "result", "data"):
        nested = _extract_volcengine_video_url(result.get(key))
        if nested:
            return nested
    return ""


def submit_volcengine_seedance2(session, ark_key, payload):
    headers = {
        "Authorization": f"Bearer {ark_key}",
        "Content-Type": "application/json",
    }
    resp = session.post(VOLCENGINE_CREATE_URL, headers=headers, json=payload, timeout=120)
    if not resp.ok:
        _raise_provider_http_error("volcengine-seedance2", "火山 Seedance 2.0", "提交", resp)
    result = resp.json()
    task_id = _extract_volcengine_task_id(result)
    if not task_id:
        raise RuntimeError(f"火山 Seedance 2.0 提交失败: {result}")
    return task_id, result


def poll_volcengine_once(session, task_id, ark_key):
    headers = {"Authorization": f"Bearer {ark_key}"}
    resp = session.get(VOLCENGINE_QUERY_URL.format(task_id=task_id), headers=headers, timeout=60)
    if not resp.ok:
        _raise_provider_http_error("volcengine-seedance2", "火山 Seedance 2.0", "查询", resp)
    result = resp.json()
    status_raw = str(
        result.get("status")
        or (result.get("data") or {}).get("status")
        or (result.get("output") or {}).get("status")
        or ""
    ).lower()
    status = {
        "queued": "PENDING",
        "pending": "PENDING",
        "running": "RUNNING",
        "processing": "RUNNING",
        "in_progress": "RUNNING",
        "succeeded": "SUCCEEDED",
        "success": "SUCCEEDED",
        "completed": "SUCCEEDED",
        "failed": "FAILED",
        "fail": "FAILED",
        "error": "FAILED",
        "cancelled": "CANCELED",
        "canceled": "CANCELED",
    }.get(status_raw, status_raw.upper() if status_raw else "PENDING")
    return {
        "status": status,
        "video_url": _extract_volcengine_video_url(result),
        "progress": result.get("progress") or (result.get("data") or {}).get("progress"),
        "error": result.get("error") or result.get("message") or (result.get("data") or {}).get("error") or "",
        "detail": result,
    }



def _parse_json_body(text):
    if text is None:
        return None
    if isinstance(text, bytes):
        text = text.decode("utf-8", errors="replace")
    if not text:
        return None
    try:
        return json.loads(text)
    except Exception:
        return text


def _request_json_with_curl(method, url, api_key, body=None, timeout=120):
    variants = [
        ("http1.1", ["--http1.1"]),
        ("http1.1-tls1.2", ["--http1.1", "--tlsv1.2"]),
        ("tls1.2", ["--tlsv1.2"]),
        ("http1.1-insecure", ["--http1.1", "-k"]),
    ]
    failures = []
    for variant_name, variant_flags in variants:
        for attempt in range(1, 4):
            cmd = [
                "curl",
                "-sS",
                *variant_flags,
                "--connect-timeout",
                "30",
                "--max-time",
                str(timeout),
                "-X",
                method,
                "-w",
                "\nHTTP_STATUS:%{http_code}\n",
                url,
                "-H",
                f"Authorization: Bearer {api_key}",
                "-H",
                "Content-Type: application/json",
            ]
            if body is not None:
                cmd.extend(["-d", json.dumps(body, ensure_ascii=False)])
            completed = subprocess.run(cmd, check=False, capture_output=True, timeout=timeout + 40)
            stdout = completed.stdout.decode("utf-8", errors="replace")
            stderr = completed.stderr.decode("utf-8", errors="replace")
            marker = "\nHTTP_STATUS:"
            if marker not in stdout:
                failures.append({
                    "variant": variant_name,
                    "attempt": attempt,
                    "curl_exit": completed.returncode,
                    "stderr": stderr.strip()[:800],
                    "stdout": stdout.strip()[:800],
                })
                time.sleep(min(attempt, 3))
                continue
            content, status_text = stdout.rsplit(marker, 1)
            status = int(status_text.strip().splitlines()[0])
            parsed = _parse_json_body(content)
            if status != 0 and completed.returncode == 0:
                return status, parsed
            failures.append({
                "variant": variant_name,
                "attempt": attempt,
                "http_status": status,
                "curl_exit": completed.returncode,
                "stderr": stderr.strip()[:800],
                "stdout": content.strip()[:800],
            })
            time.sleep(min(attempt, 3))
    return 0, {
        "error": "curl request failed before receiving a valid HTTP response",
        "attempts": failures,
        "url": url,
    }


def _request_json_maybe_curl(session, method, url, api_key, body=None, timeout=120):
    # openai-next has been observed to reject Python urllib with Cloudflare 1010.
    # Use system curl for that domain, matching the standalone probe script.
    if "api.openai-next.com" in url:
        return _request_json_with_curl(method, url, api_key, body, timeout=timeout)
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    if method.upper() == "GET":
        resp = session.get(url, headers=headers, timeout=timeout)
    else:
        resp = session.post(url, headers=headers, json=body, timeout=timeout)
    try:
        data = resp.json()
    except Exception:
        data = resp.text
    return resp.status_code, data


def _openai_next_seedance_base_url(base_url):
    base_url = (base_url or OPENAI_NEXT_BASE_URL).rstrip("/")
    if base_url == "https://api.openai-next.com":
        return "https://api.openai-next.com/seedance"
    if base_url.endswith("/seedance"):
        return base_url
    return base_url


def _first_string_by_key(value, wanted):
    if isinstance(value, dict):
        for key, item in value.items():
            if key in wanted and isinstance(item, str) and item:
                return item
        for item in value.values():
            found = _first_string_by_key(item, wanted)
            if found:
                return found
    elif isinstance(value, list):
        for item in value:
            found = _first_string_by_key(item, wanted)
            if found:
                return found
    return None


def _collect_urls(value):
    urls = []
    if isinstance(value, dict):
        for item in value.values():
            urls.extend(_collect_urls(item))
    elif isinstance(value, list):
        for item in value:
            urls.extend(_collect_urls(item))
    elif isinstance(value, str) and value.startswith(("http://", "https://")):
        urls.append(value)
    return urls


def _normalize_video_task_status(raw_status):
    status_raw = str(raw_status or "").lower()
    return {
        "queued": "PENDING",
        "pending": "PENDING",
        "created": "PENDING",
        "running": "RUNNING",
        "processing": "RUNNING",
        "in_progress": "RUNNING",
        "succeeded": "SUCCEEDED",
        "success": "SUCCEEDED",
        "completed": "SUCCEEDED",
        "done": "SUCCEEDED",
        "failed": "FAILED",
        "fail": "FAILED",
        "error": "FAILED",
        "expired": "FAILED",
        "cancelled": "CANCELED",
        "canceled": "CANCELED",
    }.get(status_raw, status_raw.upper() if status_raw else "PENDING")


def _extract_openai_next_task_id(result):
    return _first_string_by_key(result, {"task_id", "taskId", "id"}) or ""


def _extract_openai_next_video_url(result):
    urls = _collect_urls(result)
    for item in urls:
        if item.lower().split("?")[0].endswith((".mp4", ".mov", ".webm")):
            return item
    if isinstance(result, dict):
        metadata = result.get("metadata") or {}
        if isinstance(metadata, dict) and isinstance(metadata.get("url"), str):
            return metadata["url"]
    return urls[0] if urls else ""


def build_openai_next_seedance2_payload(
    prompt,
    model=OPENAI_NEXT_MODEL,
    duration=5,
    ratio="16:9",
    resolution="720p",
):
    duration = max(1, int(duration or 5))
    ratio = "9:16" if ratio == "9:16" else "16:9"
    resolution = str(resolution or "720p")
    return {
        "model": model or OPENAI_NEXT_MODEL,
        "prompt": str(prompt or "").strip(),
        "duration": duration,
        "resolution": resolution,
        "ratio": ratio,
        "generate_audio": False,
        "watermark": False,
    }


def build_openai_next_seedance2_r2v_payload(
    prompt,
    reference_images,
    model=OPENAI_NEXT_MODEL,
    duration=5,
    ratio="16:9",
    resolution="720p",
):
    duration = max(1, int(duration or 5))
    ratio = "9:16" if ratio == "9:16" else "16:9"
    resolution = str(resolution or "720p")
    content = [{"type": "text", "text": str(prompt or "").strip()}]
    for ref in reference_images or []:
        label = str(ref.get("label") or ref.get("role") or "reference_image").strip()
        url = ref.get("url") or _volcengine_data_url(ref.get("base64"), ref.get("mime") or "image/jpeg")
        if url:
            content.append({"type": "text", "text": f"Reference image role: {label}"})
            content.append({
                "type": "image_url",
                "image_url": {"url": url},
            })
    return {
        "model": model or OPENAI_NEXT_MODEL,
        "content": content,
        "duration": duration,
        "resolution": resolution,
        "ratio": ratio,
        "generate_audio": False,
        "watermark": False,
    }


def submit_openai_next_seedance2(session, api_key, base_url, payload):
    base_url = (base_url or OPENAI_NEXT_BASE_URL).rstrip("/")
    create_url = f"{base_url}{OPENAI_NEXT_CREATE_PATH}"
    status, result = _request_json_maybe_curl(session, "POST", create_url, api_key, payload, timeout=180)
    if not (200 <= status < 300):
        message = _provider_error_message("openai-next Seedance 2.0", "提交", status, result)
        raise ProviderAPIError("openai-next-seedance2", status, result, message)
    task_id = _extract_openai_next_task_id(result)
    video_url = _extract_openai_next_video_url(result)
    if not task_id and video_url:
        task_id = f"openai_next_{int(time.time())}_{uuid4().hex[:8]}"
    if not task_id:
        raise RuntimeError(f"openai-next Seedance 2.0 提交失败: {result}")
    return task_id, result


def submit_openai_next_seedance2_r2v(session, api_key, base_url, payload):
    base_url = _openai_next_seedance_base_url(base_url)
    create_url = f"{base_url}{OPENAI_NEXT_R2V_CREATE_PATH}"
    status, result = _request_json_maybe_curl(session, "POST", create_url, api_key, payload, timeout=180)
    if not (200 <= status < 300):
        message = _provider_error_message("openai-next Seedance 2.0 R2V", "提交", status, result)
        raise ProviderAPIError("openai-next-seedance2", status, result, message)
    task_id = _extract_openai_next_task_id(result)
    video_url = _extract_openai_next_video_url(result)
    if not task_id and video_url:
        task_id = f"openai_next_r2v_{int(time.time())}_{uuid4().hex[:8]}"
    if not task_id:
        raise RuntimeError(f"openai-next Seedance 2.0 R2V 提交失败: {result}")
    return task_id, result


def poll_openai_next_once(session, task_id, api_key, base_url):
    base_url = _openai_next_seedance_base_url(base_url)
    quoted = str(task_id).strip()
    urls = [
        f"{base_url}{OPENAI_NEXT_R2V_CREATE_PATH}/{quoted}",
        f"https://api.openai-next.com{OPENAI_NEXT_CREATE_PATH}/{quoted}",
        f"https://api.openai-next.com/v1/tasks/{quoted}",
    ]
    last_status = 0
    last_result = None
    for url in urls:
        status, result = _request_json_maybe_curl(session, "GET", url, api_key, timeout=90)
        last_status, last_result = status, result
        if status == 404:
            continue
        if not (200 <= status < 300):
            message = _provider_error_message("openai-next Seedance 2.0", "查询", status, result)
            raise ProviderAPIError("openai-next-seedance2", status, result, message)
        raw_status = ""
        if isinstance(result, dict):
            raw_status = _first_string_by_key(result, {"status", "state"}) or (result.get("data") or {}).get("status") or ""
        return {
            "status": _normalize_video_task_status(raw_status),
            "video_url": _extract_openai_next_video_url(result),
            "progress": (result.get("progress") if isinstance(result, dict) else None),
            "error": (result.get("error") or result.get("message") if isinstance(result, dict) else ""),
            "detail": result,
        }
    message = _provider_error_message("openai-next Seedance 2.0", "查询", last_status, last_result)
    raise ProviderAPIError("openai-next-seedance2", last_status or 404, last_result, message)


def submit_kie_seedance2(session, kie_key, prompt, reference_image_urls, aspect_ratio="16:9", duration=15):
    payload = build_kie_seedance2_reference_payload(prompt, reference_image_urls, aspect_ratio, duration)
    headers = {"Authorization": f"Bearer {kie_key}", "Content-Type": "application/json"}
    resp = session.post(KIE_CREATE_URL, headers=headers, json=payload, timeout=120)
    if not resp.ok:
        _raise_provider_http_error("kie-seedance2", "KIE SeedDance 2", "提交", resp)
    result = resp.json()
    data = result.get("data") or {}
    task_id = data.get("taskId") or result.get("taskId")
    if not task_id:
        raise RuntimeError(f"KIE SeedDance 2 提交失败: {result}")
    return task_id, result


def submit_kie_seedance2_video_revision(
    session,
    kie_key,
    prompt,
    reference_video_urls,
    reference_image_urls,
    aspect_ratio="16:9",
):
    payload = build_kie_seedance2_video_revision_payload(
        prompt,
        reference_video_urls,
        reference_image_urls,
        aspect_ratio,
    )
    headers = {"Authorization": f"Bearer {kie_key}", "Content-Type": "application/json"}
    resp = session.post(KIE_CREATE_URL, headers=headers, json=payload, timeout=120)
    if not resp.ok:
        _raise_provider_http_error("kie-seedance2", "KIE SeedDance 2", "视频修改提交", resp)
    result = resp.json()
    data = result.get("data") or {}
    task_id = data.get("taskId") or result.get("taskId")
    if not task_id:
        raise RuntimeError(f"KIE SeedDance 2 视频修改提交失败: {result}")
    return task_id, result


def extract_kie_video_url(result_json):
    if isinstance(result_json, str):
        try:
            result_json = json.loads(result_json)
        except Exception:
            return ""
    if not isinstance(result_json, dict):
        return ""
    for key in ("resultUrls", "result_urls", "videoUrls", "video_urls"):
        value = result_json.get(key)
        if isinstance(value, list) and value:
            return value[0]
    for key in ("resultUrl", "videoUrl", "url"):
        value = result_json.get(key)
        if isinstance(value, str):
            return value
    return ""


def poll_kie_once(session, task_id, kie_key):
    headers = {"Authorization": f"Bearer {kie_key}"}
    resp = session.get(KIE_QUERY_URL, headers=headers, params={"taskId": task_id}, timeout=60)
    resp.raise_for_status()
    result = resp.json()
    data = result.get("data") or {}
    state = (data.get("state") or "").lower()
    status = {
        "success": "SUCCEEDED",
        "fail": "FAILED",
        "failed": "FAILED",
        "error": "FAILED",
        "cancel": "CANCELED",
        "canceled": "CANCELED",
        "queueing": "PENDING",
        "generating": "RUNNING",
        "running": "RUNNING",
        "processing": "RUNNING",
        "waiting": "PENDING",
        "wait": "PENDING",
        "pending": "PENDING",
    }.get(state, state.upper() if state else "PENDING")
    return {
        "status": status,
        "video_url": extract_kie_video_url(data.get("resultJson")),
        "progress": data.get("progress"),
        "error": data.get("failMsg") or result.get("msg") or "",
        "detail": result,
    }
