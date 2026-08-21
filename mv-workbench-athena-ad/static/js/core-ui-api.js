// ── Init ──
window.onload = async () => {
  // API keys live only in local config.json; frontend only checks readiness.
  try {
    const cfg = await MVStudioAPI.config.get();
    log('ok', 'Config', `Gemini=${cfg.gemini_key_set ? '已配置' : '未配置'} · Suno=${cfg.suno_key_set ? '已配置' : '未配置'} · 百炼=${cfg.bailian_key_set ? '已配置' : '未配置'} · KIE=${cfg.kie_key_set ? '已配置' : '未配置'}`);
  } catch(e) {}
  await loadActiveProject();
  window.addEventListener('beforeunload', flushProjectBeforeUnload);
  document.addEventListener('click', (e) => {
    const projectPanel = document.getElementById('projectPanel');
    if (projectPanel && !projectPanel.contains(e.target) && !e.target.closest('.project-chip')) {
      projectPanel.classList.remove('open');
    }
  });
};

// ── Step Navigation ──
function stepTabClick(n) {
  // Only allow navigating to already-visited steps
  const maxStep = state.maxVisitedStep || state.currentStep || 1;
  if (n <= maxStep) goToStep(n);
}

function goToStep(n) {
  n = Math.max(1, Math.min(5, n));
  if (n >= 3 && typeof requireStoryCompleteForNext === 'function' && !requireStoryCompleteForNext(n)) return;
  if (n >= 4 && typeof requireCharactersCompleteForNext === 'function' && !requireCharactersCompleteForNext(n)) return;
  if (n >= 5 && typeof requireStoryboardsCompleteForNext === 'function' && !requireStoryboardsCompleteForNext(n)) return;
  document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('active'));
  for (let i = 1; i <= 5; i++) {
    document.getElementById(`si-${i}`)?.classList.remove('active', 'done');
    document.getElementById(`sd-${i}`)?.classList.remove('active', 'done');
    const dot = document.getElementById(`sd-${i}`);
    if (dot) dot.textContent = i;
    if (i < 5) document.getElementById(`sl-${i}`)?.classList.remove('done');
  }

  const maxStep = Math.max(state.maxVisitedStep || 1, n);
  state.maxVisitedStep = maxStep;

  // Mark visited steps as done, except the current active one
  for (let i = 1; i <= maxStep; i++) {
    if (i === n) continue;
    document.getElementById(`si-${i}`).classList.add('done');
    document.getElementById(`si-${i}`).classList.remove('active');
    document.getElementById(`sd-${i}`).classList.add('done');
    document.getElementById(`sd-${i}`).classList.remove('active');
    document.getElementById(`sd-${i}`).textContent = '✓';
    if (i < 5) document.getElementById(`sl-${i}`).classList.add('done');
  }
  // Current step
  document.getElementById(`si-${n}`).classList.add('active');
  document.getElementById(`si-${n}`).classList.remove('done');
  document.getElementById(`sd-${n}`).classList.add('active');
  document.getElementById(`sd-${n}`).classList.remove('done');
  document.getElementById(`sd-${n}`).textContent = n;

  state.currentStep = n;
  scheduleAutoSave('步骤已更新');
  document.getElementById(`step-${n}`).classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });

  if (n === 2) {
    populateStep3Ref();
    if (typeof renderScenePackSummary === 'function') renderScenePackSummary();
    const themeEl = document.getElementById('storyThemeInput');
    if (themeEl && state.storyTheme) themeEl.value = state.storyTheme;
    if (state.storyTheme || state.selectedStorySpineId || (state.segments && state.segments.length)) {
      if (typeof showStoryGenerateArea === 'function') showStoryGenerateArea();
    }
    if (state.storySpineOptions && state.storySpineOptions.length) {
      if (typeof renderStorySpineOptions === 'function') renderStorySpineOptions();
    }
    if (typeof updateStoryGateUi === 'function') updateStoryGateUi();
  }
  if (n === 3) onEnterStep2();
  if (n === 4) onEnterStep4();
  if (n === 5) onEnterStep5();
}

