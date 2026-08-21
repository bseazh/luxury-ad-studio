// ── Project UI, lists, start screen, and restore ──────────────────────
function toggleProjectPanel() {
  const panel = document.getElementById('projectPanel');
  panel.classList.toggle('open');
  if (panel.classList.contains('open')) refreshProjectList();
}

function projectListHtml(projects) {
  if (!projects.length) {
    return '<div style="font-size:12px;color:var(--text-muted);padding:8px;">还没有保存过项目，先新建一个吧。</div>';
  }
  const stepLabel = (step) => ({
    1: '歌曲输入',
    2: '故事场景',
    3: '角色设定',
    4: '故事板',
    5: '视频生成'
  }[Number(step) || 1] || '歌曲输入');
  return projects.map(p => `
    <div class="project-item${p.id === state.projectId ? ' active' : ''}" data-mv-action="loadProject" data-mv-args="${actionArgs([p.id])}">
      <div style="flex:1; min-width:0;">
        <div class="project-item-title">${p.title || p.id}</div>
        <div class="project-item-meta">${stepLabel(p.currentStep)} · ${p.updatedAt || '未保存时间'}</div>
      </div>
      <div class="project-item-actions">
        <button class="project-mini-btn" data-mv-action="duplicateProject" data-mv-stop="true" data-mv-args="${actionArgs([p.id])}">复制</button>
        <button class="project-mini-btn danger" data-mv-action="deleteProject" data-mv-stop="true" data-mv-args="${actionArgs([p.id, p.title || p.id])}">删除</button>
      </div>
    </div>
  `).join('');
}

async function refreshProjectList() {
  const list = document.getElementById('projectList');
  const startList = document.getElementById('startProjectList');
  if (!list && !startList) return;
  try {
    const data = await MVStudioAPI.projects.list();
    const projects = data.projects || [];
    const html = projectListHtml(projects);
    if (list) list.innerHTML = html;
    if (startList) startList.innerHTML = html;
  } catch(e) {
    const html = `<div style="font-size:12px;color:var(--red);padding:8px;">读取项目列表失败：${e.message}</div>`;
    if (list) list.innerHTML = html;
    if (startList) startList.innerHTML = html;
  }
}

function showProjectStartScreen() {
  document.getElementById('projectStartScreen')?.classList.add('open');
  refreshProjectList();
}

function hideProjectStartScreen() {
  document.getElementById('projectStartScreen')?.classList.remove('open');
}

function clearProjectUi() {
  // Reset all rendered containers to prevent stale content from previous project
  const emptyIds = [
    'songPlanCards', 'sunoClipList', 'coverSunoClipList',
    'storySpineOptions', 'scenePackSummary', 'step3AnalysisMini',
  ];
  emptyIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });

  // Hide conditional panels
  const hideIds = [
    'songPlansResult', 'selectedPlanDisplay', 'storyGenerateArea',
    'scenePackSummary', 'sunoResult', 'coverSunoResult',
    'storySpineOptions', 'storySpineSelected', 'step3LyricsRef',
  ];
  hideIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });

  // Reset form inputs
  const inputIds = ['songKeywords', 'sunoStyleTags', 'sunoLyrics', 'sunoTitle'];
  inputIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  // Reset module-level caches
  Object.keys(_lyricsStore).forEach(k => delete _lyricsStore[k]);
  _ideaChipSelection.mood.length = 0;
  _ideaChipSelection.scene.length = 0;
  _ideaChipSelection.rhythm.length = 0;

  // Reset chip visual highlights
  document.querySelectorAll('.chip-mood, .chip-scene, .chip-rhythm').forEach(btn => {
    btn.style.background = '';
    btn.style.color = '';
    btn.style.borderColor = '';
  });
  document.querySelectorAll('.style-chip[data-mv-action="toggleGenChip"]').forEach(chip => {
    chip.style.background = 'var(--bg3)';
    chip.style.color = 'var(--text-dim)';
    chip.style.borderColor = 'var(--border)';
  });

  // Reset step 1 buttons
  const step1Next = document.getElementById('step1NextBtn');
  if (step1Next) step1Next.disabled = true;

  // Clear segment/storyboard/video lists (they'll be re-rendered by restoreProjectUi)
  renderSegmentsList();
  if (typeof updateStoryGateUi === 'function') updateStoryGateUi();
  renderStoryboardSegments();
  renderVideoSegments();
  renderCharacterList();
  renderCharEditor();
}

