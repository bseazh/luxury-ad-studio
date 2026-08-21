// ── Step 5: video revision (修改版) ───────────────────────────────────
const _activeRevisionPolls = new Set();
const _revisionProgressTimers = new Map();

function _revEscapeHtml(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function toggleVideoRevisionPanel(segId) {
  const panel = document.getElementById('vidRevPanel-' + segId);
  if (!panel) return;
  const isOpen = panel.style.display !== 'none';
  panel.style.display = isOpen ? 'none' : 'block';
  if (!isOpen) {
    const ta = panel.querySelector('textarea');
    if (ta) ta.focus();
  }
}

function _startRevisionProgress(revId, createdAt) {
  _stopRevisionProgress(revId);
  const totalMs = 20 * 60 * 1000;
  function tick() {
    const bar = document.getElementById('revBar-' + revId);
    const pctEl = document.getElementById('revPct-' + revId);
    const labelEl = document.getElementById('revLabel-' + revId);
    if (!bar) return;
    const elapsed = Date.now() - createdAt;
    const pct = Math.min(95, (elapsed / totalMs) * 95);
    const mins = Math.floor(elapsed / 60000);
    const secs = Math.floor((elapsed % 60000) / 1000);
    const elapsedStr = mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
    bar.style.width = pct.toFixed(1) + '%';
    if (pctEl) pctEl.textContent = Math.floor(pct) + '%';
    if (labelEl) labelEl.textContent = pct < 5 ? '排队中...' :
      pct < 15 ? '提交任务...' :
      `生成中 · 已用 ${elapsedStr}`;
  }
  tick();
  const id = setInterval(tick, 1000);
  _revisionProgressTimers.set(revId, id);
}

function _stopRevisionProgress(revId, success) {
  const id = _revisionProgressTimers.get(revId);
  if (id) { clearInterval(id); _revisionProgressTimers.delete(revId); }
  const bar = document.getElementById('revBar-' + revId);
  const pctEl = document.getElementById('revPct-' + revId);
  const labelEl = document.getElementById('revLabel-' + revId);
  if (bar) { bar.style.transition = 'width 0.4s ease'; bar.style.width = success ? '100%' : '0%'; }
  if (pctEl) pctEl.textContent = success ? '100%' : '—';
  if (labelEl) labelEl.textContent = success ? '完成 ✓' : (success === false ? '失败' : '');
}

function renderVideoRevisionSection(seg) {
  if (seg.vidStatus !== 'done' || !seg.vidFilename) return '';
  const revisions = seg.videoRevisions || [];
  const revisionListHtml = revisions.map((rev, i) => {
    const statusClass = { idle: 'idle', running: 'running', done: 'done', error: 'error' }[rev.status] || 'idle';
    const statusText = { idle: '未提交', running: '生成中', done: '已完成', error: '失败' }[rev.status] || '未提交';
    const videoHtml = rev.status === 'done' && rev.filename
      ? `<video controls style="width:100%;border-radius:6px;border:1px solid var(--border);margin-top:8px;" src="${MVStudioAPI.media.videoFileUrl(rev.filename)}"></video>`
      : '';
    const errorHtml = rev.status === 'error' && rev.error
      ? `<div style="font-size:11px;color:var(--red);margin-top:4px;">${rev.error}</div>`
      : '';
    const progressHtml = rev.status === 'running' ? `
      <div class="vid-progress-wrap active" style="margin-top:6px;">
        <div class="vid-progress-meta">
          <span id="revLabel-${rev.id}">排队中...</span>
          <span class="vid-progress-pct" id="revPct-${rev.id}">0%</span>
        </div>
        <div class="vid-progress-track">
          <div class="vid-progress-bar" id="revBar-${rev.id}" style="width:2%;"></div>
        </div>
      </div>` : '';
    const downloadHtml = rev.status === 'done' && rev.filename
      ? `<a href="${MVStudioAPI.media.videoFileUrl(rev.filename)}" download="${rev.filename}" class="btn btn-copy" data-mv-click-stop="true" style="font-size:11px;">下载</a>`
      : '';
    const openAttr = rev.status === 'running' ? ' open' : '';
    return `<details class="card" style="margin-top:8px;padding:0;overflow:hidden;"${openAttr}>
      <summary style="list-style:none;cursor:pointer;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <span style="font-size:12px;font-weight:600;">修改版 ${i + 1}</span>
        <span style="display:flex;gap:8px;align-items:center;">
          <span class="seg-status-badge ${statusClass}" style="font-size:10px;">${statusText}</span>
          ${downloadHtml}
        </span>
      </summary>
      <div style="padding:0 12px 12px;">
        <div style="font-size:11px;color:var(--text-dim);line-height:1.5;">修改意见：${_revEscapeHtml(rev.note || '')}</div>
        ${progressHtml}
        ${errorHtml}
        ${videoHtml}
      </div>
    </details>`;
  }).join('');

  // Progress timers are started externally after DOM is set (see _kickRevisionProgressBars)

  return `
    <div style="margin-top:10px;">
      <button class="btn btn-ghost" style="font-size:12px;padding:6px 14px;" data-mv-action="toggleVideoRevisionPanel" data-mv-args="${actionArgs([seg.id])}">修改视频</button>
      <div id="vidRevPanel-${seg.id}" style="display:none;margin-top:8px;">
        <textarea id="vidRevNote-${seg.id}" rows="2" placeholder="描述你想修改的内容，例如：角色动作更夸张、镜头推近、背景换成夜晚..." style="width:100%;font-size:12px;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text);resize:vertical;"></textarea>
        <div style="display:flex;gap:8px;margin-top:6px;align-items:center;justify-content:flex-end;">
          <span id="vidRevStatus-${seg.id}" style="font-size:11px;color:var(--text-dim);"></span>
          <button class="btn btn-primary" style="font-size:12px;padding:7px 14px;" data-mv-action="submitVideoRevision" data-mv-args="${actionArgs([seg.id])}" id="vidRevSubmitBtn-${seg.id}">修改视频</button>
        </div>
      </div>
      ${revisionListHtml}
    </div>
  `;
}

async function submitVideoRevision(segId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg || seg.vidStatus !== 'done' || !seg.vidFilename) {
    showNotif('请先完成原视频生成', 'error');
    return;
  }
  const noteEl = document.getElementById('vidRevNote-' + segId);
  const note = (noteEl?.value || '').trim();
  if (!note) {
    showNotif('请填写修改意见', 'error');
    return;
  }

  const segCharIds = seg.charIds || [seg.charId];
  const chars = segCharIds.map(id => state.characters.find(c => c.id === id)).filter(Boolean);
  if (!chars.length) chars.push(state.characters[0]);
  const primaryChar = chars[0];
  if (!primaryChar?.generatedImage) { showNotif('缺少角色形象图', 'error'); return; }
  if (!seg.sbImage) { showNotif('缺少故事板图', 'error'); return; }

  const envRef = getSegmentEnvironmentRef(seg);

  const revision = {
    id: 'rev_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    note,
    prompt: seg.videoPrompt || '',
    taskId: null,
    status: 'running',
    filename: null,
    createdAt: Date.now(),
    error: null
  };
  if (!seg.videoRevisions) seg.videoRevisions = [];
  seg.videoRevisions.push(revision);
  renderVideoSegments();

  const statusEl = document.getElementById('vidRevStatus-' + segId);
  if (statusEl) statusEl.textContent = '提交中...';

  try {
    const payload = {
      segmentId: seg.id,
      segmentLabel: seg.label,
      videoFilename: seg.vidFilename,
      originalPrompt: seg.videoPrompt || '',
      revisionNote: note,
      storyboardBase64: seg.sbImage,
      storyboardMime: 'image/jpeg',
      characterBase64: primaryChar.generatedImage,
      characterMime: 'image/jpeg',
      ratio: '16:9'
    };
    if (envRef?.image) {
      payload.environmentBase64 = envRef.image;
      payload.environmentMime = 'image/jpeg';
    }

    const data = await MVStudioAPI.video.revise(payload);
    revision.taskId = data.task_id;
    log('ok', 'Video', `${seg.label} 修改版已提交 task_id=${data.task_id}`);
    if (statusEl) statusEl.textContent = '已提交，轮询中...';
    if (noteEl) noteEl.value = '';
    await persistProjectNow(`${seg.label} 视频修改版已提交`);
    pollVideoRevision(seg, revision);
  } catch (e) {
    revision.status = 'error';
    revision.error = e.message;
    _stopRevisionProgress(revision.id, false);
    log('err', 'Video', `${seg.label} 修改版提交失败：${e.message}`);
    showNotif(`修改版提交失败：${e.message}`, 'error');
    if (statusEl) statusEl.textContent = '';
    renderVideoSegments();
    await persistProjectNow(`${seg.label} 视频修改版失败`);
  }
}

