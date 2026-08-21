#!/usr/bin/env python3
"""Probe and call Seedance video generation through openai-next or Ark.

This script is intentionally dependency-free. It supports two use cases:

1. Probe the user's openai-next-compatible API to discover which payload works.
2. Call the official Volcengine Ark Seedance task API when ARK_API_KEY is set.
"""

from __future__ import annotations

import argparse
import builtins
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any


DEFAULT_OPENAI_NEXT_BASE_URL = "https://api.openai-next.com"
DEFAULT_OPENAI_NEXT_API_KEY = ""
DEFAULT_SEEDANCE_MODEL = "doubao-seedance-2-0-260128"


def print(*args: Any, **kwargs: Any) -> None:
    kwargs.setdefault("flush", True)
    builtins.print(*args, **kwargs)


def redact(value: str) -> str:
    if len(value) <= 12:
        return "***"
    return f"{value[:6]}...{value[-4:]}"


def request_json(
    method: str,
    url: str,
    api_key: str,
    body: dict[str, Any] | None = None,
    timeout: int = 60,
) -> tuple[int, dict[str, str], Any]:
    if urllib.parse.urlparse(url).netloc == "api.openai-next.com":
        return request_json_with_curl(method, url, api_key, body, timeout)

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    data = None
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            raw = response.read()
            parsed = parse_body(raw)
            return response.status, dict(response.headers), parsed
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        return exc.code, dict(exc.headers), parse_body(raw)


def request_json_with_curl(
    method: str,
    url: str,
    api_key: str,
    body: dict[str, Any] | None = None,
    timeout: int = 60,
) -> tuple[int, dict[str, str], Any]:
    # openai-next currently blocks Python urllib with Cloudflare 1010, while
    # system curl works reliably from this machine.
    cmd = [
        "curl",
        "-sS",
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

    completed = subprocess.run(cmd, check=False, capture_output=True)
    stdout = completed.stdout.decode("utf-8", errors="replace")
    stderr = completed.stderr.decode("utf-8", errors="replace")
    marker = "\nHTTP_STATUS:"
    if marker not in stdout:
        raise RuntimeError(f"curl did not return an HTTP status. stderr={stderr.strip()}")
    content, status_text = stdout.rsplit(marker, 1)
    status = int(status_text.strip().splitlines()[0])
    return status, {}, parse_body(content.encode("utf-8"))


def parse_body(raw: bytes) -> Any:
    text = raw.decode("utf-8", errors="replace")
    if not text:
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def compact(value: Any, limit: int = 1600) -> str:
    text = json.dumps(value, ensure_ascii=False, indent=2) if not isinstance(value, str) else value
    if len(text) <= limit:
        return text
    return text[:limit] + "\n...<truncated>"


def first_string_by_key(value: Any, wanted: set[str]) -> str | None:
    if isinstance(value, dict):
        for key, item in value.items():
            if key in wanted and isinstance(item, str) and item:
                return item
        for item in value.values():
            found = first_string_by_key(item, wanted)
            if found:
                return found
    elif isinstance(value, list):
        for item in value:
            found = first_string_by_key(item, wanted)
            if found:
                return found
    return None


def collect_urls(value: Any) -> list[str]:
    urls: list[str] = []
    if isinstance(value, dict):
        for item in value.values():
            urls.extend(collect_urls(item))
    elif isinstance(value, list):
        for item in value:
            urls.extend(collect_urls(item))
    elif isinstance(value, str):
        if value.startswith(("http://", "https://")):
            urls.append(value)
    return urls


def looks_successful(value: Any) -> bool:
    if not isinstance(value, dict):
        return False
    if value.get("error"):
        return False
    status = str(value.get("status", "")).lower()
    if status in {"failed", "error", "expired", "cancelled", "canceled"}:
        return False
    if first_string_by_key(value, {"id", "task_id", "taskId"}):
        return True
    if collect_urls(value):
        return True
    return False


def openai_next_payloads(args: argparse.Namespace) -> list[tuple[str, dict[str, Any]]]:
    prompt = args.prompt
    model = args.model
    common = {
        "model": model,
        "duration": args.duration,
        "resolution": args.resolution,
        "ratio": args.ratio,
        "generate_audio": args.audio,
        "watermark": args.watermark,
    }
    return [
        (
            "prompt-style",
            {
                **common,
                "prompt": prompt,
            },
        ),
        (
            "ark-content-style",
            {
                **common,
                "content": [
                    {
                        "type": "text",
                        "text": prompt,
                    }
                ],
            },
        ),
        (
            "openai-input-style",
            {
                **common,
                "input": prompt,
            },
        ),
    ]


def candidate_poll_urls(base_url: str, create_path: str, task_id: str) -> list[str]:
    base = base_url.rstrip("/")
    quoted = urllib.parse.quote(task_id, safe="")
    paths = [
        f"{create_path.rstrip('/')}/{quoted}",
        f"/v1/video/generations/{quoted}",
        f"/v1/video/tasks/{quoted}",
        f"/v1/videos/tasks/{quoted}",
        f"/v1/tasks/{quoted}",
        f"/v1/task/{quoted}",
    ]
    seen: set[str] = set()
    urls: list[str] = []
    for path in paths:
        url = base + path
        if url not in seen:
            seen.add(url)
            urls.append(url)
    return urls


def download_url(url: str, output: Path) -> None:
    output.parent.mkdir(parents=True, exist_ok=True)
    completed = subprocess.run(
        ["curl", "-L", "-sS", "--max-time", "300", "-o", str(output), url],
        check=False,
        capture_output=True,
    )
    if completed.returncode != 0:
        stderr = completed.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"curl download failed: {stderr}")


