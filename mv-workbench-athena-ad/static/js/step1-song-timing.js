// ── Step 1/3 shared lyric timing and storyboard grid helpers ───────────────

function updateLyricCount() {
  const text = document.getElementById('sunoLyrics')?.value || '';
  const lines = text.split('\n').filter(l => {
    const t = l.trim();
    return t && !(t.startsWith('[') && t.endsWith(']'));
  });
  const n = lines.length;
  const estSec = Math.round(n * 5);
  const color = n > 10 ? 'var(--red)' : n >= 8 ? 'var(--gold)' : 'var(--green)';
  const el = document.getElementById('lyricLineCount');
  if (el) el.innerHTML = `<span style="color:${color}">${n} 行 ≈ ${estSec}s</span>`;
  const warn = document.getElementById('lyricWarnBox');
  if (warn) warn.style.display = n > 10 ? 'block' : 'none';
}

function updateSunoStyleInput(value) {
  state.songStyle = String(value || '').trim();
  scheduleAutoSave('Suno 曲风已修改');
}

function updateSunoLyricsInput(value) {
  state.lyrics = value || '';
  updateLyricCount();
  scheduleAutoSave('Suno 歌词已修改');
}

function populateStep3Ref() {
  if (!state.analysis && !state.timedLyrics) return;
  document.getElementById('step3LyricsRef').style.display = 'block';
  const mini = document.getElementById('step3AnalysisMini');

  // ── Build lyric-segment mapping ───────────────────────────────────────────
  let lyricsHtml = '';
  if (state.timedLyrics && state.timedLyrics.length > 0) {
    const src = state.timedLyricsSource === 'timestamps'
      ? '<span style="color:var(--green);font-size:11px;">✓ 真实时间戳</span>'
      : '<span style="color:var(--gold);font-size:11px;">⚡ 估算时间戳</span>';

    const totalDur = state.songDuration || 60;
    const windowSize = getSegmentSeconds();
    const segCount = Math.ceil(totalDur / windowSize);

    // Check if lyrics timestamps exceed song duration (transcription error)
    const lastT = state.timedLyrics[state.timedLyrics.length - 1].time;
    const hasTimingMismatch = lastT > totalDur + 5;
    let warnHtml = '';
    if (hasTimingMismatch) {
      warnHtml = `<div style="color:var(--red);font-size:11px;margin-bottom:6px;">⚠ 歌词时间戳（${lastT.toFixed(0)}s）超出歌曲时长（${totalDur}s），建议重新获取歌词</div>`;
    }

    let segRows = '';
    for (let i = 0; i < segCount; i++) {
      const wStart = i * windowSize;
      const wEnd = Math.min((i + 1) * windowSize, totalDur);
      const lines = state.timedLyrics.filter(l => l.time >= wStart && l.time < wEnd);
      const lyricsText = lines
        .filter(l => !/^\[.+\]$/.test(l.text.trim()))
        .map(l => l.text).join(' / ');

      const mm = String(Math.floor(wStart / 60)).padStart(1,'0');
      const ss = String(wStart % 60).padStart(2,'0');
      const em = String(Math.floor(wEnd / 60)).padStart(1,'0');
      const es = String(wEnd % 60).padStart(2,'0');
      segRows += `<div style="display:flex;gap:8px;padding:5px 0;border-bottom:1px solid var(--border);font-size:12px;align-items:flex-start;">
        <span style="color:var(--gold);min-width:72px;flex-shrink:0;font-variant-numeric:tabular-nums;">${mm}:${ss}–${em}:${es}</span>
        <span style="color:${lyricsText ? 'var(--text)' : 'var(--text-muted)'};">${lyricsText || '（纯音乐）'}</span>
      </div>`;
    }
    lyricsHtml = `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">${src}
      <span style="font-size:11px;color:var(--text-dim);">· ${segCount} 段 × ${windowSize}s = ${totalDur}s</span></div>
      ${warnHtml}<div style="max-height:220px;overflow-y:auto;">${segRows}</div>`;
  } else if (state.lyrics) {
    lyricsHtml = `<div style="white-space:pre-wrap;max-height:120px;overflow-y:auto;font-size:12px;color:var(--text-dim);">⚠ 无时间戳歌词（建议先在第1步完成歌词识别）\n\n${state.lyrics}</div>`;
  } else {
    lyricsHtml = `<div style="font-size:12px;color:var(--red);">⚠ 未获取歌词 — 请先在第1步完成歌词识别</div>`;
  }

  mini.innerHTML = `
    <div class="analysis-item">
      <div class="analysis-item-label">歌曲</div>
      <div class="analysis-item-value">${state.songTitle || '—'}</div>
    </div>
    <div class="analysis-item">
      <div class="analysis-item-label">风格</div>
      <div class="analysis-item-value">${state.songStyle || '—'}</div>
    </div>
    <div class="analysis-item" style="grid-column:1/-1;">
      <div class="analysis-item-label">歌词 → 段落预览（生成后每段会对应相应剧情）</div>
      <div class="analysis-item-value">${lyricsHtml}</div>
    </div>
  `;

  // Sync duration display — songDuration is authoritative (set by adoptSunoClip)
  const durInput = document.getElementById('songDurationInput');
  const durHint = document.getElementById('durationSourceHint');
  const estimateBtn = document.getElementById('estimateDurBtn');
  if (state.timedLyrics && state.timedLyrics.length > 0) {
    const lastLine = state.timedLyrics[state.timedLyrics.length - 1];
    if (!state.songDuration || state.songDuration < 15) {
      state.songDuration = Math.round(lastLine.time + 8);
    }
    if (durInput) durInput.value = state.songDuration;
    if (durHint) durHint.textContent = `歌曲时长 ${state.songDuration}s · 最后歌词 ${lastLine.time.toFixed(1)}s`;
    if (estimateBtn) estimateBtn.style.display = 'none';
  } else {
    if (durInput) durInput.value = state.songDuration;
    if (durHint) durHint.textContent = '';
    if (estimateBtn) estimateBtn.style.display = '';
  }
  updateSegmentCountHint(state.songDuration);
  updateStep3LyricsStatus();
}

