// ── Shared generation progress helpers ─────────────────────────────────

// ── Video progress bar helpers ──
// totalMs: expected total duration in ms; returns a stop function
function startVidProgress(segId, totalMs, startedAt) {
  const bar   = document.getElementById('vidProgressBar-'   + segId);
  const pct   = document.getElementById('vidProgressPct-'   + segId);
  const label = document.getElementById('vidProgressLabel-' + segId);
  const wrap  = document.getElementById('vidProgress-'      + segId);
  const btn   = document.getElementById('vidGenBtn-'        + segId);

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  if (wrap) wrap.dataset.progressRunId = runId;
  if (wrap)  wrap.classList.add('active');
  if (btn)   btn.disabled = true;

  const startAt = Number.isFinite(startedAt) ? startedAt : Date.now();
  const maxPct  = 95; // never reach 100 until truly done
  let stopped = false;

  function tick() {
    if (stopped) return;
    const elapsed = Date.now() - startAt;
    const raw = (elapsed / totalMs) * maxPct;
    const current = Math.min(raw, maxPct);
    const mins = Math.floor(elapsed / 60000);
    const secs = Math.floor((elapsed % 60000) / 1000);
    const elapsed_str = mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;
    const remain = Math.max(0, totalMs - elapsed);
    const rmins = Math.floor(remain / 60000);
    const rsecs = Math.floor((remain % 60000) / 1000);
    const remain_str = rmins > 0 ? `约剩 ${rmins}分${rsecs}秒` : `约剩 ${rsecs}秒`;

    if (bar)   bar.style.width   = current.toFixed(1) + '%';
    if (pct)   pct.textContent   = Math.floor(current) + '%';
    if (label) label.textContent = current < 5 ? '排队中...' :
                                   current < 15 ? '提交任务...' :
                                   current < 90 ? `生成中 · 已用 ${elapsed_str} · ${remain_str}` :
                                                  '即将完成...';
    setTimeout(tick, 1000);
  }
  tick();

  return function finish(success) {
    stopped = true;
    if (bar)  { bar.style.transition = 'width 0.4s ease'; bar.style.width = success ? '100%' : '0%'; }
    if (pct)  pct.textContent  = success ? '100%' : '—';
    if (label) label.textContent = success ? '完成 ✓' : '失败';
    if (btn)  btn.disabled = false;
    setTimeout(() => {
      if (wrap && wrap.dataset.progressRunId === runId) {
        wrap.classList.remove('active');
        delete wrap.dataset.progressRunId;
      }
    }, success ? 1500 : 500);
  };
}

// Generic progress bar for any generation task
// wrapEl, barEl, pctEl, labelEl are DOM elements; totalMs is expected duration
function startGenProgress(wrapEl, barEl, pctEl, labelEl, totalMs) {
  if (wrapEl) wrapEl.classList.add('active');
  const startAt = Date.now();
  const maxPct = 95;
  let stopped = false;
  function tick() {
    if (stopped) return;
    const elapsed = Date.now() - startAt;
    const current = Math.min((elapsed / totalMs) * maxPct, maxPct);
    const secs = Math.floor(elapsed / 1000);
    const remain = Math.max(0, Math.ceil((totalMs - elapsed) / 1000));
    if (barEl) barEl.style.width = current.toFixed(1) + '%';
    if (pctEl) pctEl.textContent = Math.floor(current) + '%';
    if (labelEl) labelEl.textContent =
      current < 10 ? '准备中...' :
      current < 90 ? `生成中 · 已用 ${secs}秒 · 约剩 ${remain}秒` :
                     '即将完成...';
    setTimeout(tick, 1000);
  }
  tick();
  return function finish(success) {
    stopped = true;
    if (barEl) { barEl.style.transition = 'width 0.4s ease'; barEl.style.width = success ? '100%' : '0%'; }
    if (pctEl) pctEl.textContent = success ? '100%' : '—';
    if (labelEl) labelEl.textContent = success ? '完成 ✓' : '失败';
    setTimeout(() => { if (wrapEl) wrapEl.classList.remove('active'); }, success ? 1500 : 500);
  };
}
