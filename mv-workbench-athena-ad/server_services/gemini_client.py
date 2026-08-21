import time

import requests

try:
    import httpx
except ImportError:
    httpx = None


def _retry_delay(resp, attempt: int) -> float:
    retry_after = None
    try:
        retry_after = resp.headers.get("retry-after")
    except Exception:
        retry_after = None
    if retry_after:
        try:
            return min(float(retry_after), 30.0)
        except ValueError:
            pass
    base = 8 if getattr(resp, "status_code", 0) in (429, 503) else 3
    return min(base * (attempt + 1), 30.0)


def _is_retryable_status(status_code: int) -> bool:
    return status_code == 429 or status_code >= 500


def call_gemini(model: str, gemini_key: str, body: dict, timeout: int = 120, session_factory=None, max_retries: int = 5) -> dict:
    """Call Gemini generateContent with auto-retry on transient API/network errors."""
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"

    def _raise_for_response(resp):
        try:
            detail = resp.json()
        except Exception:
            detail = resp.text
        raise Exception(f"Gemini {resp.status_code}: {detail}")

    session = session_factory() if session_factory else requests.Session()
    for attempt in range(max_retries):
        try:
            resp = session.post(url, json=body, timeout=timeout)
            if not resp.ok:
                if _is_retryable_status(resp.status_code) and attempt < max_retries - 1:
                    time.sleep(_retry_delay(resp, attempt))
                    continue
                _raise_for_response(resp)
            return resp.json()
        except requests.RequestException as e:
            if attempt < max_retries - 1:
                time.sleep(3 * (attempt + 1))
                continue
            last_requests_err = e
            break
    else:
        last_requests_err = None

    if httpx:
        last_err = None
        fallback_to_requests = False
        timeouts = httpx.Timeout(connect=30.0, read=float(timeout), write=30.0, pool=30.0)
        for attempt in range(max_retries):
            try:
                with httpx.Client(verify=False, timeout=timeouts) as client:
                    resp = client.post(url, json=body)
                    if not resp.is_success:
                        if _is_retryable_status(resp.status_code) and attempt < max_retries - 1:
                            time.sleep(_retry_delay(resp, attempt))
                            continue
                        _raise_for_response(resp)
                    return resp.json()
            except (httpx.RemoteProtocolError, httpx.ConnectError, httpx.ReadTimeout, httpx.WriteTimeout, httpx.PoolTimeout) as e:
                last_err = e
                if attempt < max_retries - 1:
                    time.sleep(3 * (attempt + 1))
                    continue
                raise Exception(f"Gemini 网络错误（重试{max_retries}次后失败）: {e}")
            except RuntimeError as e:
                # Some local httpx/httpcore installs are configured for HTTP/2
                # without the optional h2 dependency. Fall back to requests.
                if "http2" in str(e).lower() and "h2" in str(e).lower():
                    fallback_to_requests = True
                    break
                raise
        if not fallback_to_requests:
            raise Exception(f"Gemini 网络错误（requests={last_requests_err}; httpx={last_err}）")

    raise Exception(f"Gemini 网络错误（重试{max_retries}次后失败）: {last_requests_err}")