function updateStep3LyricsStatus() {
  const el = document.getElementById('step3LyricsStatus');
  if (!el) return;
  if (state.timedLyrics && state.timedLyrics.length > 0) {
    const lines = state.timedLyrics.filter(l => !/^\[.+\]$/.test(l.text.trim()));
    const src = state.timedLyricsSource === 'timestamps'
      ? '✓ 真实时间戳（Gemini 音频分析）'
      : '✓ 估算时间戳（建议重新获取歌词）';
    const color = state.timedLyricsSource === 'timestamps' ? 'var(--green)' : 'var(--gold)';
    el.innerHTML = `<span style="color:${color};">${src} · ${lines.length} 行歌词 · 时长 ${state.songDuration}s</span>`;
  } else {
    el.innerHTML = `<span style="color:var(--red);">⚠ 未获取歌词 — 请先在第1步点击「♪ 获取歌词」，才能按真实时间分配歌词</span>`;
  }
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function onSongDurationChange(val) {
  const n = Math.max(15, Math.min(300, parseInt(val) || 60));
  state.songDuration = n;
  updateSegmentCountHint(n);
  scheduleAutoSave('歌曲时长已修改');
}

function updateStoryThemeInput(value) {
  state.storyTheme = String(value || '').trim();
  scheduleAutoSave('故事主线已修改');
}

function getSegmentSeconds() {
  return 15;
}

function getStoryboardPanelCount() {
  return 12;
}

function isKieVideoProvider(provider = state.videoProvider) {
  return provider === 'kie-seedance2' || provider === 'kie-omni';
}

function isFixedTenSecondVideoProvider(provider = state.videoProvider) {
  return false;
}

function getVideoProviderLabel() {
  if (state.videoProvider === 'volcengine-seedance2') return '火山 Seedance 2.0';
  return isKieVideoProvider() ? 'KIE SeedDance 2 Fast' : '百炼';
}

function selectStoryboardGrid(grid, providerOrEl = null, maybeEl = null) {
  const explicitProvider = typeof providerOrEl === 'string' ? providerOrEl : '';
  state.storyboardGrid = explicitProvider === 'kie-seedance2' ? 12 : (grid === 9 ? 9 : 12);
  state.videoProvider = explicitProvider || (state.storyboardGrid === 9 ? 'kie-seedance2' : 'bailian');
  state.segments.forEach(seg => {
    seg.vidDuration = getSegmentSeconds();
    seg.duration = getSegmentSeconds();
    seg.sbStale = true;
  });
  document.querySelectorAll('#step-2 .style-options .style-card').forEach(card => {
    if (card.id === 'gridCard9' || card.id === 'gridCard12Volc' || card.id === 'gridCard12') card.classList.remove('selected');
  });
  const selectedId = state.videoProvider === 'volcengine-seedance2' ? 'gridCard12Volc'
    : state.videoProvider === 'kie-seedance2' ? 'gridCard9'
    : 'gridCard12';
  document.getElementById(selectedId)?.classList.add('selected');
  updateSegmentCountHint(state.songDuration || 60);
  renderSegmentsList();
  renderStoryboardSegments();
  renderVideoSegments();
  scheduleAutoSave(`故事板规格已切换为 ${state.storyboardGrid} 宫格 · ${getVideoProviderLabel()}`);
  if (state.segments.length) showNotif('规格已切换，建议重新生成故事方案和故事板', 'success');
}

function updateSegmentCountHint(dur) {
  const el = document.getElementById('segmentCountHint');
  const hint = document.getElementById('storyboardGridHint');
  const sec = getSegmentSeconds();
  const count = Math.ceil(dur / sec);
  if (el) el.textContent = `→ 将生成 ${count} 个故事板段落`;
  if (hint) hint.textContent = `每 ${sec} 秒一个故事板段落 · ${getStoryboardPanelCount()} 宫格 · 视频链路：${getVideoProviderLabel()}`;
}

function estimateDurationFromLyrics() {
  if (!state.lyrics) { showNotif('请先在第1步输入歌词', 'error'); return; }
  const lines = state.lyrics.split('\n').filter(l => l.trim() && !l.trim().startsWith('['));
  const est = Math.round(lines.length * 4.4);
  state.songDuration = est;
  const durInput = document.getElementById('songDurationInput');
  if (durInput) durInput.value = est;
  updateSegmentCountHint(est);
  showNotif(`从 ${lines.length} 行歌词估算：约 ${est} 秒`, 'success');
  scheduleAutoSave('歌曲时长已估算');
}
