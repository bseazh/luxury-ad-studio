import requests


SUNOAPI_BASE = "https://api.sunoapi.org/api/v1"
SUNOAPI_FILE_UPLOAD_URL = "https://sunoapiorg.redpandaai.co/api/file-stream-upload"


class SunoClient:
    def __init__(self, key_provider, base_url: str = SUNOAPI_BASE):
        self._key_provider = key_provider
        self._base_url = base_url.rstrip("/")

    def request(self, method, path, **kwargs):
        url = f"{self._base_url}{path}"
        key = self._key_provider()
        if not key:
            raise RuntimeError("未配置 Suno API Key。请在 config.json 中设置 sunoapi_key，或设置 SUNOAPI_KEY 环境变量。")
        if "files" in kwargs:
            headers = {"Authorization": f"Bearer {key}"}
        else:
            headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
        kwargs.setdefault("timeout", 60)
        return requests.request(method, url, headers=headers, verify=False, **kwargs)

    def upload_file_stream(self, file_obj, filename: str, upload_path: str = "audio/user-uploads"):
        key = self._key_provider()
        if not key:
            raise RuntimeError("未配置 Suno API Key。请在 config.json 中设置 sunoapi_key，或设置 SUNOAPI_KEY 环境变量。")

        response = requests.post(
            SUNOAPI_FILE_UPLOAD_URL,
            headers={"Authorization": f"Bearer {key}"},
            files={"file": (filename, file_obj)},
            data={"uploadPath": upload_path, "fileName": filename},
            timeout=120,
            verify=False,
        )
        return response
