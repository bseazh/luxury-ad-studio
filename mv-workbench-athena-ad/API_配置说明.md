# 商品广告工作台 API 配置说明

本版已经把你这次提供的两条接口接入到工作台：

- 生图：柏拉图AI `https://api.bltcy.ai/v1/images/generations`
- 生视频：openai-next Seedance 2.0 `https://api.openai-next.com/v1/video/generations`

`config.json` 已按你上传的 key 预配置好。请不要把这个包提交到 GitHub、网盘公开链接或发给无关人员；如担心泄露，后续可在平台后台轮换 key。

## 1. 当前默认设置

```json
{
  "default_video_provider": "openai-next-seedance2",
  "default_video_resolution": "720p",
  "openai_next_seedance_model": "doubao-seedance-2-0-260128",
  "image_api": {
    "provider": "bltcy-image",
    "url": "https://api.bltcy.ai/v1/images/generations",
    "model": "gpt-4o-image",
    "size": "1024x576"
  }
}
```

视频默认请求参数：

```json
{
  "resolution": "720p",
  "ratio": "16:9",
  "generate_audio": false,
  "watermark": false
}
```

页面也保留了 `480p` 选项，测试省额度时可以临时切换；正式默认用 `720p`。

## 2. 页面怎么选

打开：

```text
http://127.0.0.1:8642/ad-workbench.html
```

右上角默认已经选好：

- 生图 Provider：`柏拉图AI 生图API（已接入）`
- 生图尺寸：`1024×576（16:9）`
- 生视频 Provider：`openai-next Seedance 2.0（已测通）`
- 视频分辨率：`720p`

点击 `一键跑当前模式` 即可按当前批量模式执行：

- `只整理/导出提示词`：不调用 API，只导出提示词包。
- `生成环境+人物+故事板图`：调用生图 API。
- `已有图后提交视频`：提交 18 个视频任务。
- `生成图后提交视频`：先批量生图，再批量提交视频。

## 3. openai-next Seedance 2.0 说明

本工作台内置的是你提供并已测通的 `prompt-style` 调用方式：

```json
{
  "model": "doubao-seedance-2-0-260128",
  "prompt": "...",
  "duration": 5,
  "resolution": "720p",
  "ratio": "16:9",
  "generate_audio": false,
  "watermark": false
}
```

创建任务：

```text
POST /v1/video/generations
```

查询任务：

```text
GET /v1/video/generations/{task_id}
```

备用查询：

```text
GET /v1/tasks/{task_id}
```

如果任务完成，工作台会从返回 JSON 中自动查找 `metadata.url` 或其他 mp4 URL，并下载到当前项目的 `video/` 目录。

注意：你上传的测试记录里提到，聚合平台最终输出规格可能被上游修正；现在请求侧已改成 720p，但最终文件仍以上游返回为准。

## 4. 生图 API 说明

当前生图配置读取 `config.json` 的 `image_api`：

```json
"image_api": {
  "url": "https://api.bltcy.ai/v1/images/generations",
  "model": "gpt-4o-image",
  "size": "1024x576",
  "payload": {
    "model": "{model}",
    "prompt": "{prompt}",
    "size": "{size}"
  },
  "image_url_path": "data.0.url",
  "image_base64_path": "data.0.b64_json"
}
```

如果你后面想换模型，例如 `nano-banana-pro`、`seedream` 或其他模型，只改 `model` 和必要的 `payload` 即可。

## 5. 无 BGM / 无音频

工作台提交视频前会再次清洗并加上无声规则：

```text
只生成无声视频画面。不要生成 BGM、背景音乐、配乐、音效、旁白或任何音频。
```

同时请求体里固定：

```json
"generate_audio": false
```

## 6. 启动方式

macOS：双击：

```text
Start 商品广告工作台.command
```

通用方式：

```bash
cd mv-workbench-athena-ad
python3 -m pip install -r requirements.txt
python3 server.py
```

然后打开：

```text
http://127.0.0.1:8642/ad-workbench.html
```