// ── Tab Switch ──
function switchTab(group, tab, el) {
  document.querySelectorAll(`#step-3 .tab`).forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  document.querySelectorAll(`#step-3 .tab-panel`).forEach(p => p.classList.remove('active'));
  document.getElementById(`${group}-${tab}`).classList.add('active');
  state.charMode = tab;
}

// ── Style Selection ──
function selectStyle(group, val, el) {
  el.closest('.style-options').querySelectorAll('.style-card').forEach(c => c.classList.remove('selected'));
  el.classList.add('selected');
  if (group === 'mv') {
    state.mvStyle = val;
    const concept = MV_CONCEPT_MAP[val];
    if (concept?.mvType) {
      state.globalMvType = concept.mvType;
      const labelEl = document.getElementById('vidStyleLabel');
      if (labelEl && MV_TYPE_MAP[concept.mvType]) labelEl.textContent = MV_TYPE_MAP[concept.mvType].label;
      document.querySelectorAll('#step-4 .style-options .style-card').forEach(card => {
        const args = JSON.parse(card.dataset.mvArgs || '[]');
        card.classList.toggle('selected', args[0] === concept.mvType);
      });
    }
  }
  scheduleAutoSave('MV 方案已修改');
}

function selectMvType(val, el) {
  el.closest('.style-options').querySelectorAll('.style-card').forEach(c => c.classList.remove('selected'));
  el.classList.add('selected');
  state.globalMvType = val;
  // Sync the read-only label in Step 5
  const labelEl = document.getElementById('vidStyleLabel');
  if (labelEl && MV_TYPE_MAP[val]) labelEl.textContent = MV_TYPE_MAP[val].label;
  scheduleAutoSave('全局视频风格已修改');
}

function syncGlobalArtStyleSelection(val = state.globalArtStyle || 'anime') {
  document.querySelectorAll('#globalArtStyleOptions .style-card').forEach(card => {
    const args = JSON.parse(card.dataset.mvArgs || '[]');
    card.classList.toggle('selected', args[0] === val);
  });
  document.querySelectorAll('#charArtStyleOptions .art-style-card').forEach(card => {
    const args = JSON.parse(card.dataset.mvArgs || '[]');
    card.classList.toggle('selected', args[0] === val);
  });
}

function selectGlobalArtStyle(val) {
  state.globalArtStyle = val || 'anime';
  state.characters.forEach(c => { c.artStyle = state.globalArtStyle; });
  invalidateCharacterConfirmation?.();
  (state.scenePack || []).forEach(scene => {
    if (scene.envImage) scene.envStale = true;
  });
  state.segments.forEach(seg => {
    if (seg.sbImage) seg.sbStale = true;
  });
  syncGlobalArtStyleSelection(state.globalArtStyle);
  scheduleAutoSave('全局画风已修改');
}

function selectCharStyle(val, el) {
  document.getElementById('charStyleOptions').querySelectorAll('.style-card').forEach(c => c.classList.remove('selected'));
  el.classList.add('selected');
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (char) char.style = val;
  scheduleAutoSave('角色板类型已修改');
}

function selectCharArtStyle(val, el) {
  selectGlobalArtStyle(val, el);
}

// ── File Upload ──
function handleDragOver(e) {
  e.preventDefault();
  e.currentTarget.classList.add('drag-over');
}
function handleDragLeave(e) {
  e.currentTarget.classList.remove('drag-over');
}
function handleDrop(e, group) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) processImageFile(file, group);
}
function handleFileSelect(e, group) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (!char) return;
  if (!char.refImages) char.refImages = char.imageData ? [char.imageData] : [];
  const remaining = 4 - char.refImages.length;
  if (remaining <= 0) { showNotif('最多上传 4 张参考图', 'error'); return; }
  const toProcess = files.slice(0, remaining);
  let loaded = 0;
  toProcess.forEach(file => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      char.refImages.push(ev.target.result);
      char.imageData = char.refImages[0];
      loaded++;
      if (loaded === toProcess.length) {
        renderCharRefPreview(char);
        invalidateCharacterConfirmation?.();
        scheduleAutoSave('角色参考图已上传');
      }
    };
    reader.readAsDataURL(file);
  });
  if (files.length > remaining) showNotif(`已达上限，仅添加了 ${remaining} 张`, 'info');
}