def run_openai_next(args: argparse.Namespace) -> int:
    base_url = args.base_url.rstrip("/")
    api_key = args.api_key
    print(f"Provider: openai-next")
    print(f"Base URL: {base_url}")
    print(f"API key: {redact(api_key)}")
    print(f"Model: {args.model}")

    if args.list_models:
        status, _, body = request_json("GET", f"{base_url}/v1/models", api_key, timeout=30)
        print(f"\nGET /v1/models -> HTTP {status}")
        ids = []
        if isinstance(body, dict):
            for item in body.get("data", []):
                if isinstance(item, dict) and item.get("id"):
                    ids.append(str(item["id"]))
        for model_id in ids:
            if "seedance" in model_id.lower():
                print(f"- {model_id}")

    create_path = "/v1/video/generations"
    create_url = f"{base_url}{create_path}"
    successful_body: Any = None
    successful_name: str | None = None

    for name, payload in openai_next_payloads(args):
        print(f"\nTrying payload: {name}")
        print(compact(payload, limit=1200))
        status, _, body = request_json("POST", create_url, api_key, payload, timeout=args.create_timeout)
        print(f"POST {create_path} -> HTTP {status}")
        print(compact(body))
        if 200 <= status < 300 and looks_successful(body):
            successful_body = body
            successful_name = name
            break

    if successful_body is None:
        print("\nNo payload shape produced a successful task or URL.")
        return 2

    print(f"\nSuccessful payload: {successful_name}")
    urls = collect_urls(successful_body)
    video_url = next((url for url in urls if url.lower().split("?")[0].endswith((".mp4", ".mov", ".webm"))), None)
    if not video_url and urls:
        video_url = urls[0]

    task_id = first_string_by_key(successful_body, {"id", "task_id", "taskId"})
    if video_url:
        print(f"Video URL: {video_url}")
        if args.output:
            download_url(video_url, Path(args.output))
            print(f"Downloaded: {args.output}")
        return 0

    if not task_id:
        print("The response looked successful but no task id or video URL was found.")
        return 3

    print(f"Task ID: {task_id}")
    if not args.poll:
        print("Polling disabled. Re-run with --poll to wait for completion.")
        return 0

    return poll_task(
        api_key=api_key,
        urls=candidate_poll_urls(base_url, create_path, task_id),
        output=Path(args.output) if args.output else None,
        poll_interval=args.poll_interval,
        max_wait=args.max_wait,
    )


