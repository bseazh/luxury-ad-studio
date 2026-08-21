// ── Step 3: segment beat regeneration ─────────────────────────────────
async function regenSegment(segId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return;
  const loadEl = document.getElementById('regenLoading-' + segId);
  if (loadEl) loadEl.style.display = 'block';

  const mvConcept = getMvConcept();
  const idx = state.segments.findIndex(s => s.id === segId);
  const prevSeg = idx > 0 ? state.segments[idx - 1] : null;
  const nextSeg = idx >= 0 && idx < state.segments.length - 1 ? state.segments[idx + 1] : null;
  const continuityContext = [
    prevSeg ? `上一段结尾：${prevSeg.continuityOut || prevSeg.storyBeat || '（无）'}` : '本段是第一段：需要建立空间、主角状态和视觉钩子',
    seg.transitionFromPrev ? `承接方式：${seg.transitionFromPrev}` : '',
    seg.continuityIn ? `本段入场：${seg.continuityIn}` : '',
    seg.continuityOut ? `本段出场：${seg.continuityOut}` : '',
    nextSeg ? `下一段开场/剧情：${nextSeg.continuityIn || nextSeg.storyBeat || '（无）'}` : '本段是最后一段：需要形成收束或最终钩子'
  ].filter(Boolean).join('\n');
  const storyDetailBlock = buildSegmentStoryDetailBlock(seg);
  const prompt = fillPromptTemplate(await loadPromptTemplate('segment-beats'), {
    mvStyle: `${mvConcept.label} — ${mvConcept.desc}`,
    mvStyleRules: mvConcept.storyRules,
    storyBeat: seg.storyBeat || '（无剧情描述，请根据MV方向和歌词钩子补足一个不重复的事件）',
    storyDetailBlock,
    continuityContext,
    lyrics: seg.lyrics || '（纯音乐段落）'
  });

  try {
    const result = await callGemini(prompt);
    const cleaned = result.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const json = JSON.parse(cleaned);
    seg.beats = json.beats || seg.beats;
    seg.coreConflict = json.coreConflict || seg.coreConflict;
    seg.continuityIn = json.continuityIn || seg.continuityIn;
    seg.continuityOut = json.continuityOut || seg.continuityOut;
    seg.sceneActionType = json.sceneActionType || seg.sceneActionType;
    seg.propOrEnvironmentUse = json.propOrEnvironmentUse || seg.propOrEnvironmentUse;
    seg.avoidRepeating = json.avoidRepeating || seg.avoidRepeating;
    seg.sbStale = true;
    renderSegmentsList();
    showNotif('节拍重新生成完成', 'success');
    await persistProjectNow('段落节拍已更新');
  } catch(e) {
    showNotif('重新生成失败：' + e.message, 'error');
  } finally {
    if (loadEl) loadEl.style.display = 'none';
  }
}

function buildSegmentStoryDetailBlock(seg) {
  return [
    seg.lyricHook ? `歌词钩子：${seg.lyricHook}` : '',
    seg.visualTranslation ? `视觉转译：${seg.visualTranslation}` : '',
    seg.sceneActionType ? `动作/事件类型：${seg.sceneActionType}` : '',
    seg.dramaticQuestion ? `戏剧问题：${seg.dramaticQuestion}` : '',
    seg.newInformation ? `新增信息：${seg.newInformation}` : '',
    seg.propOrEnvironmentUse ? `道具/环境：${seg.propOrEnvironmentUse}` : '',
    seg.avoidRepeating ? `避免重复：${seg.avoidRepeating}` : '',
  ].filter(Boolean).join('\n') || '（无补充剧情转译字段，请根据歌词和剧情补足）';
}

