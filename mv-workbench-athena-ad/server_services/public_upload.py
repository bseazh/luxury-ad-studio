import base64
import io
import mimetypes
import re
import time
from pathlib import Path
from uuid import uuid4

from server_services.config_store import load_config


def split_data_url(value, default_mime="image/jpeg"):
    text = str(value or "")
    if text.startswith("data:") and "," in text:
        head, b64 = text.split(",", 1)
        mime = head.split(";", 1)[0].replace("data:", "") or default_mime
        return b64, mime
    return text, default_mime


def decode_data_url_or_base64(value):
    b64, mime = split_data_url(value)
    return base64.b64decode(b64), mime


def safe_key_part(value, fallback="ref"):
    text = str(value or fallback)
    text = re.sub(r"[^\w\-（）()【】一-鿿]+", "_", text).strip("_")
    return (text or fallback)[:80]


def extension_for_mime(mime, fallback="jpg"):
    ext = mimetypes.guess_extension(mime or "")
    if ext:
        return ext.lstrip(".").replace("jpeg", "jpg")
    return fallback


def public_upload_enabled(cfg=None):
    cfg = cfg or load_config()
    uploader = cfg.get("public_url_upload") or {}
    return bool(uploader.get("enabled") and uploader.get("provider"))


def upload_public_reference(data_url_or_b64, name="reference", mime=None, session_name="default"):
    cfg = load_config()
    uploader = cfg.get("public_url_upload") or {}
    if not uploader.get("enabled"):
        return ""
    provider = str(uploader.get("provider") or "").lower()
    if provider in ("tos", "volcengine_tos", "volcengine-tos"):
        return upload_tos_reference(data_url_or_b64, name, mime, session_name, uploader)
    raise RuntimeError(f"未知 public_url_upload.provider: {provider}")


def upload_public_file(path, name=None, mime=None, session_name="default"):
    cfg = load_config()
    uploader = cfg.get("public_url_upload") or {}
    if not uploader.get("enabled"):
        return ""
    file_path = Path(path)
    guessed_mime = mime or mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
    provider = str(uploader.get("provider") or "").lower()
    if provider in ("tos", "volcengine_tos", "volcengine-tos"):
        return upload_tos_bytes(file_path.read_bytes(), name or file_path.stem, guessed_mime, session_name, uploader)
    raise RuntimeError(f"未知 public_url_upload.provider: {provider}")


def upload_public_bytes(data, name="reference", mime="application/octet-stream", session_name="default"):
    cfg = load_config()
    uploader = cfg.get("public_url_upload") or {}
    if not uploader.get("enabled"):
        return ""
    provider = str(uploader.get("provider") or "").lower()
    if provider in ("tos", "volcengine_tos", "volcengine-tos"):
        return upload_tos_bytes(data, name, mime, session_name, uploader)
    raise RuntimeError(f"未知 public_url_upload.provider: {provider}")


def upload_tos_reference(data_url_or_b64, name, mime, session_name, uploader):
    data, guessed_mime = decode_data_url_or_base64(data_url_or_b64)
    mime = mime or guessed_mime or "image/jpeg"
    return upload_tos_bytes(data, name, mime, session_name, uploader)


def upload_tos_bytes(data, name, mime, session_name, uploader):
    import tos

    mime = mime or "application/octet-stream"
    ext = extension_for_mime(mime)
    prefix = str(uploader.get("prefix") or "mv-workbench-refs").strip("/")
    key = "/".join(
        part for part in [
            prefix,
            safe_key_part(session_name, "session"),
            f"{safe_key_part(name)}_{int(time.time())}_{uuid4().hex[:8]}.{ext}",
        ]
        if part
    )
    client = tos.TosClientV2(
        ak=uploader.get("access_key_id") or uploader.get("ak") or "",
        sk=uploader.get("access_key_secret") or uploader.get("sk") or "",
        endpoint=uploader.get("endpoint") or "",
        region=uploader.get("region") or "",
        enable_verify_ssl=bool(uploader.get("verify_ssl", False)),
    )
    bucket = uploader.get("bucket") or ""
    acl = None
    if uploader.get("acl") == "public-read":
        acl = tos.ACLType.ACL_Public_Read
    client.put_object(bucket, key, content=io.BytesIO(data), content_type=mime, acl=acl)

    public_base = str(uploader.get("public_base_url") or "").rstrip("/")
    if public_base:
        return f"{public_base}/{key}"
    expires = int(uploader.get("expires", 24 * 3600))
    signed = client.pre_signed_url(tos.HttpMethodType.Http_Method_Get, bucket, key, expires=expires)
    return signed.signed_url if hasattr(signed, "signed_url") else str(signed)
