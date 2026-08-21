你是MV总导演。根据以下歌曲方案，做"歌生文"分析，输出MV制作约束包。

歌名：{{title}}
风格：{{style}}
感觉：{{vibe}}
歌词：
{{lyrics}}

请返回JSON（不要包含markdown代码块）：
{
  "characterCount": 1,
  "characters": [
    { "name": "主角", "identity": "角色身份一句话", "coreEmotion": "核心情绪", "visualSignature": "视觉标志（发型/服装/气质）" }
  ],
  "emotionArc": ["开场情绪", "中段转折", "高潮情绪"],
  "lyricsConstraints": "必须保留的歌词意象，不能偏离的内容",
  "editStyle": "剪辑节奏描述（慢推/卡点/硬切/漂浮/爆裂）",
  "colorPalette": "色彩材质描述",
  "forbidden": "和歌词气质冲突、不应该加入的内容"
}

角色数量判断规则：
- 独白型歌词（我/我的）：1个主角
- "我和你"关系型：2个核心角色
- 群体/派对/抗争型：1-2个核心角色
- 默认最多2个，除非歌词明确需要群像
