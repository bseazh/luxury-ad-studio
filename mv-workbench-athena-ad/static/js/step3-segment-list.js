// ── Step 3: segment list and field updates ────────────────────────────
function renderSegmentsList() {
  const container = document.getElementById('segmentsList');
  if (!state.segments.length) { container.innerHTML = ''; return; }

  const json = state.storyData || {};
  const overview = json.mvOverview || null;
  const acts = json.acts || [];
  let html = '';

  // ── 总：MV概述卡片 ──────────────────────────────
  if (overview) {
    const fp = overview.songFingerprint || state.songFingerprint || null;
    const fingerprintHtml = fp ? `
        <div><span style="font-size:11px; color:var(--text-dim);">歌曲指纹</span>
          <div style="font-size:12px; color:var(--text-dim); line-height:1.6; margin-top:2px;">
            ${escapeStoryHtml([fp.coreTheme, fp.relationshipType].filter(Boolean).join(' · '))}
            ${Array.isArray(fp.lyricMotifs) && fp.lyricMotifs.length ? `<br>歌词意象：${escapeStoryHtml(fp.lyricMotifs.join('、'))}` : ''}
            ${Array.isArray(fp.visualMotifs) && fp.visualMotifs.length ? `<br>视觉母题：${escapeStoryHtml(fp.visualMotifs.join('、'))}` : ''}
          </div>
        </div>
    ` : '';
    html += `
    <div class="card" style="border-left:3px solid var(--gold); margin-bottom:16px;">
      <div style="display:flex; align-items:center; gap:8px; margin-bottom:10px;">
        <span style="font-size:14px; font-weight:700; color:var(--gold);">✦ MV故事概述</span>
        <span style="font-size:11px; color:var(--text-dim);">共 ${acts.length || '?'} 幕 · ${state.segments.length} 个段落</span>
      </div>
      <div style="display:grid; gap:8px;">
        <div><span style="font-size:11px; color:var(--text-dim);">核心故事</span><div style="font-size:13px; color:var(--text); margin-top:2px;">${overview.logline || '—'}</div></div>
        <div><span style="font-size:11px; color:var(--text-dim);">情感弧线</span><div style="font-size:13px; color:var(--gold); margin-top:2px;">${overview.emotionJourney || '—'}</div></div>
        <div><span style="font-size:11px; color:var(--text-dim);">视觉风格</span><div style="font-size:13px; color:var(--text); margin-top:2px;">${overview.visualStyle || '—'}</div></div>
        ${fingerprintHtml}
        ${json.finalImage ? `<div><span style="font-size:11px; color:var(--text-dim);">收尾定格</span><div style="font-size:13px; color:var(--text-dim); font-style:italic; margin-top:2px;">${json.finalImage}</div></div>` : ''}
      </div>
    </div>`;
  }

  // ── 分：按幕分组渲染段落 ─────────────────────
  // Build act lookup: actIndex → act object
  const actMap = {};
  acts.forEach(a => { actMap[a.actIndex] = a; });

  let lastActIdx = null;
  state.segments.forEach((seg, i) => {
    const emotionColor = { high: 'var(--gold)', mid: 'var(--blue)', low: 'var(--text-muted)' }[seg.emotionLevel] || 'var(--text-muted)';
    const startStr = formatTime(seg.startTime ?? i * 15);
    const endStr   = formatTime(seg.endTime   ?? (i + 1) * 15);

    // Inject act header when act changes
    const actIdx = seg.actIndex;
    if (actIdx != null && actIdx !== lastActIdx && actMap[actIdx]) {
      const act = actMap[actIdx];
      const multiCharNote = act.charDynamics && state.characters.length > 1
        ? `<span style="font-size:11px; color:var(--text-dim); margin-left:8px;">角色：${act.charDynamics}</span>` : '';
      const charsLabel = act.activeChars?.length
        ? `<span style="font-size:11px; background:rgba(232,197,71,0.1); color:var(--gold); border:1px solid rgba(232,197,71,0.3); border-radius:10px; padding:1px 8px;">${act.activeChars.join('、')}</span>` : '';
      html += `
      <div style="margin:18px 0 8px; padding-bottom:8px; border-bottom:1px solid var(--border);">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
          <span style="font-size:13px; font-weight:700; color:var(--text);">${act.actTitle || '第' + actIdx + '幕'}</span>
          ${charsLabel}
          <span style="font-size:11px; color:var(--text-muted); margin-left:auto;">${act.segmentRange || ''}</span>
        </div>
        ${act.actTheme ? `<div style="font-size:12px; color:var(--text-dim); line-height:1.6;">${act.actTheme}</div>` : ''}
        ${multiCharNote ? `<div style="font-size:11px; color:var(--text-dim); margin-top:3px; line-height:1.5;">${act.charDynamics}</div>` : ''}
      </div>`;
      lastActIdx = actIdx;
    }

    // segment card — simplified: lyrics, editable storyBeat, beats, actions
    html += `
    <div class="seg-card" id="segCard-${seg.id}">
      <div class="seg-card-header" data-mv-action="toggleSegCard" data-mv-args="${actionArgs([seg.id])}">
        <div class="seg-num" id="segNum-${seg.id}">${i + 1}</div>
        <div style="display:flex; flex-direction:column; flex:1; min-width:0; gap:2px;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:12px; font-weight:600; color:var(--gold); font-variant-numeric:tabular-nums; white-space:nowrap;">${startStr} – ${endStr}</span>
            <input class="seg-label-input" value="${seg.label}" data-mv-input-action="updateSegmentLabel" data-mv-args="${actionArgs([seg.id])}" data-mv-click-stop="true" style="flex:1; min-width:0;" />
          </div>
          <div style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:400px;">${seg.storyBeat || (seg.lyrics ? seg.lyrics.split('\n')[0] : '—')}</div>
        </div>
        <span style="font-size:10px; color:${emotionColor}; white-space:nowrap; margin-right:4px;">${{high:'高潮',mid:'中段',low:'低谷'}[seg.emotionLevel]||''}</span>
        <span class="seg-toggle">▼</span>
      </div>
      <div class="seg-card-body">
        <div style="margin-bottom:10px;">
          <div style="font-size:11px; color:var(--text-dim); margin-bottom:4px;">歌词（${seg.duration || getSegmentSeconds()}秒）</div>
          <div style="font-size:12px; color:var(--text-muted); white-space:pre-wrap; line-height:1.6; padding:6px 8px; background:var(--bg3); border-radius:6px; max-height:80px; overflow-y:auto;">${escapeStoryHtml(seg.lyrics || '（纯音乐）')}</div>
        </div>
        <div style="margin-bottom:10px;">
          <div style="font-size:11px; color:var(--text-dim); margin-bottom:4px;">本段剧情（可直接编辑）</div>
          <textarea rows="2" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text);resize:vertical;box-sizing:border-box;" data-mv-input-action="updateSegmentStoryField" data-mv-args="${actionArgs([seg.id, 'storyBeat'])}" placeholder="简单写这一段发生什么">${escapeStoryHtml(seg.storyBeat || '')}</textarea>
        </div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;">
          <button class="btn btn-primary" style="font-size:12px;padding:7px 14px;" data-mv-action="refineSegmentStoryAndBeats" data-mv-args="${actionArgs([seg.id])}">润色剧情并生成节拍</button>
          <div id="storyRewriteLoading-${seg.id}" style="display:none;"><div class="loading"><div class="spinner"></div>生成中...</div></div>
        </div>
        ${seg.beats.length ? `
        <div style="margin-bottom:10px;">
          <div style="font-size:11px; color:var(--text-dim); margin-bottom:6px;">节拍脚本</div>
          <ul class="beat-list" style="margin:0;">
            ${seg.beats.map((b, j) => `<li class="beat-item"><div class="beat-num">${j+1}</div><div class="beat-text">${b}</div></li>`).join('')}
          </ul>
        </div>` : ''}
        <details style="margin-top:4px;">
          <summary style="cursor:pointer;font-size:11px;color:var(--text-muted);">高级细节</summary>
          <div style="padding-top:8px;display:grid;gap:8px;font-size:12px;color:var(--text-dim);">
            ${seg.sceneName ? `<div>场景：${escapeStoryHtml(seg.sceneName)}${seg.scenePurpose ? ' · ' + escapeStoryHtml(seg.scenePurpose) : ''}</div>` : ''}
            ${seg.continuityIn ? `<div>入场：${escapeStoryHtml(seg.continuityIn)}</div>` : ''}
            ${seg.continuityOut ? `<div>出场：${escapeStoryHtml(seg.continuityOut)}</div>` : ''}
            ${seg.coreConflict ? `<div>冲突：${escapeStoryHtml(seg.coreConflict)}</div>` : ''}
            ${seg.environmentChange ? `<div>环境变化：${escapeStoryHtml(seg.environmentChange)}</div>` : ''}
            ${seg.sceneActionType ? `<div>动作类型：${escapeStoryHtml(seg.sceneActionType)}</div>` : ''}
            ${seg.avoidRepeating ? `<div>避免重复：${escapeStoryHtml(seg.avoidRepeating)}</div>` : ''}
            <div style="margin-top:4px;">
              <textarea rows="2" style="width:100%;font-size:12px;padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text);resize:vertical;box-sizing:border-box;" data-mv-input-action="updateSegmentLyrics" data-mv-args="${actionArgs([seg.id])}" placeholder="编辑歌词">${escapeStoryHtml(seg.lyrics || '')}</textarea>
            </div>
          </div>
        </details>
      </div>
    </div>`;
  });

  container.innerHTML = html;
}


