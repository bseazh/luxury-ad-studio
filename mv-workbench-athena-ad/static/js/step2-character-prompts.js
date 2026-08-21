// ── Step 2: character prompt builders ─────────────────────────────────────

async function analyzeRefImage(imageDataUrl) {
  const prompt = await loadPromptTemplate('ref-image-analysis');
  return await callGemini(prompt, '', imageDataUrl);
}

async function buildCharPrompt(char, visionDesc) {
  const charDesc = char.desc || '';
  const sceneContext = buildCharacterSceneContext();
  const styleMap = {
    A: '角色板类型：电影感艺术身份板。强化电影感、大片留白、高端艺术书排版、优雅的不对称构图和大型英雄全身视角。整体更像动画电影角色艺术书页面。',
    B: '角色板类型：制作向角色设定板。强化角色可识别性、清晰轮廓、面部结构、发型结构、服装结构、身体比例、手部可读性。整体保持艺术性，偏制作参考。',
    C: '角色板类型：表情与姿态研究板。强化表情变化、姿态语言、坐姿、倾斜姿势、蹲姿、俯视角度、仰视角度和角色情绪范围。整体更有角色个性与表演感。'
  };

  let subjectBlock;
  if (visionDesc) {
    subjectBlock = `[身份锁定参考]：
输入参考图中的真实人物只用于提供“身份锚点”，不是服装、发型、拍摄风格或情绪参考。

[Vision 身份锚点——来自真实人物照片的可保留特征]：
${visionDesc}

剧情角色设定（最高优先级，用于决定发型、服装、材质、色调、气质、情绪和姿态）：
${charDesc}

故事与场景参考（用于决定服装材质、色彩、道具和整体气质）：
${sceneContext || '（无额外场景包）'}

重要优先级：
1. 参考图只保留脸型轮廓、五官比例、眼型眼距、鼻型、嘴型、肤色年龄感、身材比例和可识别的体态特征。
2. 不要复制参考图里的服装、发型、妆容、拍摄姿势、背景、光线、照片风格或当下表情。
3. 发型、服装、材质、色调、气质神态、眼神情绪和整体角色设计必须服从“剧情角色设定”。
4. 最终角色应像参考图中的同一个人进入了剧情设定，而不是复刻参考照片。`;
  } else if (char.imageData) {
    subjectBlock = `[身份锁定参考]：参考图中的真实人物只提供脸型、五官、肤色年龄感、身材比例和体态特征。
不要复制参考图里的服装、发型、妆容、姿势、背景、光线、照片风格或当下表情。

剧情角色设定（最高优先级，用于决定发型、服装、材质、色调、气质、情绪和姿态）：
${charDesc}

故事与场景参考（用于决定服装材质、色彩、道具和整体气质）：
${sceneContext || '（无额外场景包）'}

重要：最终角色应保留参考人物的核心面部识别度和身材比例，但服装与情绪必须来自剧情角色设定。`;
  } else {
    subjectBlock = `[主体]：${charDesc}

故事与场景参考：
${sceneContext || '（无额外场景包）'}`;
  }

  return fillPromptTemplate(await loadPromptTemplate('character-image'), {
    subjectBlock,
    artStyleDesc: getGlobalArtStyleDesc(),
    styleDesc: styleMap[char.style || 'A']
  });
}

function buildCharacterSceneContext() {
  const parts = [];
  if (state.mvOverview?.logline) parts.push(`故事主线：${state.mvOverview.logline}`);
  if (state.visualWorld) parts.push(`场景世界观：${state.visualWorld}`);
  if (state.scenePack?.length) {
    parts.push('核心场景：\n' + state.scenePack.map(s => {
      const envNote = s.envImage ? '已有环境参考图，服装材质和色彩应贴合该场景世界观' : '';
      return `- ${s.name || s.id}: ${[s.emotion, s.visual, envNote].filter(Boolean).join('；')}`;
    }).join('\n'));
  }
  return parts.join('\n');
}

async function buildConservativeCharPrompt(char, visionDesc) {
  const charDesc = char.desc || '';
  const artStyleDesc = getGlobalArtStyleDesc();
  const sceneContext = buildCharacterSceneContext();
  const identityBlock = visionDesc
    ? `参考图身份锚点：
${visionDesc}`
    : '参考图提供人物的脸型、五官比例、肤色年龄感、身材比例和体态。';

  return `创建一张干净、保守、适合后续视频生成的 16:9 角色多视图设定板。

${artStyleDesc}

输入参考图只用于保持人物身份锚点，不是服装、发型、妆容、表情、姿势、背景、光线或照片风格参考。

${identityBlock}

剧情角色设定（最高优先级，用于决定发型、服装、材质、色调、气质、情绪和姿态）：
${charDesc}

故事与场景参考（用于决定服装材质、色彩、道具和整体气质）：
${sceneContext || '（无额外场景包）'}

画面结构：
- 白色或浅灰干净背景。
- 只放同一个角色的 5 个清晰视图：正面全身、侧面全身、背面全身、半身肖像、一个自然姿态。
- 每个视图独立站立，间距清楚，不重叠，不拼贴参考照片。
- 不要做艺术书排版，不要加入英文 ID、标题字、标签、箭头、注释、Logo、水印、细节小图或表格。
- 不要出现多个不同角色，不要生成照片墙，不要生成漫画分镜。

身份与剧情约束：
- 脸型、五官比例、眼距、鼻型、嘴型、肤色年龄感、身材比例和体态要尽量接近参考图。
- 发型、服装、材质、色调、眼神情绪和整体气质必须来自剧情角色设定。
- 不要复刻参考图原本的衣服、发型、妆容、表情、姿势或拍摄风格。
- 角色应像参考图中的同一个人进入了剧情设定，而不是参考照片的翻画。

输出一张没有文字的角色多视图设定板。`;
}
