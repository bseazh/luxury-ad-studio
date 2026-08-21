// ── Step 5: video prompt builder ──────────────────────────────────────────

function sanitizeVideoPromptForSilentVideo(prompt, duration = null) {
  let text = String(prompt || '').trim();
  text = text
    .replace(/^[^\n。；;]*(?:BGM|背景音乐|配乐|soundtrack|background music)[^\n。；;]*(?:[\n。；;]|$)/gim, '')
    .replace(/(?:，|,|。|；|;)?[^。；;\n]*(?:不要生成|无需|不需要|无)(?:任何)?(?:BGM|背景音乐|配乐|音频|声音|soundtrack|background music)[^。；;\n]*(?:。|；|;)?/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (duration) {
    text = text.replace(/\d+\s*(?:秒|s)\s*视频/g, `${duration} 秒视频`);
    text = text.replace(/压缩到\s*\d+\s*(?:秒|s)/g, `压缩到 ${duration} 秒`);
  }
  return text;
}

async function buildSegmentVideoPrompt(seg, chars) {
  const mvType = getGlobalMvType();
  const mvConcept = getMvConcept();
  const artStyleDesc = getGlobalArtStyleDesc();
  const charNamesStr = chars.map(c => c.name || '角色').join('、');
  const characterRefLabel = chars.length > 1
    ? `角色参考图 [Image 2-${chars.length + 1}]`
    : '角色参考图 [Image 2]';

  const charDescBlock = chars.map((c, i) => {
    const role = c.roleType || (i === 0 ? '主角' : '配角');
    return `${role}【${c.name || '角色'}】：${c.desc || '（无描述）'}`;
  }).join('\n');

  const emotionNote = seg.emotionLevel === 'high' ? '情绪高潮，动作爆发力最强'
    : seg.emotionLevel === 'low' ? '情绪低谷，节奏内敛沉静' : '情绪中段，稳步推进';

  const actionFlow = seg.storyboardBrief?.actionFlow || (seg.beats || []).join('；') || '（无动作流描述）';
  const environment = seg.storyboardBrief?.environment || '（无环境描述）';
  const sceneContext = typeof buildSegmentSceneContext === 'function' ? buildSegmentSceneContext(seg) : '';
  const environmentAnchor = typeof buildSegmentEnvironmentAnchor === 'function'
    ? buildSegmentEnvironmentAnchor(seg)
    : null;
  const environmentAnchorBlock = environmentAnchor?.promptBlock || sceneContext || '（无环境锚点）';
  const environmentRefLabel = environmentAnchor?.hasImage
    ? `环境参考图 [Image ${chars.length + 2}]`
    : '环境参考文字锚点';
  const beatsText = (seg.beats || []).map((b, i) => `${i + 1}. ${b}`).join('\n') || '（无节拍脚本）';
  const idx = state.segments.findIndex(s => s.id === seg.id);
  const prevSeg = idx > 0 ? state.segments[idx - 1] : null;
  const nextSeg = idx >= 0 && idx < state.segments.length - 1 ? state.segments[idx + 1] : null;
  const continuityContext = [
    prevSeg ? `上一段结尾：${prevSeg.continuityOut || prevSeg.storyboardBrief?.actionFlow || prevSeg.storyBeat || '（无）'}` : '本段是第一段',
    seg.continuityIn ? `本段入场：${seg.continuityIn}` : '',
    seg.continuityOut ? `本段出场：${seg.continuityOut}` : '',
    nextSeg ? `下一段开场：${nextSeg.continuityIn || nextSeg.storyBeat || '（无）'}` : '本段是最后一段'
  ].filter(Boolean).join('\n');

  const isKie = (state.videoProvider || '').startsWith('kie');
  const templateName = isKie ? 'video-prompt-brief-kie' : 'video-prompt-brief';

  try {
    const briefTemplate = await loadPromptTemplate(templateName);
    let geminiPrompt = fillPromptTemplate(briefTemplate, {
      artStyleDesc,
      mvTypeLabel: mvType.label,
      mvTypeDesc: mvType.desc,
      mvConceptLabel: mvConcept.label,
      mvConceptDesc: mvConcept.desc,
      mvConceptRules: mvConcept.videoRules,
      editStyle: mvType.edit || '硬切与动作匹配剪辑',
      duration: seg.vidDuration,
      charNamesStr,
      characterRefLabel,
      environmentRefLabel,
      charDescBlock,
      storyBeat: seg.storyBeat || '（无剧情描述）',
      emotionNote,
      actionFlow,
      environment,
      sceneContext,
      environmentAnchorBlock,
      continuityContext,
      beatsText
    });
    geminiPrompt += '\n\n额外限制：只生成画面提示词，不要写任何 BGM、背景音乐、配乐、音效、声音或 soundtrack/background music 相关内容。';

    const richPrompt = await callGemini(geminiPrompt);
    return sanitizeVideoPromptForSilentVideo(richPrompt, seg.vidDuration);
  } catch (e) {
    log('warn', 'VideoPrompt', 'Gemini 生成视频提示词失败，使用模板回退: ' + e.message);
    const fallback = isKie
      ? buildVideoPromptFallbackKie(seg, chars, artStyleDesc, charNamesStr)
      : buildVideoPromptFallback(seg, chars, mvType, mvConcept, artStyleDesc, charNamesStr);
    return sanitizeVideoPromptForSilentVideo(fallback, seg.vidDuration);
  }
}

function buildVideoPromptFallback(seg, chars, mvType, mvConcept, artStyleDesc, charNamesStr) {
  const actionHints = seg.storyboardBrief?.actionFlow
    ? seg.storyboardBrief.actionFlow.slice(0, 200)
    : (seg.beats || []).slice(0, 4).join('、') || '连贯的动作流';

  const envAndCamera = seg.storyboardBrief?.environment
    ? `环境：${seg.storyboardBrief.environment}。电影艺术风格镜头能量：${mvType.camera || '多样化的运镜与构图变化'}。`
    : `电影艺术风格镜头能量：${mvType.camera || '多样化的运镜与构图变化'}。`;

  const lastBeat = (seg.beats || []).slice(-1)[0] || '最终姿态定格';
  const finalBeatDesc = lastBeat.length > 60 ? lastBeat.slice(0, 60) : lastBeat;

  const emotionKeyword = seg.emotionLevel === 'high' ? '爆发力与情绪张力'
    : seg.emotionLevel === 'low' ? '内敛与沉静氛围' : '节奏感与叙事推进';
  const continuityText = [seg.continuityIn ? `开头承接：${seg.continuityIn}` : '', seg.continuityOut ? `结尾钩子：${seg.continuityOut}` : ''].filter(Boolean).join('；');

    const characterRefLabel = chars.length > 1 ? `角色参考图 [Image 2-${chars.length + 1}]` : '角色参考图 [Image 2]';
    const environmentAnchor = typeof buildSegmentEnvironmentAnchor === 'function' ? buildSegmentEnvironmentAnchor(seg) : null;
    const environmentAnchorText = environmentAnchor?.promptBlock || (typeof buildSegmentSceneContext === 'function' ? buildSegmentSceneContext(seg) : '按当前故事板环境保持一致。');
    const environmentRefLabel = environmentAnchor?.hasImage ? `环境参考图 [Image ${chars.length + 2}]` : '环境参考文字锚点';
    return `${artStyleDesc}

使用故事板参考 [Image 1] 作为 ${seg.vidDuration} 秒视频的完整视觉和情感叙事来源。从左到右、从上到下依次遵循所有节拍。本片概念方向是${mvConcept.label}：${mvConcept.videoRules}只读取故事板中的真实场景、角色动作、镜头顺序、构图意图和情绪递进；故事板上的箭头、颜色标记、手写注释、面板编号、标题文字、边框和制作说明都只是导演标注层，必须完全忽略，绝对不能出现在最终视频画面中。最终视频必须是干净的电影画面，不包含任何文字、字幕、标签、箭头、UI 或说明性符号。

将完整节拍序列压缩到 ${seg.vidDuration} 秒内。每个节拍必须清晰呈现为充满${emotionKeyword}的动作快照。${mvType.edit || ''}在最终节拍之前保持紧凑的情绪节奏。
${continuityText ? `连续性要求：${continuityText}。` : ''}

保持与${characterRefLabel}相同的绝对核心主体身份：${charNamesStr}。不要改变外貌、服装、轮廓。多角色段落必须保持每个角色的独立身份和相互位置。整个过程中持续展现极具观赏性的动作流：${actionHints}

${envAndCamera}

环境精准引用：${environmentRefLabel}
${environmentAnchorText}
场景连续性：${typeof buildSegmentSceneContext === 'function' ? buildSegmentSceneContext(seg) : '按当前故事板环境保持一致。'}

最终节拍（${finalBeatDesc}）在最具记忆点的机位和光线下完成最终姿态，画面静谧定格 1 秒，展现主题升华与最终气场。`;
}

function buildVideoPromptFallbackKie(seg, chars, artStyleDesc, charNamesStr) {
  const actionHints = seg.storyboardBrief?.actionFlow
    ? seg.storyboardBrief.actionFlow.slice(0, 250)
    : (seg.beats || []).slice(0, 4).join('、') || '连贯的动作流';

  const envDesc = seg.storyboardBrief?.environment || '';
  const environmentAnchor = typeof buildSegmentEnvironmentAnchor === 'function' ? buildSegmentEnvironmentAnchor(seg) : null;
  const environmentAnchorText = environmentAnchor?.promptBlock || envDesc;
  const environmentRefLabel = environmentAnchor?.hasImage ? `环境参考图` : '环境参考文字锚点';
  const lastBeat = (seg.beats || []).slice(-1)[0] || '最终姿态定格';
  const finalBeatDesc = lastBeat.length > 50 ? lastBeat.slice(0, 50) : lastBeat;

  const charDesc = chars[0]?.desc || charNamesStr;
  const charIdentity = charDesc.length > 120 ? charDesc.slice(0, 120) : charDesc;
  const characterRefLabel = chars.length > 1 ? `角色参考图` : '角色参考';

  const emotionKeyword = seg.emotionLevel === 'high' ? '爆发力与情绪张力'
    : seg.emotionLevel === 'low' ? '内敛与沉静氛围' : '节奏感与叙事推进';
  const continuityText = [seg.continuityIn ? `开头承接：${seg.continuityIn}` : '', seg.continuityOut ? `结尾钩子：${seg.continuityOut}` : ''].filter(Boolean).join('；');

  return `${artStyleDesc}

使用故事板参考作为 ${seg.vidDuration} 秒视频的视觉叙事来源。依次遵循所有节拍，保留镜头顺序与情绪递进。故事板中的红色箭头、蓝色箭头、颜色标记、手写注释、面板编号、标题文字、边框和制作说明都只是导演标注层，绝对不能出现在最终视频画面中。最终视频必须是干净的真实场景，不包含任何文字、字幕、标签、箭头、UI 或说明性符号。

将节拍序列压缩到 ${seg.vidDuration} 秒内。每个节拍清晰呈现为充满${emotionKeyword}的动作快照。
${continuityText ? `连续性要求：${continuityText}。` : ''}

保持与${characterRefLabel}相同的核心主体身份：${chars.length > 1 ? charNamesStr : charIdentity}。不要改变外貌特征。多角色段落必须保持每个角色的独立身份和相互位置。持续展现动作流：${actionHints}

${envDesc ? `环境：${envDesc}。` : ''}
环境精准引用：${environmentRefLabel}。${environmentAnchorText}

最终节拍（${finalBeatDesc}）画面静谧定格 1 秒，展现主题升华。`;
}