async function rewriteSegmentStory(segId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return;
  const noteEl = document.getElementById('storyRewriteNote-' + segId);
  const userInstruction = (noteEl?.value || '').trim();
  if (!userInstruction) {
    showNotif('请先填写改写意见', 'error');
    return;
  }
  const loadEl = document.getElementById('storyRewriteLoading-' + segId);
  if (loadEl) loadEl.style.display = 'block';

  const mvConcept = getMvConcept();
  const idx = state.segments.findIndex(s => s.id === segId);
  const prevSeg = idx > 0 ? state.segments[idx - 1] : null;
  const nextSeg = idx >= 0 && idx < state.segments.length - 1 ? state.segments[idx + 1] : null;
  const segmentSummary = (s) => s ? [
    `段落：${s.label}`,
    `剧情：${s.storyBeat || '（无）'}`,
    `出场/入场：${[s.continuityIn, s.continuityOut].filter(Boolean).join(' / ') || '（无）'}`,
    `动作类型：${s.sceneActionType || '（无）'}`,
  ].join('\n') : '（无）';

  try {
    const prompt = fillPromptTemplate(await loadPromptTemplate('segment-story-rewrite'), {
      mvConceptLabel: mvConcept.label,
      mvConceptDesc: mvConcept.desc,
      mvConceptRules: mvConcept.storyRules,
      storyTheme: state.storyTheme || state.mvOverview?.logline || '（未指定）',
      prevSegment: segmentSummary(prevSeg),
      nextSegment: segmentSummary(nextSeg),
      segmentLabel: seg.label || seg.id,
      lyrics: seg.lyrics || '（纯音乐段落）',
      storyBeat: seg.storyBeat || '（无）',
      storyDetailBlock: buildSegmentStoryDetailBlock(seg),
      beatsText: (seg.beats || []).map((b, i) => `${i + 1}. ${b}`).join('\n') || '（无）',
      userInstruction
    });
    const result = await callGemini(prompt);
    const cleaned = result.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const json = JSON.parse(cleaned);
    ['storyBeat', 'lyricHook', 'visualTranslation', 'sceneActionType', 'dramaticQuestion', 'newInformation', 'propOrEnvironmentUse', 'avoidRepeating', 'continuityIn', 'continuityOut', 'transitionFromPrev', 'transitionToNext', 'coreConflict'].forEach(key => {
      if (json[key] !== undefined) seg[key] = json[key] || '';
    });
    if (Array.isArray(json.beats)) seg.beats = json.beats;
    seg.sbStale = true;
    seg.vidStatus = seg.vidStatus === 'done' ? 'idle' : seg.vidStatus;
    if (noteEl) noteEl.value = '';
    renderSegmentsList();
    showNotif('本段剧情已改写', 'success');
    await persistProjectNow('段落剧情已改写');
  } catch(e) {
    showNotif('改写失败：' + e.message, 'error');
  } finally {
    if (loadEl) loadEl.style.display = 'none';
  }
}

async function refineSegmentStoryAndBeats(segId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return;
  const loadEl = document.getElementById('storyRewriteLoading-' + segId);
  if (loadEl) loadEl.style.display = 'block';

  const mvConcept = getMvConcept();
  const idx = state.segments.findIndex(s => s.id === segId);
  const prevSeg = idx > 0 ? state.segments[idx - 1] : null;
  const nextSeg = idx >= 0 && idx < state.segments.length - 1 ? state.segments[idx + 1] : null;
  const segmentSummary = (s) => s ? [
    `段落：${s.label}`,
    `剧情：${s.storyBeat || '（无）'}`,
    `出场/入场：${[s.continuityIn, s.continuityOut].filter(Boolean).join(' / ') || '（无）'}`,
    `动作类型：${s.sceneActionType || '（无）'}`,
  ].join('\n') : '（无）';

  try {
    const prompt = fillPromptTemplate(await loadPromptTemplate('segment-story-rewrite'), {
      mvConceptLabel: mvConcept.label,
      mvConceptDesc: mvConcept.desc,
      mvConceptRules: mvConcept.storyRules,
      storyTheme: state.storyTheme || state.mvOverview?.logline || '（未指定）',
      prevSegment: segmentSummary(prevSeg),
      nextSegment: segmentSummary(nextSeg),
      segmentLabel: seg.label || seg.id,
      lyrics: seg.lyrics || '（纯音乐段落）',
      storyBeat: seg.storyBeat || '（无）',
      storyDetailBlock: buildSegmentStoryDetailBlock(seg),
      beatsText: (seg.beats || []).map((b, i) => `${i + 1}. ${b}`).join('\n') || '（无）',
      userInstruction: '请根据当前“本段剧情”润色表达，并重新生成更清晰、不重复、可直接用于故事板的节拍脚本。不要大幅偏离用户写的剧情。'
    });
    const result = await callGemini(prompt);
    const cleaned = result.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const json = JSON.parse(cleaned);
    ['storyBeat', 'lyricHook', 'visualTranslation', 'sceneActionType', 'dramaticQuestion', 'newInformation', 'propOrEnvironmentUse', 'avoidRepeating', 'continuityIn', 'continuityOut', 'transitionFromPrev', 'transitionToNext', 'coreConflict'].forEach(key => {
      if (json[key] !== undefined) seg[key] = json[key] || '';
    });
    if (Array.isArray(json.beats)) seg.beats = json.beats;
    seg.sbStale = true;
    seg.vidStatus = seg.vidStatus === 'done' ? 'idle' : seg.vidStatus;
    renderSegmentsList();
    showNotif('剧情和节拍已更新', 'success');
    await persistProjectNow('段落剧情和节拍已更新');
  } catch(e) {
    showNotif('生成失败：' + e.message, 'error');
  } finally {
    if (loadEl) loadEl.style.display = 'none';
  }
}
