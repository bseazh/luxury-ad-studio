你是一位专业 MV 导演兼编剧。请先为歌曲生成轻量级 MV 故事骨架，不要生成逐段 sections。

## 歌曲信息
歌曲：{{songTitle}} | 风格：{{songStyle}}
MV方向：{{mvStyleName}} — {{mvStyleDesc}}
方向执行规则：{{mvStyleRules}}
全局画风：{{artStyleDesc}}
总时长：{{totalDuration}} 秒 | 后续会拆成 {{segmentTotal}} 个 {{segmentSeconds}} 秒段落
{{themeLine}}

## 角色阵容
{{charRoster}}
{{multiCharNote}}
{{emotionArcText}}
{{constraintsText}}
{{forbiddenText}}

## 歌词参考
{{lyricsBlock}}

## 输出要求
只返回 JSON，不要包含 markdown 代码块。不要输出 sections。
- characterBriefs 只输出剧情真正需要的人物，默认 1–3 位；不要为了热闹增加无用角色
- 如果是单人 MV，只输出 1 位主角
- 如果需要双人或多人关系，characterBriefs 必须明确每个人的 storyFunction，后续角色设定会按这个数量确认
- scenePack 默认 2–3 个核心场景，除非歌词明确需要更多；每个字段只写一句短句
- mvOverview 每个字段保持短句，避免长篇解释
{
  "mvOverview": {
    "logline": "一句话概括整首 MV 的故事",
    "emotionJourney": "情感弧线，如：孤独→挣扎→释放→升华",
    "visualStyle": "视觉风格主轴",
    "visualWorld": "全片场景世界观：核心空间、时代感、材质、光线和情绪基底",
    "songFingerprint": {
      "coreTheme": "这首歌真正讲的是什么",
      "relationshipType": "我与谁/什么的关系",
      "emotionalVerbs": ["等待", "逃离", "靠近", "放下"],
      "lyricMotifs": ["歌词意象"],
      "visualMotifs": ["可视化母题"],
      "forbiddenCliches": ["需要避免的俗套"]
    },
    "actCount": 3
  },
  "scenePack": [
    {
      "id": "scene-1",
      "name": "核心场景名称",
      "emotion": "这个场景承载的情绪用途",
      "visual": "环境元素、色彩、光线、材质、关键道具",
      "environmentPromptSeed": "用于生成环境参考图的视觉提示",
      "usedIn": ["段落1", "段落2"]
    }
  ],
  "characterBriefs": [
    {
      "name": "角色名",
      "role": "主角/配角",
      "storyFunction": "角色在故事中的作用",
      "visualDirection": "服装、发型、气质方向"
    }
  ],
  "acts": [
    {
      "actIndex": 1,
      "actTitle": "第一幕：迷失",
      "actTheme": "本幕核心剧情和情感基调",
      "activeChars": ["角色名"],
      "charDynamics": "角色关系/戏份说明",
      "segmentRange": "{{actRangeExample}}"
    }
  ],
  "finalImage": "整首 MV 最终定格画面"
}
