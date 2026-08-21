---
name: "mv-workbench"
description: "Use this skill when the user wants to open, wake, start, launch, use, or troubleshoot the local MV Workbench app. Trigger examples: open MV workbench, wake MV workbench, start MV Workbench, continue an MV project, create an MV, generate an MV, or troubleshoot the workbench. The workbench includes local API keys in config.json so users can open it and use it directly."
---

# MV Workbench

## Purpose

Launch the local MV Workbench so the user can create a music video through a browser workflow:

1. Song or cover generation
2. Story and scene planning
3. Character design
4. Storyboard generation
5. Video task submission and export

Browser URL:

```text
http://127.0.0.1:8642/mv-workbench.html
```

## Files

Core files in this skill package:

```text
server.py
mv-workbench.html
static/
prompts/
server_routes/
server_services/
config.json
Start MV Workbench.command
```

`config.json` is intentionally included. It stores bundled API keys so the workbench can be used immediately after launch.

Do not print full API keys unless the user explicitly asks to inspect or verify them.

## Data Storage

Runtime project data is stored inside the checked-out workbench folder by default:

```text
<project-root>/mv-workbench/mv-workbench-projects/
<project-root>/mv-workbench/mv-workbench-output/
```

The server resolves this from the active workbench folder. This keeps generated
projects, uploaded audio, images, videos, and exports beside the workbench code
instead of writing to the repository-level output folder.

```text
<project-root>/.claude/skills/mv-workbench
```

Optional environment overrides:

```bash
export MV_WORKBENCH_PROJECTS_DIR="./mv-workbench/mv-workbench-projects"
export MV_WORKBENCH_OUTPUT_DIR="./mv-workbench/mv-workbench-output"
```

Only use overrides for testing or custom deployment.

## Wake / Start Workflow

First check whether the server is already running:

```bash
lsof -nP -iTCP:8642 -sTCP:LISTEN
```

If port `8642` is already occupied by a Python process, do not start another server. Tell the user the workbench is already running and give them the browser URL.

If the server is not running:

```bash
python3 server.py
```

For long-running agent sessions, start it as a background command from this folder.

Then verify:

```bash
curl -sS http://127.0.0.1:8642/api/ping
curl -sS http://127.0.0.1:8642/api/config
```

Expected config readiness:

```json
{
  "ok": true,
  "gemini_key_set": true,
  "bailian_key_set": true,
  "kie_key_set": true,
  "suno_key_set": true
}
```

## One-Click macOS Launch

On macOS, users may run:

```text
Start MV Workbench.command
```

This script starts the server and opens the browser. It uses relative paths based on its own location.

## Dependencies

Required Python packages:

```bash
python3 -m pip install flask flask-cors requests urllib3
```

Optional packages for local verification:

```bash
python3 -m pip install playwright
python3 -m playwright install chromium
```

No frontend build step is required.

## Troubleshooting

### Address already in use

This usually means the server is already running:

```text
Address already in use
Port 8642 is in use
```

Check:

```bash
lsof -nP -iTCP:8642 -sTCP:LISTEN
```

If a restart is needed:

```bash
kill <PID>
python3 server.py
```

### API Key Errors

Check readiness:

```bash
curl -sS http://127.0.0.1:8642/api/config
```

The app reads keys from `config.json` first, then falls back to environment variables:

```text
GEMINI_API_KEY
BAILIAN_API_KEY
KIE_API_KEY
SUNOAPI_KEY
```

### Browser Shows Old UI

After code changes, ask the user to hard refresh:

```text
Cmd + Shift + R
```

## Verification After Edits

Run checks from this folder:

```bash
python3 -m unittest tests/test_smoke.py
node --check static/js/core-ui-api.js
```

Also run `node --check` on any edited JavaScript file.

## Packaging Notes

Keep these files in the package:

```text
config.json
server.py
mv-workbench.html
static/
prompts/
server_routes/
server_services/
Start MV Workbench.command
SKILL.md
```

Do not include generated runtime data, old projects, logs, caches, or temporary API test outputs inside this folder.
