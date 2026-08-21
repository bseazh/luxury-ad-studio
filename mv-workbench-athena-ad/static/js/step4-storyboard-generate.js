// ── Step 4: storyboard generation and downloads ─────────────────────────

async function generateSegmentStoryboard(segId, options = {}) {
  const { rethrow = false } = options;
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return;

  // Use all characters defined in the project — seg.charIds controls who's "active"
  // but we always pass all character reference images so NanaBanana can render them
  const segCharIds = seg.charIds?.length ? seg.charIds : [seg.charId];
  const activeChars = segCharIds.map(id => state.characters.find(c => c.id === id)).filter(Boolean);
  if (!activeChars.length) activeChars.push(state.characters[0]);

  const primaryChar = activeChars[0];
  const charBlock = activeChars.map((c, i) => {
    const role = c.roleType || (i === 0 ? '主角' : '配角');
    return `${role}【${c.name || '角色' + (i + 1)}】：${c.desc || c.name || '（待推导）'}`;
  }).join('\n');
  const charNamesStr = activeChars.map(c => c.name || '角色').join('、');
  const multiCharNote = activeChars.length > 1
    ? `本段有 ${activeChars.length} 个角色同时出场，每个面板都要明确各角色的位置和互动关系。`
    : '';

  seg.sbStatus = 'running';
  seg.sbStartedAt = Date.now();
  seg.sbError = null;
  renderStoryboardSegments();
  const refreshedBtnEl = document.getElementById('sbGenBtn-' + segId);
  const loadEl = document.getElementById('sbLoading-' + segId);
  if (refreshedBtnEl) refreshedBtnEl.disabled = true;
  if (loadEl) loadEl.style.display = 'block';
  const stopSbProgress = startGenProgress(
    null,
    document.getElementById('sbProgressBar-' + segId),
    document.getElementById('sbProgressPct-' + segId),
    document.getElementById('sbProgressLabel-' + segId),
    55000
  );

  const startStr = formatTime(seg.startTime ?? 0);
  const endStr = formatTime(seg.endTime ?? 15);
  const beatsText = seg.beats.map((b, i) => `${i+1}. ${b}`).join('\n');
  const pack = state.directorPack;
  const lyricsConstraints = pack?.lyricsConstraints ? `歌词约束：${pack.lyricsConstraints}` : '';
  const forbidden = pack?.forbidden ? `禁止偏离：${pack.forbidden}` : '';
  const colorPalette = pack?.colorPalette ? `色彩材质：${pack.colorPalette}` : '';
  const emotionNote = seg.emotionLevel === 'high' ? '本段为情绪高潮（弧线顶点），动作和镜头张力要最强' :
                      seg.emotionLevel === 'low'  ? '本段为情绪低谷（弧线起点/收束），节奏缓慢，镜头更内敛' :
                                                    '本段为情绪中段，稳步推进';

  const segIdx = Math.floor((seg.startTime ?? 0) / getSegmentSeconds());
  const prevSeg = segIdx > 0 ? state.segments[segIdx - 1] : null;
  const nextSeg = segIdx < state.segments.length - 1 ? state.segments[segIdx + 1] : null;
  let narrativeContext = '';
  if (prevSeg) {
    const prevEnding = prevSeg.storyboardBrief?.actionFlow?.split(/[。！？]/).filter(Boolean).pop() || prevSeg.storyBeat || '';
    narrativeContext += `上段结尾画面：${prevEnding.trim()}\n`;
  }
  if (nextSeg?.storyBeat) {
    narrativeContext += `下段剧情预告：${nextSeg.storyBeat}`;
  }
  if ((state.mvOverview || state.storyData?.mvOverview)?.logline) {
    const ov = state.mvOverview || state.storyData.mvOverview;
    narrativeContext = `全片主线：${ov.logline}\n${narrativeContext}`;
  }
  if ((state.mvOverview || state.storyData?.mvOverview)?.emotionJourney) {
    const ov = state.mvOverview || state.storyData.mvOverview;
    narrativeContext = `情感弧线：${ov.emotionJourney}\n${narrativeContext}`;
  }
  const continuityContext = [
    prevSeg ? `上一段出场钩子：${prevSeg.continuityOut || prevSeg.storyboardBrief?.actionFlow || prevSeg.storyBeat || '（无）'}` : '本段是第一段：第1格负责建立空间、人物状态和视觉钩子',
    seg.transitionFromPrev ? `上一段到本段转场：${seg.transitionFromPrev}` : '',
    seg.continuityIn ? `本段入场画面：${seg.continuityIn}` : '',
    seg.continuityOut ? `本段出场画面：${seg.continuityOut}` : '',
    seg.transitionToNext ? `本段留给下一段的钩子：${seg.transitionToNext}` : '',
    nextSeg ? `下一段入场预告：${nextSeg.continuityIn || nextSeg.storyBeat || '（无）'}` : '本段是最后一段：最后一格需要形成情绪收束或最终定格'
  ].filter(Boolean).join('\n');
  const storyDetailBlock = typeof buildSegmentStoryDetailBlock === 'function'
    ? buildSegmentStoryDetailBlock(seg)
    : [
      seg.lyricHook ? `歌词钩子：${seg.lyricHook}` : '',
      seg.visualTranslation ? `视觉转译：${seg.visualTranslation}` : '',
      seg.sceneActionType ? `动作/事件类型：${seg.sceneActionType}` : '',
      seg.newInformation ? `新增信息：${seg.newInformation}` : '',
      seg.propOrEnvironmentUse ? `道具/环境：${seg.propOrEnvironmentUse}` : '',
      seg.avoidRepeating ? `避免重复：${seg.avoidRepeating}` : ''
    ].filter(Boolean).join('\n');

  const mvType = getGlobalMvType();
  const mvConcept = getMvConcept();
  const artStyleDesc = getGlobalArtStyleDesc();
  const panelCount = getStoryboardPanelCount();
  const sceneContext = buildSegmentSceneContext(seg);
  const environmentRef = typeof getSegmentEnvironmentRef === 'function' ? getSegmentEnvironmentRef(seg) : null;
  const environmentAnchor = typeof buildSegmentEnvironmentAnchor === 'function'
    ? buildSegmentEnvironmentAnchor(seg, environmentRef)
    : null;
  const environmentFocus = environmentAnchor?.localArea || '';
  const referenceItems = [];
  if (primaryChar?.generatedImage) {
    referenceItems.push({ type: 'character', char: primaryChar, data: `data:image/jpeg;base64,${primaryChar.generatedImage}` });
  }
  state.characters
    .filter(c => c.generatedImage && c.id !== primaryChar?.id)
    .forEach(c => referenceItems.push({ type: 'character', char: c, data: `data:image/jpeg;base64,${c.generatedImage}` }));
  if (environmentRef?.image) {
    referenceItems.push({ type: 'environment', scene: environmentRef.scene, data: `data:image/jpeg;base64,${environmentRef.image}` });
  }
  const identityLockBlock = referenceItems
    .map((item, i) => {
      if (item.type !== 'character') return '';
      const c = item.char;
      const role = c.roleType || (i === 0 ? '主角' : '配角');
      return `[Image ${i + 1}] = ${role}【${c.name || '角色' + (i + 1)}】的外貌参考。请尽量参考该图中的性别、年龄感、脸型、发型、服装轮廓和整体气质。角色描述：${c.desc || '（无补充描述）'}`;
    })
    .filter(Boolean)
    .join('\n') || '（尚未提供角色参考图，请按角色文字设定绘制）';
  const environmentItemIndex = referenceItems.findIndex(item => item.type === 'environment');
  const environmentRefBlock = environmentItemIndex >= 0
    ? `[Image ${environmentItemIndex + 1}] = 场景【${environmentRef.scene?.name || environmentRef.scene?.id || seg.sceneName || '环境参考'}】的环境参考图。\n环境精准引用：\n${environmentAnchor?.promptBlock || environmentFocus}\n请锁定该局部的空间结构、前中后景、入口/出口、光线方向、材质和关键道具；故事板每个面板都要说明角色相对这个局部区域的位置变化，不能只把环境图当作泛背景。`
    : '（尚未生成环境参考图，请严格按下方场景文字描述建立环境。）';

  const geminiPrompt = fillPromptTemplate(await loadPromptTemplate('storyboard-brief'), {
    artStyleDesc,
    mvTypeLabel: mvType.label,
    mvTypeDesc: mvType.desc,
    mvTypeCamera: mvType.camera,
    mvConceptLabel: mvConcept.label,
    mvConceptDesc: mvConcept.desc,
    mvConceptRules: mvConcept.storyboardRules,
    charBlock,
    startStr,
    endStr,
    segmentIndex: segIdx + 1,
    totalSegments: state.segments.length,
    segmentSeconds: getSegmentSeconds(),
    lyrics: seg.lyrics || '（无歌词，纯音乐段落）',
    storyBeat: seg.storyBeat || '（无剧情描述）',
    storyDetailBlock: storyDetailBlock || '（无补充剧情转译字段）',
    coreConflict: seg.coreConflict || seg.emotionLevel || '',
    emotionNote,
    narrativeContext: narrativeContext.trim() || '（首段，无前文）',
    continuityContext,
    sceneContext,
    environmentAnchorBlock: environmentAnchor?.promptBlock || '（无环境参考图锚点）',
    lyricsConstraints,
    forbidden,
    colorPalette,
    beatsText,
    multiCharNote,
    charNamesStr,
    panelCount
  });

  let sceneBlock, actionBlock, envBlock;
  try {
    const geminiResult = await callGemini(geminiPrompt);
    const parts = geminiResult.split(/\n?---\n?/);
    sceneBlock = (parts[0] || '').trim();
    actionBlock = (parts[1] || '').trim();
    envBlock = (parts[2] || '').trim();
  } catch(e) {
    sceneBlock = `为故事板创建一个充满情感张力的MV场景，专注于角色的内心世界与肢体表达。使用参考图像（${charNamesStr}）作为核心角色。`;
    actionBlock = beatsText;
    envBlock = `保持环境最小化：简洁的背景、戏剧性的光线，仅此而已。`;
  }
  seg.storyboardBrief = {
    scene: sceneBlock,
    actionFlow: actionBlock,
    environment: envBlock,
    mvType: mvType.label,
    mvConcept: mvConcept.label,
    updatedAt: new Date().toISOString()
  };

  // Step 2: Assemble the full image prompt from an external template.
  const storyboardTemplate = await loadPromptTemplate('storyboard-image');
  const nanaBananaPrompt = fillPromptTemplate(storyboardTemplate, {
    artStyleDesc,
    identityLockBlock,
    environmentRefBlock,
    sceneBlock,
    panelCount,
    actionBlock,
    camera: mvType.camera,
    envBlock
  });

  try {
    const finalStoryboardPrompt = (seg.sbPromptEdited && seg.sbPrompt) ? seg.sbPrompt : nanaBananaPrompt;
    seg.sbPrompt = finalStoryboardPrompt;
    seg.sbPromptEdited = false;
    MVStudio.promptVault?.render();
    // Pass character references first, then the matching scene environment reference.
    const primaryRef = referenceItems[0]?.data || null;
    const extraRefs = referenceItems.slice(1).map(item => item.data);
    const imgData = await callNanoBanana(finalStoryboardPrompt, primaryRef, extraRefs);
    seg.sbImage = imgData;
    ensureImageRevision(seg, 'storyboard', imgData, '初始生成', finalStoryboardPrompt);
    seg.sbStale = false;
    seg.sbStatus = 'done';
    seg.sbStartedAt = null;
    seg.sbError = null;
    stopSbProgress(true);
    saveImageToServer(imgData, `storyboard_${seg.label}`, 'jpg', 'storyboard');
    renderStoryboardSegments();
    MVStudio.promptVault?.render();
    showNotif(`${seg.label} 故事板生成完成`, 'success');
    await persistProjectNow(`${seg.label} 故事板已生成`);
  } catch(e) {
    seg.sbStatus = 'error';
    seg.sbStartedAt = null;
    seg.sbError = e.message;
    stopSbProgress(false);
    showNotif(`${seg.label} 故事板生成失败：` + e.message, 'error');
    renderStoryboardSegments();
    if (refreshedBtnEl) refreshedBtnEl.disabled = false;
    setTimeout(() => { if (loadEl) loadEl.style.display = 'none'; }, 600);
    if (rethrow) throw e;
  }
}

