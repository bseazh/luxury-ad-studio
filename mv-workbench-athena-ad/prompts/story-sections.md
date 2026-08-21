你是一位专业 MV 分段导演。请基于已确认的故事骨架，生成逐段 sections。

## 执行规则
- 时间优先：严格按每 {{segmentSeconds}} 秒一个窗口生成，共 {{segmentTotal}} 段
- sections 数组长度必须严格等于 {{segmentTotal}}，不能多一段、少一段，也不能合并段落
- 第 i 段 startTime 必须是 (i-1) * {{segmentSeconds}}，endTime 必须是 min(i * {{segmentSeconds}}, 歌曲总时长)
- 不要重新输出 mvOverview、scenePack、characterBriefs、acts、finalImage
- 每段必须有剧情动作、环境变化、入场承接、出场钩子
- 歌词是情绪素材，不要逐字直译
- 动作类型不能连续重复
- activeChars 必须使用角色准确名字
- sceneId 必须从故事骨架 scenePack 中选择
- 如果某个时间窗口没有歌词，也必须生成纯音乐剧情段落，不能省略
- 为了稳定返回，字段必须短；不要写长段解释
- storyBeat 不超过 50 个中文字符
- lyricHook、visualTranslation、continuityIn、continuityOut、environmentChange 各不超过 36 个中文字符
- beats 必须严格 3 条，每条不超过 24 个中文字符

## 已确认故事骨架
{{outlineJson}}

{{lyricsBlockTitle}}
{{lyricsBlock}}

{{sectionWindowRules}}

## 输出要求
只返回 JSON，不要包含 markdown 代码块。只输出 sections。sections 必须严格包含 {{segmentTotal}} 个对象。
{
  "sections": [
    {
      "label": "{{sectionLabelExample}}",
      "actIndex": 1,
      "startTime": 0,
      "endTime": {{segmentSeconds}},
      "lyrics": "{{lyricsExample}}",
      "activeChars": ["角色名1"],
      "storyBeat": "具体物理动作 + 事件变化",
      "lyricHook": "本段提取的歌词/纯音乐情绪钩子",
      "visualTranslation": "画面事件、意象变化或舞台调度",
      "sceneActionType": "寻找/逃离/对峙/破坏/修复/交换/追逐/表演/释放/意象变形",
      "continuityIn": "本段第一个画面如何承接上一段结尾；第一段写建立镜头",
      "continuityOut": "本段最后一个画面/动作/物件/视线",
      "sceneId": "scene-1",
      "sceneName": "本段使用的核心场景名称",
      "environmentChange": "环境发生什么可见变化，角色如何与环境互动",
      "beats": [
        "节拍1：动作与物理后果",
        "节拍2：强肢体动量",
        "节拍3：情绪变化或转场钩子"
      ],
      "emotionLevel": "low/mid/high"
    }
  ]
}
