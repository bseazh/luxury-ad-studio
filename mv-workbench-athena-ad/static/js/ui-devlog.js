// ── UI notifications and dev log module ───────────────────────────────────

(function createUiDevlogModule() {
  const entries = [];

  function copyResult(id, btn) {
    const text = document.getElementById(id).textContent;
    navigator.clipboard.writeText(text).then(() => {
      btn.textContent = '✓ 已复制';
      btn.classList.add('copied');
      setTimeout(() => {
        btn.textContent = '复制';
        btn.classList.remove('copied');
      }, 2000);
    });
  }

  function showNotif(msg, type = '') {
    const el = document.getElementById('notif');
    el.textContent = msg;
    el.className = 'notif show' + (type ? ' ' + type : '');
    setTimeout(() => { el.classList.remove('show'); }, 3000);
  }

  function log(level, tag, msg) {
    const now = new Date();
    const time = now.toTimeString().slice(0,8);
    entries.push({time, level, tag, msg: String(msg)});
    const body = document.getElementById('devLogBody');
    if (!body) return;
    const line = document.createElement('div');
    line.className = 'log-line';
    line.innerHTML = `<span class="log-time">${time}</span><span class="log-tag ${level}">[${tag}]</span><span class="log-msg">${String(msg).replace(/</g,'&lt;')}</span>`;
    body.appendChild(line);
    body.scrollTop = body.scrollHeight;
    const dot = document.getElementById('devLogDot');
    if (level === 'err') dot.className = 'err';
    else if (level === 'busy') dot.className = 'busy';
    else if (level === 'ok') dot.className = 'ok';
    document.getElementById('devLogTitle').textContent = `开发日志 · ${tag}: ${String(msg).slice(0,50)}`;
  }

  function toggleLog() {
    document.getElementById('devLog').classList.toggle('expanded');
  }

  function clearLog() {
    document.getElementById('devLogBody').innerHTML = '';
    document.getElementById('devLogDot').className = '';
    document.getElementById('devLogTitle').textContent = '开发日志 · 点击展开';
  }

  window.MVStudio = window.MVStudio || {};
  window.MVStudio.ui = { showNotif, log, toggleLog, clearLog, copyResult, entries };
  window.MVStudio.registerActions?.({ copyResult, toggleLog, clearLog });

  // Keep these tiny utility aliases while older modules still call them directly.
  window.showNotif = showNotif;
  window.log = log;

  const originalCallGemini = window.callGemini;
  if (typeof originalCallGemini === 'function') {
    window.callGemini = async function loggedCallGemini(prompt, sys) {
      log('req', 'Gemini', '→ ' + prompt.slice(0, 80) + '...');
      log('busy', 'Gemini', '请求中...');
      try {
        const result = await originalCallGemini(prompt, sys);
        log('ok', 'Gemini', '← ' + String(result).slice(0, 100));
        return result;
      } catch(e) {
        log('err', 'Gemini', '✗ ' + e.message);
        throw e;
      }
    };
  }

  const originalNanoBanana = window.callNanoBanana;
  if (typeof originalNanoBanana === 'function') {
    window.callNanoBanana = async function loggedCallNanoBanana(prompt, ref, extraImages = []) {
      const refCount = [ref, ...extraImages].filter(Boolean).length;
      log('req', 'NanaBanana', '→ 生图请求，prompt长度=' + prompt.length + (refCount ? `，含${refCount}张参考图` : ''));
      log('busy', 'NanaBanana', '生图中...');
      try {
        const result = await originalNanoBanana(prompt, ref, extraImages);
        log('ok', 'NanaBanana', '← 图片返回，base64长度=' + result.length);
        return result;
      } catch(e) {
        log('err', 'NanaBanana', '✗ ' + e.message);
        throw e;
      }
    };
  }

  const originalGoToStep = window.goToStep;
  if (typeof originalGoToStep === 'function') {
    window.goToStep = function loggedGoToStep(n) {
      log('info', 'Nav', `进入 Step ${n}`);
      return originalGoToStep(n);
    };
  }

  window.addEventListener('load', () => {
    log('ok', 'Init', 'MV Workbench 已加载');
  });
})();
