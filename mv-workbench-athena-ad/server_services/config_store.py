import json
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
CONFIG_PATH = BASE_DIR / "config.json"


def load_config():
    if not CONFIG_PATH.exists():
        return {}
    try:
        return json.loads(CONFIG_PATH.read_text())
    except Exception:
        return {}


def save_config(cfg):
    CONFIG_PATH.write_text(json.dumps(cfg, ensure_ascii=False, indent=2))


def get_gemini_key():
    keys = get_gemini_keys()
    return keys[0] if keys else ""


def get_gemini_keys():
    keys = []
    cfg = load_config()
    if cfg.get("gemini_api_key"):
        keys.append(cfg["gemini_api_key"])
    for key in cfg.get("gemini_api_keys") or []:
        if key:
            keys.append(key)
    env_path = Path.home() / ".bltcy_env"
    if env_path.exists():
        for line in env_path.read_text().splitlines():
            if line.startswith("GEMINI_API_KEY="):
                keys.append(line.split("=", 1)[1].strip())
            elif line.startswith("GEMINI_API_KEYS="):
                keys.extend(k.strip() for k in line.split("=", 1)[1].split(",") if k.strip())
    if os.environ.get("GEMINI_API_KEY"):
        keys.append(os.environ["GEMINI_API_KEY"])
    if os.environ.get("GEMINI_API_KEYS"):
        keys.extend(k.strip() for k in os.environ["GEMINI_API_KEYS"].split(",") if k.strip())
    deduped = []
    seen = set()
    for key in keys:
        if key not in seen:
            deduped.append(key)
            seen.add(key)
    return deduped


def get_bailian_key():
    cfg = load_config()
    if cfg.get("bailian_api_key"):
        return cfg["bailian_api_key"]
    return os.environ.get("BAILIAN_API_KEY", "")


def get_kie_key():
    cfg = load_config()
    if cfg.get("kie_api_key"):
        return cfg["kie_api_key"]
    return os.environ.get("KIE_API_KEY", "")


def get_volcengine_key():
    cfg = load_config()
    if cfg.get("volcengine_api_key"):
        return cfg["volcengine_api_key"]
    if cfg.get("ark_api_key"):
        return cfg["ark_api_key"]
    return os.environ.get("VOLCENGINE_API_KEY") or os.environ.get("ARK_API_KEY", "")


def get_volcengine_model():
    cfg = load_config()
    return (
        cfg.get("volcengine_seedance_model")
        or os.environ.get("VOLCENGINE_SEEDANCE_MODEL")
        or "doubao-seedance-2-0-fast-260128"
    )


def get_openai_next_key():
    cfg = load_config()
    if cfg.get("openai_next_api_key"):
        return cfg["openai_next_api_key"]
    nested = cfg.get("openai_next") or cfg.get("video_api") or {}
    if nested.get("api_key"):
        return nested["api_key"]
    return os.environ.get("OPENAI_NEXT_API_KEY", "")


def get_openai_next_base_url():
    cfg = load_config()
    nested = cfg.get("openai_next") or cfg.get("video_api") or {}
    return (
        cfg.get("openai_next_base_url")
        or nested.get("base_url")
        or nested.get("url")
        or os.environ.get("OPENAI_NEXT_BASE_URL")
        or "https://api.openai-next.com/seedance"
    ).rstrip("/")


def get_openai_next_model():
    cfg = load_config()
    nested = cfg.get("openai_next") or cfg.get("video_api") or {}
    return (
        cfg.get("openai_next_seedance_model")
        or nested.get("model")
        or os.environ.get("OPENAI_NEXT_SEEDANCE_MODEL")
        or "doubao-seedance-2-0-260128"
    )


def get_openai_next_resolution():
    cfg = load_config()
    nested = cfg.get("openai_next") or cfg.get("video_api") or {}
    return (
        cfg.get("openai_next_resolution")
        or nested.get("resolution")
        or os.environ.get("OPENAI_NEXT_RESOLUTION")
        or "720p"
    )


def get_deepseek_key():
    cfg = load_config()
    if cfg.get("deepseek_api_key"):
        return cfg["deepseek_api_key"]
    nested = cfg.get("deepseek") or {}
    if nested.get("api_key"):
        return nested["api_key"]
    return os.environ.get("DEEPSEEK_API_KEY", "")


def get_deepseek_base_url():
    cfg = load_config()
    nested = cfg.get("deepseek") or {}
    return (
        cfg.get("deepseek_base_url")
        or nested.get("base_url")
        or os.environ.get("DEEPSEEK_BASE_URL")
        or "https://api.deepseek.com"
    ).rstrip("/")


def get_deepseek_model():
    cfg = load_config()
    nested = cfg.get("deepseek") or {}
    return (
        cfg.get("deepseek_model")
        or nested.get("model")
        or os.environ.get("DEEPSEEK_MODEL")
        or "deepseek-chat"
    )


def get_default_video_resolution():
    cfg = load_config()
    nested = cfg.get("openai_next") or cfg.get("video_api") or {}
    return (
        cfg.get("default_video_resolution")
        or cfg.get("openai_next_resolution")
        or nested.get("resolution")
        or os.environ.get("MV_WORKBENCH_VIDEO_RESOLUTION")
        or os.environ.get("OPENAI_NEXT_RESOLUTION")
        or "720p"
    )


def get_suno_key():
    cfg = load_config()
    if cfg.get("sunoapi_key"):
        return cfg["sunoapi_key"]
    return os.environ.get("SUNOAPI_KEY", "")