function renderCharRefPreview(char) {
  const preview = document.getElementById('charPreview');
  if (!char.refImages || !char.refImages.length) {
    preview.innerHTML = '';
    return;
  }
  preview.innerHTML = `<div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">` +
    char.refImages.map((src, i) => `
      <div style="position:relative;">
        <img data-zoomable src="${src}" alt="ref ${i+1}" style="width:64px; height:64px; object-fit:cover; border-radius:6px; border:1px solid var(--border); cursor:zoom-in;" />
        <button style="position:absolute; top:-4px; right:-4px; width:16px; height:16px; border-radius:50%; background:var(--red); color:#fff; border:none; font-size:10px; cursor:pointer; line-height:16px; padding:0;" data-mv-action="removeCharRefImage" data-mv-args="${actionArgs([i])}">×</button>
      </div>`).join('') +
    (char.refImages.length < 4 ? `<div style="width:64px; height:64px; border-radius:6px; border:1px dashed var(--border); display:flex; align-items:center; justify-content:center; cursor:pointer; color:var(--text-muted); font-size:18px;" data-mv-action="openCharFilePicker">＋</div>` : '') +
    `</div>`;
}

function openCharFilePicker() {
  document.getElementById('charFileInput')?.click();
}

function removeCharRefImage(idx) {
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (!char || !char.refImages) return;
  char.refImages.splice(idx, 1);
  char.imageData = char.refImages[0] || null;
  renderCharRefPreview(char);
  invalidateCharacterConfirmation?.();
  scheduleAutoSave('已删除参考图');
}

// ── Gemini API Call ──
async function callGemini(prompt, systemPrompt = '', imageDataUrl = null, options = {}) {
  const model = options.model || 'gemini-2.5-pro';
  const parts = [{ text: prompt }];
  if (imageDataUrl) {
    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
  }
  const body = {
    model,
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: options.temperature ?? 0.8,
      maxOutputTokens: options.maxOutputTokens || 65536,
      ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
      ...(options.thinkingBudget !== undefined ? { thinkingConfig: { thinkingBudget: options.thinkingBudget } } : {})
    }
  };
  if (systemPrompt) {
    body.system_instruction = { parts: [{ text: systemPrompt }] };
  }
  const useAsyncTask = options.asyncTask !== false;
  const data = useAsyncTask
    ? await callGeminiViaTask(body, options)
    : await MVStudioAPI.gemini.generate(body, { timeoutMs: options.timeoutMs || 180000 });
  return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function callGeminiViaTask(body, options = {}) {
  const submit = await MVStudioAPI.gemini.submitTask(body);
  if (!submit.taskId) throw new Error(submit.error || 'Gemini 任务提交失败');
  const timeoutMs = options.timeoutMs || 300000;
  const startedAt = Date.now();
  const intervalMs = options.pollIntervalMs || 2000;
  while (Date.now() - startedAt < timeoutMs) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const status = await MVStudioAPI.gemini.taskStatus(submit.taskId);
    if (status.status === 'success') return status.result;
    if (status.status === 'error') throw new Error(status.error || 'Gemini 任务失败');
  }
  throw new Error(`Gemini 任务超过 ${Math.round(timeoutMs / 1000)} 秒未返回，请稍后重试`);
}

const PROMPT_TEMPLATE_CACHE = {};

async function loadPromptTemplate(name, fallback = '') {
  if (PROMPT_TEMPLATE_CACHE[name]) return PROMPT_TEMPLATE_CACHE[name];
  try {
    const text = await MVStudioAPI.prompts.load(name);
    PROMPT_TEMPLATE_CACHE[name] = text;
    return text;
  } catch(e) {
    log('warn', 'Prompt', `${name} 模板读取失败，使用内置 fallback`);
    return fallback;
  }
}

function fillPromptTemplate(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '');
}