function toggleSegCard(segId) {
  const card = document.getElementById('segCard-' + segId);
  card.classList.toggle('open');
  const toggle = card.querySelector('.seg-toggle');
  toggle.textContent = card.classList.contains('open') ? '▲' : '▼';
}

function updateSegmentLabel(segId, val) {
  const seg = state.segments.find(s => s.id === segId);
  if (seg) seg.label = val;
  scheduleAutoSave('段落标题已修改');
}

function updateSegmentDuration(segId, val) {
  const seg = state.segments.find(s => s.id === segId);
  if (seg) {
    const maxDuration = isKieVideoProvider() ? 10 : 15;
    seg.duration = Math.min(maxDuration, Math.max(4, parseInt(val) || getSegmentSeconds()));
    seg.vidDuration = seg.duration;
  }
  scheduleAutoSave('段落时长已修改');
}

function updateSegmentLyrics(segId, val) {
  const seg = state.segments.find(s => s.id === segId);
  if (seg) seg.lyrics = val;
  scheduleAutoSave('段落歌词已修改');
}

function updateSegmentStoryField(segId, key, val) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return;
  seg[key] = val;
  if (['storyBeat', 'lyricHook', 'visualTranslation', 'sceneActionType', 'newInformation', 'propOrEnvironmentUse', 'avoidRepeating', 'continuityIn', 'continuityOut'].includes(key)) {
    seg.sbStale = true;
  }
  scheduleAutoSave('段落剧情已修改');
}
