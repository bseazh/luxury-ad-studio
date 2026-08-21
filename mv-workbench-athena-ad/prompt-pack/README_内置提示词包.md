# 内置提示词包说明

这个目录把独立提示词包内置进商品广告工作台，便于在 `ad-workbench.html` 里直接查看、复制、下载。

## 文件结构

- `Athena_90s_prompt_pack.zip`：完整独立提示词包，包含项目 JSON、总提示词 Markdown、环境/人物/故事板 JSON、分镜 CSV、参考商品图。
- `builtin/00_project.json`：工作台可读取的完整项目数据。
- `builtin/01_all_prompts.md`：四类提示词全集，包含环境生图、人物生图、故事板、视频提示词。
- `builtin/02_environment_prompts.json`：环境生图提示词。
- `builtin/03_character_prompts.json`：人物生图提示词。
- `builtin/04_storyboard_shots.json`：18 镜故事板与视频提示词。
- `builtin/05_storyboard_table.csv`：90 秒分镜表。
- `builtin/99_reference_assets/`：参考商品图。

视频提示词已统一写入 Silent video only / no BGM / no audio 规则。
