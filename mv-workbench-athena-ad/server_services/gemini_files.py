import os
import time

import requests


GEMINI_BASE = "https://generativelanguage.googleapis.com"


def upload_video_to_gemini(file_path, gemini_key, session_factory=None,
                           display_name=None, poll_interval=2, max_wait=300):
    """把本地视频上传到 Gemini Files API（resumable），轮询到 ACTIVE。
    返回 {"uri": file_uri, "mime": mime_type, "name": resource_name}。
    供 generateContent 用 fileData 引用。"""
    session = session_factory() if session_factory else requests.Session()
    size = os.path.getsize(file_path)
    mime = _guess_mime(file_path)
    display_name = display_name or os.path.basename(file_path)

    # 1) 发起 resumable 上传，拿 upload_url
    start_url = f"{GEMINI_BASE}/upload/v1beta/files?key={gemini_key}"
    start_headers = {
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": str(size),
        "X-Goog-Upload-Header-Content-Type": mime,
        "Content-Type": "application/json",
    }
    r = session.post(start_url, headers=start_headers,
                     json={"file": {"display_name": display_name}}, timeout=60)
    if not r.ok:
        raise Exception(f"Files API 发起上传失败 {r.status_code}: {r.text}")
    upload_url = r.headers.get("X-Goog-Upload-URL")
    if not upload_url:
        raise Exception("Files API 未返回 upload URL")

    # 2) 上传字节并 finalize
    with open(file_path, "rb") as f:
        data = f.read()
    up_headers = {
        "Content-Length": str(size),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
    }
    r2 = session.post(upload_url, headers=up_headers, data=data, timeout=600)
    if not r2.ok:
        raise Exception(f"Files API 上传字节失败 {r2.status_code}: {r2.text}")
    info = r2.json().get("file", {})
    name = info.get("name", "")
    uri = info.get("uri", "")
    state = info.get("state", "")

    # 3) 轮询到 ACTIVE（视频需要处理时间）
    waited = 0
    while state == "PROCESSING" and waited < max_wait:
        time.sleep(poll_interval)
        waited += poll_interval
        g = session.get(f"{GEMINI_BASE}/v1beta/{name}?key={gemini_key}", timeout=60)
        if g.ok:
            info = g.json()
            state = info.get("state", "")
            uri = info.get("uri", uri)
    if state != "ACTIVE":
        raise Exception(f"视频处理未就绪，状态={state}（等待{waited}s）")

    return {"uri": uri, "mime": mime, "name": name}


def delete_gemini_file(name, gemini_key, session_factory=None):
    """删除已上传的 Files API 文件（name 形如 files/abc123）。"""
    session = session_factory() if session_factory else requests.Session()
    try:
        session.delete(f"{GEMINI_BASE}/v1beta/{name}?key={gemini_key}", timeout=30)
    except Exception:
        pass


def _guess_mime(path):
    ext = os.path.splitext(path)[1].lower()
    return {
        ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
        ".avi": "video/x-msvideo", ".mkv": "video/x-matroska",
        ".m4v": "video/mp4", ".mpeg": "video/mpeg", ".mpg": "video/mpeg",
    }.get(ext, "video/mp4")