async function pollVideoRevision(seg, revision) {
  if (!revision.taskId) return;
  const pollKey = `${seg.id}:${revision.id}`;
  if (_activeRevisionPolls.has(pollKey)) return;
  _activeRevisionPolls.add(pollKey);

  try {
    for (let i = 0; i < 240; i++) {
      await new Promise(r => setTimeout(r, 5000));
      if (revision.status === 'canceled') return;
      try {
        const data = await MVStudioAPI.video.status(revision.taskId);
        log('info', 'Video', `${seg.label} 修改版轮询 ${i + 1}: ${data.status}`);

        if (data.status === 'SUCCEEDED' && data.filename) {
          revision.status = 'done';
          revision.filename = data.filename;
          _stopRevisionProgress(revision.id, true);
          renderVideoSegments();
          showNotif(`${seg.label} 修改版视频完成！`, 'success');
          await persistProjectNow(`${seg.label} 视频修改版完成`);
          return;
        }
        if (data.status === 'FAILED') {
          revision.status = 'error';
          revision.error = data.error || '任务失败';
          _stopRevisionProgress(revision.id, false);
          renderVideoSegments();
          await persistProjectNow(`${seg.label} 视频修改版失败`);
          return;
        }
        if (data.status === 'CANCELED') {
          revision.status = 'canceled';
          _stopRevisionProgress(revision.id, false);
          renderVideoSegments();
          return;
        }
      } catch (e) {
        log('warn', 'Video', `修改版轮询出错：${e.message}`);
      }
    }
    revision.status = 'running';
    revision.error = '仍在 KIE 排队/生成中，请稍后点击刷新或重新进入页面继续轮询';
    _stopRevisionProgress(revision.id, false);
    renderVideoSegments();
    await persistProjectNow(`${seg.label} 视频修改版仍在生成`);
  } finally {
    _activeRevisionPolls.delete(pollKey);
  }
}

function resumeVideoRevisionPolling() {
  for (const seg of state.segments) {
    if (!seg.videoRevisions) continue;
    for (const rev of seg.videoRevisions) {
      if (rev.status === 'running' && rev.taskId) {
        pollVideoRevision(seg, rev);
      }
    }
  }
}

function _kickRevisionProgressBars() {
  for (const seg of state.segments) {
    if (!seg.videoRevisions) continue;
    for (const rev of seg.videoRevisions) {
      if (rev.status === 'running' && rev.createdAt) {
        _startRevisionProgress(rev.id, rev.createdAt);
      }
    }
  }
}
