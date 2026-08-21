import json
import re

import requests


class DeepSeekError(RuntimeError):
    pass


def _extract_json_object(text):
    text = str(text or "").strip()
    if not text:
        raise DeepSeekError("DeepSeek returned empty content")
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except Exception:
        pass
    match = re.search(r"(\{[\s\S]*\})", text)
    if match:
        try:
            return json.loads(match.group(1))
        except Exception:
            pass
    raise DeepSeekError("DeepSeek response was not valid JSON")


def call_deepseek_json(session, api_key, base_url, model, system_prompt, user_prompt, timeout=90):
    if not api_key:
        raise DeepSeekError("DeepSeek API key is not configured")
    url = f"{(base_url or 'https://api.deepseek.com').rstrip('/')}/chat/completions"
    payload = {
        "model": model or "deepseek-chat",
        "temperature": 0.75,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    sess = session or requests.Session()
    resp = sess.post(url, headers=headers, json=payload, timeout=timeout)
    try:
        data = resp.json()
    except Exception:
        data = {"raw": resp.text}
    if resp.status_code >= 400:
        raise DeepSeekError(f"DeepSeek HTTP {resp.status_code}: {data}")
    content = (((data.get("choices") or [{}])[0].get("message") or {}).get("content") or "").strip()
    return _extract_json_object(content), data