function restoreProjectUi() {
  updateProjectChrome();
  const keywordEl = document.getElementById('songKeywords');
  if (keywordEl) keywordEl.value = state.songKeywords || '';
  const coverLyricsEl = document.getElementById('coverLyricsEdit');
  if (coverLyricsEl && state.coverLyrics) {
    coverLyricsEl.value = state.coverLyrics;
    const preview = document.getElementById('coverLyricsPreview');
    if (preview) preview.style.display = '';
    if (typeof updateCoverLyricCount === 'function') updateCoverLyricCount();
  }
  const coverStyleEl = document.getElementById('coverStyleInput');
  if (coverStyleEl && state.coverStyle) coverStyleEl.value = state.coverStyle;
  const coverTitleEl = document.getElementById('coverTitle');
  if (coverTitleEl && state.coverTitle) coverTitleEl.value = state.coverTitle;

  if (state.songPlans?.length) {
    renderSongPlans(state.songPlans);
    document.getElementById('songPlansResult').style.display = state.selectedPlan ? 'none' : 'block';
  }
  if (state.selectedPlan) {
    document.getElementById('selectedPlanTitle').textContent = state.selectedPlan.title || '';
    document.getElementById('selectedPlanDesc').textContent = `${state.selectedPlan.vibe || ''} · ${state.selectedPlan.style || ''}`;
    document.getElementById('selectedPlanLyrics').textContent = state.selectedPlan.lyrics || state.lyrics || '';
    document.getElementById('selectedPlanDisplay').style.display = 'block';
    document.getElementById('step1NextBtn').disabled = false;
    const styleEl = document.getElementById('sunoStyleTags');
    if (styleEl && !styleEl.value) styleEl.value = (state.songStyle || '').replace(/[、，]/g, ', ');
    if (typeof syncGenChipHighlights === 'function') syncGenChipHighlights();
    if (typeof syncCoverInputsFromSongContext === 'function') syncCoverInputsFromSongContext(false);
    if (typeof syncCoverChipHighlights === 'function') syncCoverChipHighlights();
    const lyricsEl = document.getElementById('sunoLyrics');
    if (lyricsEl && state.lyrics) { lyricsEl.value = state.lyrics; updateLyricCount(); }
  }

  if (typeof restoreLyricsStoreFromState === 'function') restoreLyricsStoreFromState();
  if (state.sunoClips?.length) renderSunoClips(state.sunoClips);
  if (state.coverClips?.length) renderSunoClips(state.coverClips, { listId: 'coverSunoClipList', resultId: 'coverSunoResult', prefix: 'cover_' });
  if (typeof refreshRenderedLyricsState === 'function') {
    refreshRenderedLyricsState('');
    refreshRenderedLyricsState('cover_');
  }

  // Reset stale 'running' states that can't survive a page reload
  (state.scenePack || []).forEach(scene => {
    if (scene.envStatus === 'running') scene.envStatus = 'interrupted';
  });
  (state.segments || []).forEach(seg => {
    if (seg.sbStatus === 'running' || seg.sbStatus === 'queued') seg.sbStatus = 'interrupted';
  });

  renderCharacterList();
  renderCharEditor();
  renderSegmentsList();
  if (typeof renderScenePackSummary === 'function') renderScenePackSummary();
  if (typeof updateStoryGateUi === 'function') updateStoryGateUi();
  renderStoryboardSegments();
  renderVideoSegments();
  resumeVideoTaskPolling(true);
  MVStudio.promptVault?.render();
  const labelEl = document.getElementById('vidStyleLabel');
  if (labelEl && MV_TYPE_MAP[state.globalMvType]) labelEl.textContent = MV_TYPE_MAP[state.globalMvType].label;
  document.querySelectorAll('#step-4 .style-options .style-card').forEach(card => {
    const args = JSON.parse(card.dataset.mvArgs || '[]');
    card.classList.toggle('selected', args[0] === state.globalMvType);
  });
  document.querySelectorAll('#step-2 .style-options .style-card').forEach(card => {
    const args = JSON.parse(card.dataset.mvArgs || '[]');
    card.classList.toggle('selected', args[1] === state.mvStyle);
  });
  document.getElementById('gridCard9')?.classList.toggle('selected', state.videoProvider === 'kie-seedance2');
  document.getElementById('gridCard12Volc')?.classList.toggle('selected', state.videoProvider === 'volcengine-seedance2');
  document.getElementById('gridCard12')?.classList.toggle('selected', state.videoProvider !== 'kie-seedance2' && state.videoProvider !== 'volcengine-seedance2');
  if (typeof syncGlobalArtStyleSelection === 'function') syncGlobalArtStyleSelection();
  updateSegmentCountHint(state.songDuration || 60);
}
