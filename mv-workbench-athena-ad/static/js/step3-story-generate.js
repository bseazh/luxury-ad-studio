// ── Step 3: story generation ───────────────────────────────────────────
function getStoryLyricsBlockForPrompt(maxChars = 5000) {
  if (state.timedLyrics && state.timedLyrics.length > 0) {
    const text = state.timedLyrics
      .filter(l => !/^\[.+\]$/.test(String(l.text || '').trim()))
      .map(l => `${formatTime(l.time || 0)} ${l.text}`)
      .join('\n');
    return text.slice(0, maxChars);
  }
  return String(state.lyrics || '').slice(0, maxChars);
}

function parseStoryJsonText(text) {
  const cleaned = String(text || '').replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch (firstError) {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {}
    }
    throw firstError;
  }
}

function isStoryComplete() {
  return state.storyStatus === 'complete' && Array.isArray(state.segments) && state.segments.length > 0;
}

function updateStoryGateUi() {
  const nextBtn = document.getElementById('storyNextBtn');
  const hint = document.getElementById('storyGateHint');
  const storyBtn = document.getElementById('storyBtn');
  const loadingText = document.getElementById('storyLoadingText');
  const status = state.storyStatus || 'idle';
  const complete = isStoryComplete();
  const envStatus = typeof getEnvironmentCompletionStatus === 'function'
    ? getEnvironmentCompletionStatus()
    : { complete: true, required: false, doneImages: 0, totalImages: 0 };
  const readyForNext = complete && envStatus.complete;
  const busy = status === 'running' || status === 'outline-running' || status === 'sections-running';

  if (storyBtn) {
    storyBtn.disabled = busy;
    storyBtn.textContent = busy
      ? '生成中，请稍候...'
      : complete ? '重新生成故事与场景' : '✦ 生成故事与场景';
  }
  if (nextBtn) nextBtn.disabled = !readyForNext;
  if (loadingText) {
    loadingText.textContent = '生成完整故事中，正在拆分段落、场景和角色定位...';
  }
  if (!hint) return;
  if (status === 'outline-running') {
    hint.textContent = '第 1 步故事骨架生成中，完成后继续生成分段剧情';
    hint.style.color = 'var(--gold)';
  } else if (status === 'sections-running' || status === 'running') {
    hint.textContent = '第 2 步分段剧情生成中，完成后才能进入角色设定';
    hint.style.color = 'var(--gold)';
  } else if (status === 'outline-complete') {
    hint.textContent = '故事骨架已生成，请继续生成分段剧情';
    hint.style.color = 'var(--gold)';
  } else if (complete && !envStatus.complete) {
    hint.textContent = `请先生成完整环境参考图：${envStatus.doneImages}/${envStatus.totalImages} 张`;
    hint.style.color = 'var(--gold)';
  } else if (readyForNext) {
    hint.textContent = envStatus.required
      ? `已生成 ${state.segments.length} 个故事段落和 ${envStatus.doneImages}/${envStatus.totalImages} 张环境图，可以进入下一步`
      : `已生成 ${state.segments.length} 个故事段落，可以进入下一步`;
    hint.style.color = 'var(--text-muted)';
  } else if (status === 'error') {
    hint.textContent = state.storyError ? `生成失败：${state.storyError}` : '生成失败，请重试完整故事';
    hint.style.color = 'var(--red)';
  } else {
    hint.textContent = '请先生成完整故事';
    hint.style.color = 'var(--text-muted)';
  }
}

function requireStoryCompleteForNext(targetStep) {
  if (targetStep < 3) return true;
  if (isStoryComplete()) {
    const envStatus = typeof getEnvironmentCompletionStatus === 'function'
      ? getEnvironmentCompletionStatus()
      : { complete: true, doneImages: 0, totalImages: 0 };
    if (envStatus.complete) return true;
    showNotif(`请先生成完整环境参考图：${envStatus.doneImages}/${envStatus.totalImages} 张`, 'error');
    goToStep(2);
    updateStoryGateUi();
    return false;
  }
  if (state.storyStatus === 'running' || state.storyStatus === 'outline-running' || state.storyStatus === 'sections-running') {
    showNotif('故事还在生成中，请等它完成后再进入下一步', 'error');
  } else if (state.storyStatus === 'outline-complete') {
    showNotif('故事骨架已完成，请继续生成分段剧情后再进入下一步', 'error');
  } else {
    showNotif('请先生成故事骨架和分段剧情，完成后才能进入下一步', 'error');
  }
  goToStep(2);
  updateStoryGateUi();
  return false;
}

