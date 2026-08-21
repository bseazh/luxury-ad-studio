# 从原 MV Workbench 改造到 Athena90 广告工作台的说明

原工作台偏 MV 流程：音乐/歌词 → 故事 → 角色 → 故事板 → 视频。

这次广告片不需要 BGM，因此新工作台改成：

```text
商品/方案 JSON
  → 环境生图 prompts
  → 人物/商品参考 prompts
  → 每镜故事板 prompts
  → 每镜视频 prompts（无BGM）
  → API request payload
  → 视频任务结果
```

保留了原工作台的几个思想：

- 本地 Flask 服务 + 浏览器 UI
- `config.json/api_config.json` 统一管理 API 适配
- 项目数据 JSON 化，方便后续继续迭代
- 默认 dry-run，先看请求 payload 再真实提交

没有直接复用原包里的密钥和音乐模块，避免误调用、误扣费和泄露 key。
