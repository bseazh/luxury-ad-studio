// ── Step 4: storyboard list and segment character selection ─────────────

function renderStoryboardSegments() {
  const container = document.getElementById('sbSegmentsList');
  if (!state.segments.length) {
    container.innerHTML = '<div class="card" style="color:var(--text-muted); text-align:center; padding:24px;">请先在第2步生成故事与场景方案</div>';
    return;
  }
  container.innerHTML = state.segments.map((seg, i) => {
    const segCharIds = seg.charIds || [seg.charId];
    const charChips = state.characters.map(c => {
      const selected = segCharIds.includes(c.id);
      const thumb = c.generatedImage
        ? `<img src="data:image/jpeg;base64,${c.generatedImage}" style="width:18px;height:18px;border-radius:50%;object-fit:cover;">`
        : `<span style="width:18px;height:18px;border-radius:50%;background:var(--bg);display:inline-flex;align-items:center;justify-content:center;font-size:9px;">${(c.name||'?')[0]}</span>`;
      return `<span class="char-chip${selected ? ' selected' : ''}" title="${selected ? '点击取消出场' : '点击加入本段'}" data-mv-action="toggleSegmentChar" data-mv-stop="true" data-mv-args="${actionArgs([seg.id, c.id])}">${thumb}${c.name || '角色'}</span>`;
    }).join('');
    const startStr = formatTime(seg.startTime ?? i * 15);
    const endStr = formatTime(seg.endTime ?? (i + 1) * 15);
    const lyricsPreview = (seg.lyrics || '').split('\n').slice(0, 2).join(' / ') || '—';
    const sbStatus = seg.sbStatus || (seg.sbImage ? 'done' : 'idle');
    const sbBusy = sbStatus === 'queued' || sbStatus === 'running';
    const sbStatusText = {
      idle: seg.sbImage ? '已生成' : '未生成',
      queued: '排队中',
      running: '生成中',
      done: '已生成',
      error: '失败',
      interrupted: '已中断，请重新生成'
    }[sbStatus] || '未生成';
    const sbStatusClass = {
      idle: seg.sbImage ? 'done' : 'idle',
      queued: 'running',
      running: 'running',
      done: 'done',
      error: 'error',
      interrupted: 'error'
    }[sbStatus] || 'idle';
    const progressHtml = sbBusy ? `
            <div id="sbLoading-${seg.id}" style="display:block; flex:1; min-width:180px;">
              <div class="vid-progress-meta">
                <span id="sbProgressLabel-${seg.id}">${sbStatus === 'queued' ? '等待生成...' : '准备中...'}</span>
                <span class="vid-progress-pct" id="sbProgressPct-${seg.id}">0%</span>
              </div>
              <div class="vid-progress-track">
                <div class="vid-progress-bar" id="sbProgressBar-${seg.id}" style="width:${sbStatus === 'queued' ? '0' : '2'}%;"></div>
              </div>
            </div>
    ` : '';
    return `
      <div class="seg-card${i === 0 || seg.sbImage || sbBusy ? ' open' : ''}" id="sbCard-${seg.id}">
        <div class="seg-card-header" data-mv-action="toggleSbCard" data-mv-args="${actionArgs([seg.id])}">
          <div class="seg-num${seg.sbImage ? ' done' : ''}">${seg.sbImage ? '✓' : (i + 1)}</div>
          <div style="display:flex; flex-direction:column; flex:1; min-width:0; gap:2px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:12px; font-weight:600; color:var(--gold); white-space:nowrap;">${startStr} – ${endStr}</span>
              <span style="font-size:13px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${seg.label}</span>
              ${seg.sbStale ? `<span style="font-size:10px; color:var(--gold); background:rgba(232,197,71,0.12); border:1px solid var(--gold-dim); border-radius:8px; padding:1px 7px; white-space:nowrap;">⚠ 角色已更新，建议重新生成</span>` : ''}
            </div>
            <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
              ${(seg.charIds || [seg.charId]).map(cid => {
                const c = state.characters.find(x => x.id === cid);
                if (!c) return '';
                return c.generatedImage
                  ? `<img src="data:image/jpeg;base64,${c.generatedImage}" title="${c.name}" style="width:16px;height:16px;border-radius:50%;object-fit:cover;border:1px solid var(--gold);">`
                  : `<span title="${c.name}" style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:var(--bg3);border:1px solid var(--border);font-size:9px;color:var(--gold);">${(c.name||'?')[0]}</span>`;
              }).join('')}
              <span style="font-size:11px; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${lyricsPreview}</span>
            </div>
          </div>
          <span class="seg-status-badge ${sbStatusClass}">${sbStatusText}</span>
          <span class="seg-toggle">▲</span>
        </div>
        <div class="seg-card-body">
          <div style="margin-bottom:12px; padding:8px 10px; background:var(--bg); border-radius:6px; border:1px solid var(--border);">
            <div style="font-size:11px; color:var(--gold); margin-bottom:4px;">这15秒的歌词</div>
            <div style="font-size:12px; color:var(--text-dim); white-space:pre-wrap; max-height:80px; overflow-y:auto;">${seg.lyrics || '（纯音乐段落）'}</div>
          </div>
          ${(seg.continuityIn || seg.continuityOut || seg.transitionFromPrev || seg.transitionToNext) ? `
            <div style="margin-bottom:12px; padding:8px 10px; background:rgba(232,197,71,0.05); border:1px solid rgba(232,197,71,0.25); border-radius:6px;">
              <div style="font-size:11px; color:var(--gold); margin-bottom:4px;">连续性钩子</div>
              <div style="font-size:12px; color:var(--text-dim); line-height:1.6;">
                ${seg.transitionFromPrev ? `承接：${seg.transitionFromPrev}<br>` : ''}
                ${seg.continuityIn ? `入场：${seg.continuityIn}<br>` : ''}
                ${seg.continuityOut ? `出场：${seg.continuityOut}<br>` : ''}
                ${seg.transitionToNext ? `留给下一段：${seg.transitionToNext}` : ''}
              </div>
            </div>
          ` : ''}
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:12px;">
            <span style="font-size:12px; color:var(--text-dim); white-space:nowrap;">出场角色：</span>
            ${charChips}
            <span style="font-size:12px; color:var(--text-dim); white-space:nowrap; margin-left:8px;">环境参考：</span>
            ${typeof renderSegmentEnvironmentChipHtml === 'function' ? renderSegmentEnvironmentChipHtml(seg, { allowGenerate: true }) : ''}
          </div>
          <div style="font-size:11px; color:var(--text-muted); margin:-6px 0 12px;">点击角色标签可调整本段故事板参考哪些角色。</div>
          <div style="display:flex; gap:10px; align-items:center; margin-bottom:12px;">
            ${seg.sbImage && sbStatus === 'done' ? '' : `<button class="btn btn-primary" style="font-size:12px; padding:8px 16px;" data-mv-action="generateSegmentStoryboard" data-mv-args="${actionArgs([seg.id])}" id="sbGenBtn-${seg.id}" ${sbBusy ? 'disabled' : ''}>
              ${sbStatus === 'error' || sbStatus === 'interrupted' ? '↻ 重新生成' : '✦ 生成故事板'}
            </button>`}
            ${progressHtml}
          </div>
          ${seg.sbImage ? `
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <span style="font-size:12px; color:var(--text-dim);">故事板图</span>
                <div style="display:flex; gap:8px;">
                  <button class="btn btn-copy" data-mv-action="toggleStoryboardRevisionPanel" data-mv-args="${actionArgs([seg.id])}">修改</button>
                  <button class="btn btn-copy" data-mv-action="downloadSegSbImage" data-mv-args="${actionArgs([seg.id])}">下载</button>
                </div>
              </div>
              <img data-zoomable src="data:image/jpeg;base64,${seg.sbImage}" style="width:100%; max-height:200px; border-radius:6px; border:1px solid var(--border); object-fit:contain; cursor:zoom-in;" />
              <div id="sbRevisionPanel-${seg.id}" style="display:none; margin-top:10px; padding:10px; background:var(--bg); border:1px solid var(--border); border-radius:8px;">
                <div style="font-size:12px; color:var(--gold); font-weight:600; margin-bottom:6px;">修改故事板</div>
                <textarea id="sbRevisionNote-${seg.id}" rows="3" style="min-height:70px;" placeholder="用大白话说哪里不满意：比如第3格动作太弱、镜头不够燃、角色不像参考图、最后一格没有高潮感..."></textarea>
                <div style="display:flex; gap:8px; align-items:center; margin-top:8px;">
                  <button class="btn btn-primary" style="font-size:12px; padding:7px 14px;" data-mv-action="generateStoryboardRevision" data-mv-args="${actionArgs([seg.id])}">生成修改版</button>
                  <div id="sbRevisionLoading-${seg.id}" style="display:none;"><div class="loading"><div class="spinner"></div>修改中...</div></div>
                </div>
	                <div id="sbRevisionList-${seg.id}" style="margin-top:12px;">${renderStoryboardRevisionListHtml(seg)}</div>
	              </div>
              <div style="margin-top:10px; font-size:11px; color:var(--text-muted);">
                生成提示词已保存到右上角 Prompt 库，默认不在制作页面展示。
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function toggleSbCard(segId) {
  const card = document.getElementById('sbCard-' + segId);
  card.classList.toggle('open');
  card.querySelector('.seg-toggle').textContent = card.classList.contains('open') ? '▲' : '▼';
}

function updateSegmentCharId(segId, charId) {
  const seg = state.segments.find(s => s.id === segId);
  if (seg) { seg.charId = charId; seg.charIds = [charId]; seg.sbStale = true; scheduleAutoSave('故事板出场角色已修改'); }
}

function toggleSegmentChar(segId, charId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return;
  if (!seg.charIds) seg.charIds = [seg.charId || state.characters[0]?.id];
  const idx = seg.charIds.indexOf(charId);
  if (idx >= 0) {
    if (seg.charIds.length > 1) seg.charIds.splice(idx, 1);
  } else {
    seg.charIds.push(charId);
  }
  seg.charId = seg.charIds[0]; // keep charId in sync for backward compat
  seg.sbStale = true;
  renderStoryboardSegments();
  scheduleAutoSave('故事板出场角色已修改');
}

function updateStoryboardPrompt(segId, val) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return;
  seg.sbPrompt = val;
  seg.sbPromptEdited = true;
  scheduleAutoSave('故事板提示词已修改');
}