function buildSegmentSceneContext(seg) {
  const scene = (state.scenePack || []).find(s => s.id && s.id === seg.sceneId)
    || (state.scenePack || []).find(s => s.name && s.name === seg.sceneName);
  const parts = [];
  if (state.visualWorld) parts.push(`全片场景世界观：${state.visualWorld}`);
  if (scene) {
    parts.push(`本段核心场景：${scene.name || scene.id}`);
    if (scene.emotion) parts.push(`场景情绪用途：${scene.emotion}`);
    if (scene.visual) parts.push(`场景视觉元素：${scene.visual}`);
    if (scene.environmentPromptSeed) parts.push(`环境参考图提示种子：${scene.environmentPromptSeed}`);
    if (scene.envImage) parts.push('本段有对应环境参考图，故事板必须参考该图的空间、光线、材质和关键道具。');
  } else if (seg.sceneName || seg.scenePurpose) {
    parts.push(`本段场景：${seg.sceneName || '未命名场景'}`);
  }
  if (seg.scenePurpose) parts.push(`本段场景功能：${seg.scenePurpose}`);
  if (seg.environmentChange) parts.push(`本段环境变化：${seg.environmentChange}`);
  return parts.join('\n') || '（无专门场景包，按剧情和歌词建立环境）';
}