def run_ark(args: argparse.Namespace) -> int:
    api_key = args.api_key or os.environ.get("ARK_API_KEY", "")
    if not api_key:
        print("ARK_API_KEY is required for provider=ark.")
        return 2
    base_url = args.base_url.rstrip("/")
    create_url = f"{base_url}/api/v3/contents/generations/tasks"
    body = {
        "model": args.model,
        "content": [
            {
                "type": "text",
                "text": args.prompt,
            }
        ],
        "duration": args.duration,
        "resolution": args.resolution,
        "ratio": args.ratio,
        "generate_audio": args.audio,
        "watermark": args.watermark,
    }
    print("Provider: ark")
    print(f"Base URL: {base_url}")
    print(f"API key: {redact(api_key)}")
    print(compact(body, limit=1200))
    status, _, response_body = request_json("POST", create_url, api_key, body, timeout=args.create_timeout)
    print(f"POST /api/v3/contents/generations/tasks -> HTTP {status}")
    print(compact(response_body))
    if not (200 <= status < 300):
        return 2
    task_id = first_string_by_key(response_body, {"id", "task_id", "taskId"})
    if not task_id:
        print("No task id found.")
        return 3
    if not args.poll:
        return 0
    return poll_task(
        api_key=api_key,
        urls=[f"{base_url}/api/v3/contents/generations/tasks/{urllib.parse.quote(task_id, safe='')}"],
        output=Path(args.output) if args.output else None,
        poll_interval=args.poll_interval,
        max_wait=args.max_wait,
    )


def poll_task(
    api_key: str,
    urls: list[str],
    output: Path | None,
    poll_interval: int,
    max_wait: int,
) -> int:
    deadline = time.time() + max_wait
    working_url: str | None = None
    last_body: Any = None

    while time.time() < deadline:
        poll_urls = [working_url] if working_url else urls
        assert poll_urls
        for url in poll_urls:
            status, _, body = request_json("GET", url, api_key, timeout=60)
            if status == 404 and working_url is None:
                print(f"GET {url} -> HTTP 404")
                continue
            working_url = url
            last_body = body
            print(f"\nGET {url} -> HTTP {status}")
            print(compact(body))
            if not (200 <= status < 300):
                break
            state = str(first_string_by_key(body, {"status", "state"}) or "").lower()
            urls_found = collect_urls(body)
            video_url = next(
                (item for item in urls_found if item.lower().split("?")[0].endswith((".mp4", ".mov", ".webm"))),
                None,
            )
            if not video_url and state in {"succeeded", "success", "completed", "done"} and urls_found:
                video_url = urls_found[0]
            if video_url:
                print(f"Video URL: {video_url}")
                if output:
                    download_url(video_url, output)
                    print(f"Downloaded: {output}")
                return 0
            if state in {"failed", "error", "expired", "cancelled", "canceled"}:
                print(f"Task ended with status: {state}")
                return 4
            break
        time.sleep(poll_interval)

    print("\nPolling timed out.")
    if last_body is not None:
        print("Last response:")
        print(compact(last_body))
    return 5


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Probe Seedance video generation APIs.")
    parser.add_argument("--provider", choices=["openai-next", "ark"], default="openai-next")
    parser.add_argument("--base-url", default=None)
    parser.add_argument("--api-key", default=None)
    parser.add_argument("--model", default=DEFAULT_SEEDANCE_MODEL)
    parser.add_argument("--prompt", default="一段4秒的视频，清晨的城市街道，阳光穿过树叶，镜头缓慢向前推进，电影感，真实摄影风格。")
    parser.add_argument("--duration", type=int, default=4)
    parser.add_argument("--resolution", default="720p")
    parser.add_argument("--ratio", default="16:9")
    parser.add_argument("--audio", action="store_true", help="Generate synchronized audio.")
    parser.add_argument("--watermark", action="store_true")
    parser.add_argument("--list-models", action="store_true")
    parser.add_argument("--poll", action="store_true")
    parser.add_argument("--poll-interval", type=int, default=20)
    parser.add_argument("--max-wait", type=int, default=900)
    parser.add_argument("--create-timeout", type=int, default=120)
    parser.add_argument("--output", default=None)
    args = parser.parse_args(argv)

    if args.provider == "openai-next":
        args.base_url = args.base_url or os.environ.get("OPENAI_NEXT_BASE_URL", DEFAULT_OPENAI_NEXT_BASE_URL)
        args.api_key = args.api_key or os.environ.get("OPENAI_NEXT_API_KEY", DEFAULT_OPENAI_NEXT_API_KEY)
    else:
        args.base_url = args.base_url or os.environ.get("ARK_BASE_URL", "https://ark.cn-beijing.volces.com")
        args.api_key = args.api_key or os.environ.get("ARK_API_KEY", "")

    return args


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    try:
        return run_openai_next(args) if args.provider == "openai-next" else run_ark(args)
    except KeyboardInterrupt:
        print("\nInterrupted.")
        return 130
    except Exception as exc:
        print(f"\nUnhandled error: {exc.__class__.__name__}: {exc}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
