# luxury-ad-studio

AI-powered luxury ad production workbench with reference-image planning, DeepSeek script planning, storyboard/keyframe generation, and Seedance video workflow.

## What it does

- Upload and manage product, wearing, material, character, and scene reference images.
- Generate advertising script options and chapter plans with DeepSeek.
- Build storyboard, refined keyframe, clean chapter keyframe, and video prompts.
- Submit silent 16:9 chapter videos through Seedance-compatible providers.
- Preview generated images and videos in a browser workbench.

## Local start

```bash
cd mv-workbench-athena-ad
cp config.example.json config.json
python3 -m pip install -r requirements.txt
MV_WORKBENCH_PORT=8765 python3 server.py
```

Open:

```text
http://127.0.0.1:8765/ad-workbench.html
```

## Configuration

Real API keys are intentionally not committed. Copy `mv-workbench-athena-ad/config.example.json` to `mv-workbench-athena-ad/config.json` and fill in the providers you need.

Common providers used by this workbench:

- DeepSeek for script, chapter, and prompt planning.
- Gemini / Nano Banana or custom image APIs for reference-image generation.
- openai-next Seedance / Ark-compatible video APIs for chapter video generation.
- Optional public object storage for reference image URLs.

## Deployment note

For a server deployment, keep `config.json`, generated projects, uploaded references, images, and videos on the server only. Do not commit them to Git.