async function generateAllStoryboards(options = {}) {
  if (!state.segments.length) { showNotif('请先在第2步生成故事与场景方案', 'error'); return; }
  const mode = options.mode || 'sequential';
  const concurrency = mode === 'parallel' ? 8 : 1;
  const btn = document.getElementById('sbGenAllBtn');
  const loading = document.getElementById('sbGenAllLoading');

  // Only generate segments that have NOT been generated yet — segments that
  // already have an image are skipped so a misclick can't wipe finished work.
  const pending = state.segments.filter(seg => !seg.sbImage);
  if (!pending.length) {
    showNotif('所有段落都已生成故事板（已有图的段落会自动跳过，不会重复生成）', 'success');
    return;
  }

  if (btn) btn.disabled = true;
  if (loading) {
    loading.style.display = 'block';
  }

  let done = 0, failed = 0;
  const queue = [...pending];
  pending.forEach(seg => {
    seg.sbStatus = 'queued';
    seg.sbError = null;
  });
  renderStoryboardSegments();

  async function worker() {
    while (queue.length) {
      const seg = queue.shift();
      try {
        await generateSegmentStoryboard(seg.id, { rethrow: true });
        done++;
      } catch(e) {
        failed++;
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
    showNotif(`生成完成：${done} 段已补齐${failed ? '，' + failed + ' 段失败' : ''}`, failed ? 'error' : 'success');
  } finally {
    if (btn) btn.disabled = false;
    if (loading) loading.style.display = 'none';
  }
}

async function generateAllStoryboardsParallel() {
  return generateAllStoryboards({ mode: 'parallel' });
}

function downloadSegSbImage(segId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg || !seg.sbImage) return;
  const a = document.createElement('a');
  a.href = 'data:image/jpeg;base64,' + seg.sbImage;
  a.download = `storyboard_${seg.label}_${state.songTitle || 'mv'}.jpg`;
  a.click();
}

function onEnterStep4() {
  renderStoryboardSegments();
}

function getIncompleteStoryboardSegments() {
  return (state.segments || []).filter(seg => !seg.sbImage);
}

// Block entry to Step 5 (video) until every segment has a storyboard image.
function requireStoryboardsCompleteForNext(targetStep) {
  if (targetStep < 5) return true;
  if (!state.segments || !state.segments.length) {
    showNotif('请先生成故事板，再进入视频生成', 'error');
    goToStep(4);
    return false;
  }
  const missing = getIncompleteStoryboardSegments();
  if (!missing.length) return true;
  const names = missing.slice(0, 3).map(s => s.label).join('、');
  showNotif(`还有 ${missing.length} 个段落未生成故事板（${names}${missing.length > 3 ? ' 等' : ''}），请先全部生成完再进入视频生成`, 'error');
  goToStep(4);
  return false;
}