let _storyProgressStop = null;

function updateStoryPhaseRows(activePhase = '') {
  const outlineEl = document.getElementById('storyPhaseOutline');
  const sectionsEl = document.getElementById('storyPhaseSections');
  if (!outlineEl || !sectionsEl) return;
  const status = state.storyStatus || 'idle';
  const outlineDone = !!state.storyData?.mvOverview;
  const sectionsDone = isStoryComplete();
  outlineEl.textContent = status === 'outline-running'
    ? '① 故事骨架：生成中，预计 45 秒'
    : outlineDone ? '① 故事骨架：已完成' : '① 故事骨架：等待开始';
  sectionsEl.textContent = status === 'sections-running'
    ? '② 分段剧情：生成中，预计 60 秒'
    : sectionsDone ? '② 分段剧情：已完成' : (outlineDone ? '② 分段剧情：等待生成' : '② 分段剧情：等待故事骨架完成');
  outlineEl.style.color = activePhase === 'outline' ? 'var(--gold)' : 'var(--text-dim)';
  sectionsEl.style.color = activePhase === 'sections' ? 'var(--gold)' : 'var(--text-dim)';
}

function startStoryProgress(label, totalMs, phase = '') {
  if (_storyProgressStop) _storyProgressStop(false);
  const wrap = document.getElementById('storyProgressWrap');
  const bar = document.getElementById('storyProgressBar');
  const pct = document.getElementById('storyProgressPct');
  const labelEl = document.getElementById('storyProgressLabel');
  if (bar) bar.style.width = '0%';
  if (pct) pct.textContent = '0%';
  if (labelEl) labelEl.textContent = label;
  updateStoryPhaseRows(phase);
  _storyProgressStop = typeof startGenProgress === 'function'
    ? startGenProgress(wrap, bar, pct, labelEl, totalMs)
    : null;
}

function finishStoryProgress(success) {
  if (_storyProgressStop) {
    _storyProgressStop(success);
    _storyProgressStop = null;
  }
  updateStoryPhaseRows('');
}

function renderStorySpineOptions() {
  const el = document.getElementById('storySpineOptions');
  if (!el) return;
  const options = state.storySpineOptions || [];
  if (!options.length) {
    el.style.display = 'none';
    el.innerHTML = '';
    return;
  }
  el.style.display = 'grid';
  el.innerHTML = options.map(opt => {
    const selected = state.selectedStorySpineId === opt.id;
    return `
      <div class="style-card${selected ? ' selected' : ''}" style="cursor:default;">
        <div class="style-card-label">${escapeStoryHtml(opt.id || '')}</div>
        <div class="style-card-title">${escapeStoryHtml(opt.title || '故事方案')}</div>
        <div class="style-card-desc">${escapeStoryHtml(opt.summary || '')}</div>
        ${opt.emotionArc ? `<div style="font-size:11px;color:var(--gold);line-height:1.5;">${escapeStoryHtml(opt.emotionArc)}</div>` : ''}
        ${opt.keyScenes ? `<div style="font-size:11px;color:var(--text-muted);line-height:1.5;">场景/意象：${escapeStoryHtml(opt.keyScenes)}</div>` : ''}
        <button class="btn ${selected ? 'btn-copy' : 'btn-ghost'}" style="font-size:12px;padding:6px 12px;margin-top:8px;" data-mv-action="selectStorySpineOption" data-mv-args="${actionArgs([opt.id])}">${selected ? '已采用' : '采用这个故事'}</button>
      </div>
    `;
  }).join('');
}

