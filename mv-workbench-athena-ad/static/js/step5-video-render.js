// ── Step 5: video segment rendering ───────────────────────────────────

function getVideoResolutionLabel(provider = state.videoProvider) {
  if (provider === 'volcengine-seedance2' || isKieVideoProvider(provider) || provider === 'openai-next-seedance2') return '720p';
  return '720p';
}

function getVideoTaskSpecLabel(duration = getSegmentSeconds()) {
  return `${getVideoProviderLabel()} · ${getVideoResolutionLabel()} · ${duration}s`;
}

function updateVideoTaskControls() {
  const btn = document.getElementById('vidGenAllBtn');
  const pollBtn = document.getElementById('vidPollAllBtn');
  const spec = getVideoTaskSpecLabel(getSegmentSeconds());
  if (btn) btn.textContent = `▶ 提交全部任务（${spec}）`;
  if (pollBtn) pollBtn.textContent = '⟳ 轮询全部任务';
}

function renderVideoSegments() {
  const container = document.getElementById('vidSegmentsList');
  updateVideoTaskControls();
  if (!state.segments.length) {
    container.innerHTML = '<div class="card" style="color:var(--text-muted); text-align:center; padding:24px;">请先在第2步生成故事与场景方案</div>';
    updateExportProjectAvailability();
    return;
  }
  container.innerHTML = state.segments.map((seg, i) => {
    const segCharIds = seg.charIds || [seg.charId];
    const chars = segCharIds.map(id => state.characters.find(c => c.id === id)).filter(Boolean);
    if (!chars.length) chars.push(state.characters[0]);
    const primaryChar = chars[0];
    const statusClass = { idle: 'idle', running: 'running', done: 'done', error: 'error', canceled: 'idle' }[seg.vidStatus] || 'idle';
    const statusText = { idle: '未生成', running: '生成中', done: '已完成', error: '失败', canceled: '已取消' }[seg.vidStatus] || '未生成';
    const hasOriginalVideo = seg.vidStatus === 'done' && !!seg.vidFilename;
    const showGenerateButton = !hasOriginalVideo;
    const startStr = formatTime(seg.startTime ?? i * 15);
    const endStr = formatTime(seg.endTime ?? (i + 1) * 15);
    const providerLabel = getVideoTaskSpecLabel(seg.vidDuration || getSegmentSeconds());
    const progressHtml = seg.vidStatus === 'running' ? `
          <div class="vid-progress-wrap active" id="vidProgress-${seg.id}">
            <div class="vid-progress-meta">
              <span id="vidProgressLabel-${seg.id}">排队中...</span>
              <span class="vid-progress-pct" id="vidProgressPct-${seg.id}">0%</span>
            </div>
            <div class="vid-progress-track">
              <div class="vid-progress-bar" id="vidProgressBar-${seg.id}" style="width:2%;"></div>
            </div>
          </div>
    ` : '';
    return `
      <div class="seg-card${i === 0 || seg.vidStatus === 'done' || seg.vidStatus === 'running' ? ' open' : ''}" id="vidCard-${seg.id}">
        <div class="seg-card-header" data-mv-action="toggleVidCard" data-mv-args="${actionArgs([seg.id])}">
          <div class="seg-num${seg.vidStatus==='done' ? ' done' : ''}">${seg.vidStatus==='done' ? '✓' : (i + 1)}</div>
          <div style="display:flex; align-items:center; gap:8px; flex:1; min-width:0;">
            <span style="font-size:12px; font-weight:600; color:var(--gold); white-space:nowrap;">${startStr} – ${endStr}</span>
            <span style="font-size:13px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${seg.label}</span>
          </div>
          <span style="font-size:10px;color:var(--text-muted);white-space:nowrap;">${providerLabel}</span>
          <span class="seg-status-badge ${statusClass}">${statusText}</span>
          <span class="seg-toggle">▲</span>
        </div>
        <div class="seg-card-body">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:12px;">
            <span style="font-size:12px; color:var(--text-dim); white-space:nowrap;">环境参考：</span>
            ${typeof renderSegmentEnvironmentChipHtml === 'function' ? renderSegmentEnvironmentChipHtml(seg) : ''}
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:12px; margin-bottom:12px;">
            <div>
              <div style="font-size:11px; color:var(--text-dim); margin-bottom:4px;">出场角色（${chars.map(c=>c.name||'—').join(' + ')}）</div>
              <div style="display:flex; gap:4px; flex-wrap:wrap;">
                ${chars.map(c => c.generatedImage
                  ? `<img data-zoomable src="data:image/jpeg;base64,${c.generatedImage}" title="${c.name}" style="width:120px; height:68px; border-radius:6px; border:1px solid var(--border); object-fit:cover; cursor:zoom-in;" />`
                  : `<div style="width:120px; height:68px; background:var(--bg3); border:1px solid var(--border); border-radius:6px; display:flex; align-items:center; justify-content:center; font-size:11px; color:var(--red);">⚠ ${c.name}<br>未生成</div>`
                ).join('')}
              </div>
            </div>
            <div>
              <div style="font-size:11px; color:var(--text-dim); margin-bottom:4px;">故事板图</div>
              <div style="background:var(--bg3); border:1px solid var(--border); border-radius:6px; min-height:60px; overflow:hidden; display:flex; align-items:center; justify-content:center;">
                ${seg.sbImage
                  ? `<img data-zoomable src="data:image/jpeg;base64,${seg.sbImage}" style="width:100%; max-height:120px; border-radius:6px; object-fit:contain; cursor:zoom-in;" />`
                  : `<span style="font-size:11px; color:var(--red);">⚠ 未生成</span>`}
              </div>
            </div>
          </div>
          <div style="display:flex; gap:10px; align-items:center; margin-bottom:8px;">
            ${showGenerateButton ? `
              <button class="btn btn-primary" style="font-size:12px; padding:8px 16px;" data-mv-action="generateSegmentVideo" data-mv-args="${actionArgs([seg.id])}" id="vidGenBtn-${seg.id}" ${seg.vidStatus==='running'?'disabled':''}>
                ${seg.vidStatus === 'error' || seg.vidStatus === 'canceled' ? '↻ 重新生成' : '✦ 生成视频'}
              </button>
            ` : ''}
            ${seg.vidStatus === 'running' && seg.vidTaskId ? `<button class="btn btn-ghost" style="font-size:12px; padding:8px 16px; color:var(--red); border-color:var(--red);" data-mv-action="cancelSegmentVideo" data-mv-args="${actionArgs([seg.id])}">取消任务</button>` : ''}
          </div>
          ${progressHtml}
          ${seg.vidStatus === 'done' && seg.vidFilename ? `
            <details class="card" style="margin-top:0;padding:0;overflow:hidden;">
              <summary style="list-style:none;cursor:pointer;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
                <span style="font-size:12px;font-weight:600;color:var(--text);">原版视频</span>
                <span style="display:flex;gap:8px;align-items:center;">
                  <span class="seg-status-badge done" style="font-size:10px;">已完成</span>
                  <a href="${MVStudioAPI.media.videoFileUrl(seg.vidFilename)}" download="${seg.vidFilename}" class="btn btn-copy" data-mv-click-stop="true">下载</a>
                </span>
              </summary>
              <div style="padding:0 12px 12px;">
                <video controls style="width:100%; border-radius:6px; border:1px solid var(--border);" src="${MVStudioAPI.media.videoFileUrl(seg.vidFilename)}"></video>
              </div>
            </details>
            ${typeof renderVideoRevisionSection === 'function' ? renderVideoRevisionSection(seg) : ''}
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
  if (typeof _kickRevisionProgressBars === 'function') _kickRevisionProgressBars();
  updateExportProjectAvailability();
}

function getExportProjectReadiness() {
  const segments = Array.isArray(state.segments) ? state.segments : [];
  const total = segments.length;
  const done = segments.filter(seg => seg.vidStatus === 'done' && !!seg.vidFilename).length;
  return { ready: total > 0 && done === total, done, total };
}

function updateExportProjectAvailability() {
  const btn = document.getElementById('exportProjectBtn');
  const hint = document.getElementById('exportProjectHint');
  if (!btn && !hint) return;
  const { ready, done, total } = getExportProjectReadiness();
  if (btn) {
    btn.style.display = ready ? '' : 'none';
    btn.disabled = !ready;
  }
  if (hint) {
    hint.style.display = ready ? 'none' : '';
    hint.textContent = total
      ? `全部视频完成后可导出全套（${done}/${total}）`
      : '生成视频后可导出全套';
  }
}

function toggleVidCard(segId) {
  const card = document.getElementById('vidCard-' + segId);
  card.classList.toggle('open');
  card.querySelector('.seg-toggle').textContent = card.classList.contains('open') ? '▲' : '▼';
}

function onEnterStep5() {
  renderVideoSegments();
  if (typeof syncRunningVideoTaskStatuses === 'function') {
    syncRunningVideoTaskStatuses().then(() => resumeVideoTaskPolling(false));
  } else {
    resumeVideoTaskPolling(false);
  }
  if (typeof resumeVideoRevisionPolling === 'function') resumeVideoRevisionPolling();
  // 同步 Suno 音频到 Step 5 参考播放器
  const audioRef = document.getElementById('step5AudioRef');
  const audioEl = document.getElementById('step5Audio');
  if (state.sunoAudioUrl && audioRef && audioEl) {
    // audiopipe.suno.ai has CORS restrictions — convert to CDN URL for direct playback
    let playUrl = state.sunoAudioUrl;
    const m = playUrl.match(/item_id=([a-f0-9-]+)/);
    if (m) playUrl = `https://cdn1.suno.ai/${m[1]}.mp3`;
    audioEl.src = playUrl;
    audioRef.style.display = 'block';
  } else if (audioRef) {
    audioRef.style.display = 'none';
  }
}