async function generateStorySpineOptions() {
  const hasLyrics = (state.timedLyrics && state.timedLyrics.length > 0) || state.lyrics;
  if (!hasLyrics) { showNotif('请先在第1步完成歌词识别', 'error'); return; }
  const btn = document.getElementById('storySpineBtn');
  const loading = document.getElementById('storySpineLoading');
  if (btn) btn.disabled = true;
  if (loading) loading.style.display = 'block';
  try {
    const mvConcept = getMvConcept();
    const charRoster = state.characters.map((c, i) => {
      const role = c.roleType || (i === 0 ? '主角' : '配角');
      return `${role}【${c.name || '角色' + (i + 1)}】：${c.desc || '（待推导）'}`;
    }).join('\n');
    const prompt = fillPromptTemplate(await loadPromptTemplate('story-spine-options'), {
      songTitle: state.songTitle || '未知',
      songStyle: state.songStyle || '未知',
      mvConceptLabel: mvConcept.label,
      mvConceptDesc: mvConcept.desc,
      mvConceptRules: mvConcept.storyRules,
      artStyleDesc: getGlobalArtStyleDesc(),
      charRoster,
      storyTheme: state.storyTheme || '（用户暂未填写，请根据歌词主动提出不同方案）',
      lyricsBlock: getStoryLyricsBlockForPrompt()
    });
    const result = await callGemini(prompt);
    const cleaned = result.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const json = JSON.parse(cleaned);
    state.storySpineOptions = Array.isArray(json.options) ? json.options.slice(0, 3) : [];
    state.selectedStorySpineId = '';
    renderStorySpineOptions();
    showNotif('已生成 3 个故事方向，请选择一个', 'success');
    await persistProjectNow('故事方向已生成');
  } catch(e) {
    showNotif('生成故事方向失败：' + e.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
    if (loading) loading.style.display = 'none';
  }
}

function selectStorySpineOption(optionId) {
  const option = (state.storySpineOptions || []).find(o => o.id === optionId);
  if (!option) return;
  state.selectedStorySpineId = optionId;
  state.storyTheme = [
    `${option.title || '故事方案'}：${option.summary || ''}`,
    option.emotionArc ? `情感弧线：${option.emotionArc}` : '',
    option.keyScenes ? `关键场景/意象：${option.keyScenes}` : '',
    option.avoid ? `避免套路：${option.avoid}` : ''
  ].filter(Boolean).join('\n');
  const themeEl = document.getElementById('storyThemeInput');
  if (themeEl) themeEl.value = state.storyTheme;
  renderStorySpineOptions();
  showStoryGenerateArea();
  scheduleAutoSave('已选择故事方向');
}

function skipStorySpineToGenerate() {
  showStoryGenerateArea();
}

function showStoryGenerateArea() {
  const selectedEl = document.getElementById('storySpineSelected');
  const genArea = document.getElementById('storyGenerateArea');
  if (selectedEl) selectedEl.style.display = 'block';
  if (genArea) genArea.style.display = 'block';
  updateStoryGateUi();
}

function buildStoryGenerationContext() {
  const hasLyrics = (state.timedLyrics && state.timedLyrics.length > 0) || state.lyrics;
  const mvConcept = getMvConcept();
  const totalDuration = state.songDuration || 60;
  const segmentSeconds = getSegmentSeconds();
  const panelCount = getStoryboardPanelCount();
  const providerLabel = getVideoProviderLabel();
  const segCount = Math.ceil(totalDuration / segmentSeconds);
  const pack = state.directorPack;
  const charBlock = state.characters.map((c, i) => {
    const role = c.roleType || (i === 0 ? '主角' : '配角');
    return `${role}【${c.name || '角色' + (i + 1)}】：${c.desc || '（待推导）'}`;
  }).join('\n');
  const emotionArcText = pack?.emotionArc ? `情绪弧线：${pack.emotionArc.join(' → ')}` : '';
  const constraintsText = pack?.lyricsConstraints ? `歌词约束：${pack.lyricsConstraints}` : '';
  const forbiddenText = pack?.forbidden ? `禁止偏离：${pack.forbidden}` : '';
  const themeText = state.storyTheme ? `故事主线：${state.storyTheme}` : '';

  // Build time windows — strictly based on the selected video/storyboard spec.
  // Lyrics are attached as reference only; empty windows get "（纯音乐段落）"
  const windows = [];
  for (let i = 0; i < segCount; i++) {
    const startTime = i * segmentSeconds;
    const endTime = Math.min(startTime + segmentSeconds, totalDuration);
    let windowLyrics = '';
    if (state.timedLyrics && state.timedLyrics.length > 0) {
      windowLyrics = state.timedLyrics
        .filter(l => l.time >= startTime && l.time < endTime && !/^\[.+\]$/.test(l.text.trim()))
        .map(l => l.text)
        .join('\n');
    }
    windows.push({ startTime, endTime, lyrics: windowLyrics });
  }

  const hasTimedLyrics = state.timedLyrics && state.timedLyrics.length > 0;

  const windowsText = windows.map((w, i) =>
    `段落${i+1}（${formatTime(w.startTime)}–${formatTime(w.endTime)}）：\n${w.lyrics || '（纯音乐，无歌词）'}`
  ).join('\n\n');

  const charRoster = state.characters.map((c, i) => {
    const role = c.roleType || (i === 0 ? '主角' : '配角');
    return `${role}【${c.name || '角色' + (i + 1)}】：${c.desc || '（待推导）'}`;
  }).join('\n');
  const multiCharNote = state.characters.length > 1
    ? `本MV有 ${state.characters.length} 个角色，请在每幕说明哪些角色出场、各自的戏份比重，以及角色间的关系变化。`
    : `本MV为单主角叙事，所有段落聚焦【${state.characters[0]?.name || '主角'}】的内心与行动。`;

  const lyricsBlockTitle = hasTimedLyrics
    ? `## 各${segmentSeconds}秒时间窗口（歌词仅供参考，无歌词段落请自行编排剧情）`
    : '## 完整歌词（作为情绪参考，请按时间比例分配到各段落）';
  const lyricsBlock = hasTimedLyrics ? windowsText : state.lyrics;
  const promptVars = {
    artStyleDesc: getGlobalArtStyleDesc(),
    segmentSeconds,
    panelCount,
    providerLabel,
    songTitle: state.songTitle || '未知',
    songStyle: state.songStyle || '未知',
    mvStyleName: mvConcept.label,
    mvStyleDesc: mvConcept.desc,
    mvStyleRules: mvConcept.storyRules,
    totalDuration,
    segmentTotal: hasTimedLyrics ? windows.length : segCount,
    themeLine: themeText ? `故事主线（用户指定）：${state.storyTheme}` : '',
    charRoster,
    multiCharNote,
    emotionArcText,
    constraintsText,
    forbiddenText,
    lyricsBlockTitle,
    lyricsBlock,
    actRangeExample: hasTimedLyrics
      ? `段落1–段落2（0:00–0:${String(Math.min(segmentSeconds * 2, 59)).padStart(2, '0')}）`
      : '段落1–段落2（0:00–0:30）',
    sectionLabelExample: `段落1（0:00–0:${String(Math.min(segmentSeconds, 59)).padStart(2, '0')}）`,
    lyricsExample: hasTimedLyrics ? '（原样复制上方该段歌词，无歌词填空字符串）' : '这15秒内的歌词原文'
  };
  return { hasLyrics, mvConcept, totalDuration, segmentSeconds, panelCount, providerLabel, segCount, windows, hasTimedLyrics, promptVars };
}

function applyStoryOutlineJson(json) {
  state.storyData = {
    ...(state.storyData || {}),
    ...json,
    sections: []
  };
  state.songFingerprint = json.mvOverview?.songFingerprint || json.songFingerprint || null;
  state.visualWorld = json.mvOverview?.visualWorld || json.visualWorld || '';
  state.scenePack = Array.isArray(json.scenePack) ? json.scenePack : [];
  state.characterBriefs = Array.isArray(json.characterBriefs) ? json.characterBriefs : [];
  if (state.characterBriefs.length && state.characters.length === 1 && !state.characters[0].generatedImage) {
    const previousArtStyle = state.globalArtStyle || state.characters[0]?.artStyle || 'anime';
    state.characters = state.characterBriefs.map((c, i) => ({
      id: 'char-' + (i + 1),
      name: c.name || (i === 0 ? '主角' : `角色${i + 1}`),
      roleType: c.role || (i === 0 ? '主角' : '配角'),
      desc: [c.storyFunction, c.visualDirection].filter(Boolean).join('，'),
      imageData: null,
      generatedImage: null,
      style: 'A',
      artStyle: previousArtStyle,
      prompt: ''
    }));
    state.activeCharId = state.characters[0]?.id || 'char-1';
    invalidateCharacterConfirmation?.();
  }
  const overview = json.mvOverview || {};
  state.mvOverview = overview;
  if (overview.logline || overview.emotionJourney) {
    const autoTheme = [
      overview.logline,
      overview.emotionJourney ? `情感弧线：${overview.emotionJourney}` : ''
    ].filter(Boolean).join('\n');
    if (!state.storyTheme) {
      state.storyTheme = autoTheme;
      const themeEl = document.getElementById('storyThemeInput');
      if (themeEl) themeEl.value = autoTheme;
    }
  }
  renderCharacterList?.();
  renderCharEditor?.();
  renderScenePackSummary();
}

function applyStorySectionsJson(sectionsJson, ctx) {
  const sections = Array.isArray(sectionsJson.sections) ? sectionsJson.sections : [];
  if (!sections.length) throw new Error('分段剧情为空，请重试');
  const normalizedSections = normalizeStorySections(sections, ctx, 0, ctx.segCount);
  const json = {
    ...(state.storyData || {}),
    sections: normalizedSections
  };
  state.storyData = json;
  state.segments = buildStateSegmentsFromSections(normalizedSections, ctx);
  renderSegmentsList();
  renderScenePackSummary();
}

function normalizeStorySections(sections, ctx, startIdx, count) {
  const normalizedSections = [];
  for (let offset = 0; offset < count; offset++) {
    const i = startIdx + offset;
    const source = sections[offset] || {};
    normalizedSections.push({
      ...source,
      label: source.label || `段落 ${i + 1}`,
      startTime: i * ctx.segmentSeconds,
      endTime: Math.min((i + 1) * ctx.segmentSeconds, ctx.totalDuration),
      lyrics: source.lyrics || (ctx.hasTimedLyrics && ctx.windows[i] ? ctx.windows[i].lyrics : ''),
    });
  }
  return normalizedSections;
}

function buildStateSegmentsFromSections(sections, ctx) {
  const defaultCharId = state.characters[0]?.id || 'char-1';
  const charNameToId = {};
  state.characters.forEach(c => {
    if (c.name) charNameToId[c.name.trim()] = c.id;
  });
  return sections.map((sec, i) => {
    const realLyrics = (ctx.hasTimedLyrics && ctx.windows[i]) ? ctx.windows[i].lyrics : (sec.lyrics || '');
    let resolvedCharIds = [defaultCharId];
    if (Array.isArray(sec.activeChars) && sec.activeChars.length > 0) {
      const mapped = sec.activeChars
        .map(name => charNameToId[String(name || '').trim()] || null)
        .filter(Boolean);
      if (mapped.length > 0) resolvedCharIds = mapped;
    }
    return {
      id: 'seg-' + (i + 1),
      label: sec.label || `段落 ${i + 1}`,
      actIndex: sec.actIndex ?? null,
      startTime: i * ctx.segmentSeconds,
      endTime: Math.min((i + 1) * ctx.segmentSeconds, ctx.totalDuration),
      lyrics: realLyrics,
      duration: ctx.segmentSeconds,
      beats: sec.beats || [],
      storyBeat: sec.storyBeat || '',
      lyricHook: sec.lyricHook || '',
      visualTranslation: sec.visualTranslation || '',
      sceneActionType: sec.sceneActionType || '',
      dramaticQuestion: sec.dramaticQuestion || '',
      newInformation: sec.newInformation || '',
      propOrEnvironmentUse: sec.propOrEnvironmentUse || '',
      avoidRepeating: sec.avoidRepeating || '',
      continuityIn: sec.continuityIn || '',
      continuityOut: sec.continuityOut || '',
      transitionFromPrev: sec.transitionFromPrev || '',
      transitionToNext: sec.transitionToNext || '',
      coreConflict: sec.coreConflict || '',
      lyricsRelation: sec.lyricsRelation || '',
      emotionLevel: sec.emotionLevel || 'mid',
      charId: resolvedCharIds[0],
      charIds: resolvedCharIds,
      sceneId: sec.sceneId || '',
      sceneName: sec.sceneName || '',
      scenePurpose: sec.scenePurpose || '',
      environmentChange: sec.environmentChange || '',
      sbPrompt: '', sbImage: null,
      vidDuration: ctx.segmentSeconds,
      vidTaskId: null, vidStatus: 'idle', vidFilename: null
    };
  });
}

function setStoryStage(status, error = '') {
  state.storyStatus = status;
  state.storyError = error;
  updateStoryGateUi();
}

async function generateStoryOutline(options = {}) {
  const ctx = buildStoryGenerationContext();
  if (!ctx.hasLyrics) { showNotif('请先在第1步完成歌词识别', 'error'); return false; }
  if (state.storyStatus === 'outline-running' || state.storyStatus === 'sections-running' || state.storyStatus === 'running') return false;
  const loading = document.getElementById('storyLoading');
  const loadingText = document.getElementById('storyLoadingText');
  let success = false;
  try {
    setStoryStage('outline-running');
    if (loading) loading.style.display = 'block';
    if (loadingText) loadingText.textContent = '第 1 步：生成故事骨架、场景包和角色定位...';
    updateStoryPhaseRows('outline');
    startStoryProgress('第 1 步：预计 45 秒 · 生成故事骨架', 45 * 1000, 'outline');
    const prompt = fillPromptTemplate(await loadPromptTemplate('story-outline'), ctx.promptVars);
    const result = await callGemini(prompt, '', null, { maxOutputTokens: 12000, timeoutMs: 300000, asyncTask: true });
    const json = parseStoryJsonText(result);
    applyStoryOutlineJson(json);
    state.segments = [];
    setStoryStage('outline-complete');
    success = true;
    showNotif('故事骨架已生成，请继续生成分段剧情', 'success');
    await persistProjectNow('故事骨架已生成');
    return true;
  } catch (e) {
    setStoryStage('error', e.message || '未知错误');
    showNotif('生成故事骨架失败：' + e.message, 'error');
    return false;
  } finally {
    finishStoryProgress(success);
    if (!options.keepLoading && loading) loading.style.display = 'none';
    updateStoryGateUi();
  }
}

async function generateStorySections(options = {}) {
  const ctx = buildStoryGenerationContext();
  if (!ctx.hasLyrics) { showNotif('请先在第1步完成歌词识别', 'error'); return false; }
  if (!state.storyData?.mvOverview) { showNotif('请先生成故事骨架', 'error'); return false; }
  if (state.storyStatus === 'outline-running' || state.storyStatus === 'sections-running' || state.storyStatus === 'running') return false;
  const loading = document.getElementById('storyLoading');
  const loadingText = document.getElementById('storyLoadingText');
  let success = false;
  try {
    setStoryStage('sections-running');
    if (loading) loading.style.display = 'block';
    if (loadingText) loadingText.textContent = '第 2 步：按时间窗口生成分段剧情...';
    updateStoryPhaseRows('sections');
    startStoryProgress('第 2 步：预计 60 秒 · 生成分段剧情', 60 * 1000, 'sections');
    const outlineJson = JSON.stringify({
      mvOverview: state.storyData.mvOverview || {},
      scenePack: state.scenePack || [],
      characterBriefs: state.characterBriefs || [],
      acts: state.storyData.acts || [],
      finalImage: state.storyData.finalImage || ''
    }, null, 2);
    const allSections = [];
    const chunkSize = ctx.segCount > 4 ? 3 : ctx.segCount;
    for (let startIdx = 0; startIdx < ctx.segCount; startIdx += chunkSize) {
      const count = Math.min(chunkSize, ctx.segCount - startIdx);
      if (loadingText) loadingText.textContent = `第 2 步：生成分段剧情 ${startIdx + 1}-${startIdx + count}/${ctx.segCount}...`;
      const chunkWindows = ctx.windows.slice(startIdx, startIdx + count);
      const sectionWindowRules = [
        `## 本次生成范围`,
        `只生成段落 ${startIdx + 1} 到段落 ${startIdx + count}，共 ${count} 段。`,
        `sections 数组只能包含这 ${count} 个对象，不能输出其他段落。`,
        ...chunkWindows.map((w, offset) => {
          const idx = startIdx + offset + 1;
          return `段落${idx}: startTime=${w.startTime}, endTime=${w.endTime}, label=段落${idx}（${formatTime(w.startTime)}–${formatTime(w.endTime)}）`;
        })
      ].join('\n');
      startStoryProgress(`第 2 步：预计 60 秒 · 分段 ${startIdx + 1}-${startIdx + count}/${ctx.segCount}`, Math.max(45, count * 25) * 1000, 'sections');
      const prompt = fillPromptTemplate(await loadPromptTemplate('story-sections'), {
        ...ctx.promptVars,
        segmentTotal: count,
        lyricsBlockTitle: `## 本次时间窗口（只生成这些段落）`,
        lyricsBlock: chunkWindows.map((w, offset) =>
          `段落${startIdx + offset + 1}（${formatTime(w.startTime)}–${formatTime(w.endTime)}）：\n${w.lyrics || '（纯音乐，无歌词）'}`
        ).join('\n\n'),
        sectionLabelExample: `段落${startIdx + 1}（${formatTime(chunkWindows[0].startTime)}–${formatTime(chunkWindows[0].endTime)}）`,
        sectionWindowRules,
        outlineJson
      });
      const result = await callGemini(prompt, '', null, { maxOutputTokens: 12000, timeoutMs: 240000, asyncTask: true });
      const json = parseStoryJsonText(result);
      const chunkSections = normalizeStorySections(Array.isArray(json.sections) ? json.sections : [], ctx, startIdx, count);
      allSections.push(...chunkSections);
    }
    applyStorySectionsJson({ sections: allSections }, ctx);
    setStoryStage('complete');
    success = true;
    const src = ctx.hasTimedLyrics ? '（基于真实时间戳）' : '（基于歌词估算）';
    showNotif(`分段剧情生成完成，共 ${state.segments.length} 个段落 ${src}`, 'success');
    await persistProjectNow('分段剧情已生成');
    return true;
  } catch (e) {
    setStoryStage('error', e.message || '未知错误');
    showNotif('生成分段剧情失败：' + e.message, 'error');
    return false;
  } finally {
    finishStoryProgress(success);
    if (!options.keepLoading && loading) loading.style.display = 'none';
    updateStoryGateUi();
  }
}

async function generateStory() {
  const loading = document.getElementById('storyLoading');
  const shouldReuseOutline = state.storyStatus === 'outline-complete' && state.storyData?.mvOverview;
  const okOutline = shouldReuseOutline ? true : await generateStoryOutline({ keepLoading: true });
  if (!okOutline) {
    if (loading) loading.style.display = 'none';
    return;
  }
  await generateStorySections();
}

function escapeStoryHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderScenePackSummary() {
  const el = document.getElementById('scenePackSummary');
  if (!el) return;
  const scenes = state.scenePack || [];
  if (!scenes.length && !state.visualWorld) {
    el.style.display = 'none';
    el.innerHTML = '';
    return;
  }
  const sceneHtml = scenes.map((scene, index) => {
    const sceneKey = scene.id || scene.name || `scene-${index + 1}`;
    const matchedSegments = state.segments.filter(seg =>
      (scene.id && seg.sceneId === scene.id) || (scene.name && seg.sceneName === scene.name)
    );
    const usedIn = scene.usedIn?.length
      ? scene.usedIn.join('、')
      : matchedSegments.map((seg, i) => seg.label || `段落${i + 1}`).join('、');
    const envChanges = matchedSegments
      .map(seg => seg.environmentChange)
      .filter(Boolean)
      .slice(0, 2)
      .join(' / ');
    const statusText = scene.envStatus === 'running'
      ? '环境图生成中...'
      : scene.envStatus === 'interrupted'
        ? '生成已中断，请重新生成'
        : scene.envStatus === 'error'
          ? `生成失败：${scene.envError || '未知错误'}`
          : scene.envImage ? (scene.envStale ? '画风已修改，建议重生成环境图' : '环境图已生成') : '未生成环境图';
    const envViews = Array.isArray(scene.envViews) ? scene.envViews : [];
    const envBusy = scene.envStatus === 'running' || (typeof _environmentBatchRunning !== 'undefined' && _environmentBatchRunning);
    const expectedEnvCount = typeof ENVIRONMENT_VIEW_PRESETS !== 'undefined' ? ENVIRONMENT_VIEW_PRESETS.length : 3;
    const envPlanLabel = typeof getEnvironmentViewPlanLabel === 'function'
      ? getEnvironmentViewPlanLabel()
      : `${expectedEnvCount} 张环境视角`;
    const envCountText = `${envViews.length}/${expectedEnvCount} 张`;
    const viewThumbs = envViews.length
      ? `<div style="display:grid;grid-template-columns:repeat(${Math.min(envViews.length, 3)},1fr);gap:6px;margin-top:6px;">
          ${envViews.map(view => `
            <div title="${escapeStoryHtml(view.label || view.key || '环境视角')}" style="aspect-ratio:16/9;border:1px solid var(--border);border-radius:5px;overflow:hidden;background:var(--bg3);position:relative;">
              <img data-zoomable src="data:image/jpeg;base64,${view.image}" alt="${escapeStoryHtml(view.label || '环境视角')}" style="width:100%;height:100%;object-fit:cover;cursor:zoom-in;" />
              <div style="position:absolute;left:4px;bottom:4px;background:rgba(0,0,0,0.55);color:#fff;font-size:10px;padding:2px 4px;border-radius:4px;">${escapeStoryHtml(view.label || view.key || '')}</div>
            </div>
          `).join('')}
        </div>`
      : '';
    return `
    <div class="style-card" style="cursor:default; display:flex; flex-direction:column; gap:8px;">
      <div class="style-card-label">${escapeStoryHtml(scene.id || '')}</div>
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
        <div class="style-card-title">${escapeStoryHtml(scene.name || '未命名场景')}</div>
        <span class="seg-status-badge ${envViews.length >= expectedEnvCount ? 'done' : (envBusy ? 'running' : 'idle')}" style="font-size:10px;white-space:nowrap;">环境 ${envBusy ? '生成中' : envCountText}</span>
      </div>
      <div class="style-card-desc">${escapeStoryHtml([scene.emotion, scene.visual].filter(Boolean).join(' · '))}</div>
      <div style="font-size:11px;color:var(--text-muted);line-height:1.5;">默认生成 ${escapeStoryHtml(envPlanLabel)}，故事板会按段落精准引用其中一张。</div>
      ${usedIn ? `<div style="font-size:11px;color:var(--text-muted);">用于：${escapeStoryHtml(usedIn)}</div>` : ''}
      ${envChanges ? `<div style="font-size:11px;color:var(--text-dim);line-height:1.5;">环境变化：${escapeStoryHtml(envChanges)}</div>` : ''}
      <div style="width:100%;aspect-ratio:16/9;border:1px solid var(--border);border-radius:6px;overflow:hidden;background:var(--bg3);display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:12px;">
        ${scene.envImage ? `<img data-zoomable src="data:image/jpeg;base64,${scene.envImage}" alt="${escapeStoryHtml(scene.name || '环境图')}" style="width:100%;height:100%;object-fit:cover;cursor:zoom-in;" />` : escapeStoryHtml(statusText)}
      </div>
      ${viewThumbs}
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <button class="btn btn-ghost" style="font-size:12px;padding:6px 12px;" data-mv-action="generateSceneEnvironment" data-mv-args="${actionArgs([sceneKey])}" ${envBusy ? 'disabled' : ''}>${envBusy ? '环境图生成中...' : (envViews.length ? `重生成 ${expectedEnvCount} 张环境图` : `生成 ${expectedEnvCount} 张环境图`)}</button>
        ${scene.envImage ? `<button class="btn btn-ghost" style="font-size:12px;padding:6px 12px;" data-mv-action="downloadSceneEnvironment" data-mv-args="${actionArgs([sceneKey])}">下载</button>` : ''}
      </div>
      <div style="font-size:11px;color:${scene.envStatus === 'error' ? 'var(--red)' : 'var(--text-muted)'};">${escapeStoryHtml(statusText)}</div>
    </div>
  `;
  }).join('');
  const anyEnvBusy = scenes.some(scene => scene.envStatus === 'running')
    || (typeof _environmentBatchRunning !== 'undefined' && _environmentBatchRunning);
  el.style.display = 'block';
  el.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:10px;">
        <div class="card-title" style="margin-bottom:0;">场景包 / 环境参考图</div>
        ${scenes.length ? `<button class="btn btn-primary" style="font-size:12px;padding:7px 14px;" data-mv-action="generateAllSceneEnvironments" ${anyEnvBusy ? 'disabled' : ''}>${anyEnvBusy ? '环境图生成中...' : '一键生成全部环境图'}</button>` : ''}
      </div>
      <div style="font-size:12px;color:var(--text-muted);line-height:1.6;margin:-4px 0 12px;">
        每个主场景默认生成 ${typeof getEnvironmentViewPlanLabel === 'function' ? escapeStoryHtml(getEnvironmentViewPlanLabel()) : '3 张环境视角'}。用户不用判断数量，故事板会自动按段落选择合适视角并显示环境锚点。
      </div>
      ${state.visualWorld ? `<div style="font-size:12px;color:var(--text-dim);line-height:1.7;margin-bottom:10px;">${escapeStoryHtml(state.visualWorld)}</div>` : ''}
      <div class="style-options">${sceneHtml}</div>
    </div>
  `;
}
