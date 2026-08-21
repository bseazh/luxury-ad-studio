// ── Prompt Vault: hidden prompt inspection/editing panel ──────────────────

(function createPromptVaultModule() {
function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPromptVault() {
  const body = document.getElementById('promptVaultBody');
  if (!body) return;
  let html = '';

  const songItems = [];
  if (state.songKeywords) songItems.push({label: '创作描述', value: state.songKeywords});
  if (state.songStyle) songItems.push({label: '曲风标签', value: state.songStyle});
  if (state.selectedPlan) {
    songItems.push({label: '已选方案', value: `${state.selectedPlan.title || ''}\n${state.selectedPlan.vibe || ''} · ${state.selectedPlan.style || ''}`});
  }
  if (state.lyrics) songItems.push({label: '歌词', value: state.lyrics});
  if (songItems.length) {
    html += `<div class="prompt-vault-category">
      <div class="prompt-vault-cat-title">♪ 歌曲方向</div>`;
    songItems.forEach(item => {
      html += `<details class="prompt-vault-section"><summary>${escapeHtml(item.label)}</summary>
        <textarea readonly>${escapeHtml(item.value)}</textarea></details>`;
    });
    html += '</div>';
  }

  const charItems = state.characters.filter(c => c.prompt || c.autoDesc || c.name);
  if (charItems.length) {
    html += `<div class="prompt-vault-category">
      <div class="prompt-vault-cat-title">👤 角色设定</div>`;
    charItems.forEach((char, i) => {
      const name = char.name || `角色 ${i + 1}`;
      if (char.prompt) {
        html += `<details class="prompt-vault-section"><summary>${escapeHtml(name)} · 生图提示词</summary>
          <textarea data-mv-input-action="updatePromptVaultField" data-mv-args="${actionArgs(['character', char.id])}">${escapeHtml(char.prompt)}</textarea></details>`;
      }
      if (char.autoDesc) {
        html += `<details class="prompt-vault-section"><summary>${escapeHtml(name)} · 角色描述</summary>
          <textarea readonly>${escapeHtml(char.autoDesc)}</textarea></details>`;
      }
    });
    html += '</div>';
  }

  const storyItems = state.segments.filter(s => s.storyText || s.directorNote);
  const envItems = (state.scenePack || []).filter(scene => scene.envPrompt);
  if (storyItems.length || state.storyTheme || envItems.length) {
    html += `<div class="prompt-vault-category">
      <div class="prompt-vault-cat-title">📖 故事与场景</div>`;
    if (state.storyTheme) {
      html += `<details class="prompt-vault-section"><summary>故事主线</summary>
        <textarea readonly>${escapeHtml(state.storyTheme)}</textarea></details>`;
    }
    storyItems.forEach((seg, i) => {
      if (seg.storyText) {
        html += `<details class="prompt-vault-section"><summary>段落 ${i + 1} · ${escapeHtml(seg.label || seg.id)}</summary>
          <textarea readonly>${escapeHtml(seg.storyText)}</textarea></details>`;
      }
    });
    envItems.forEach((scene, i) => {
      html += `<details class="prompt-vault-section"><summary>环境图 ${i + 1} · ${escapeHtml(scene.name || scene.id || '未命名场景')}</summary>
        <textarea readonly>${escapeHtml(scene.envPrompt)}</textarea></details>`;
    });
    html += '</div>';
  }

  const sbItems = state.segments.filter(s => s.sbPrompt);
  if (sbItems.length) {
    html += `<div class="prompt-vault-category">
      <div class="prompt-vault-cat-title">🎬 故事板提示词</div>`;
    sbItems.forEach((seg, i) => {
      html += `<details class="prompt-vault-section" open><summary>故事板 ${i + 1} · ${escapeHtml(seg.label || seg.id)}</summary>
        <textarea data-mv-input-action="updatePromptVaultField" data-mv-args="${actionArgs(['storyboard', seg.id])}">${escapeHtml(seg.sbPrompt)}</textarea></details>`;
    });
    html += '</div>';
  }

  const vidItems = state.segments.filter(s => s.videoPrompt);
  if (vidItems.length) {
    html += `<div class="prompt-vault-category">
      <div class="prompt-vault-cat-title">🎥 视频提示词</div>`;
    vidItems.forEach((seg, i) => {
      html += `<details class="prompt-vault-section"><summary>视频 ${i + 1} · ${escapeHtml(seg.label || seg.id)}</summary>
        <textarea data-mv-input-action="updatePromptVaultField" data-mv-args="${actionArgs(['video', seg.id])}">${escapeHtml(seg.videoPrompt)}</textarea></details>`;
    });
    html += '</div>';
  }

  html += `<div class="prompt-vault-category">
    <div class="prompt-vault-cat-title">📋 系统提示词模板</div>`;
  const templates = [
    {name: '歌曲方案生成', file: 'song-plans'},
    {name: '角色描述推导', file: 'character-desc'},
    {name: '角色生图', file: 'character-image'},
    {name: '参考图分析', file: 'ref-image-analysis'},
    {name: '角色修订生图', file: 'character-revision-image'},
    {name: '故事方向方案', file: 'story-spine-options'},
    {name: '故事生成', file: 'story-generation'},
    {name: '环境参考图', file: 'environment-image'},
    {name: '导演包', file: 'director-pack'},
    {name: '段落节拍', file: 'segment-beats'},
    {name: '段落剧情改写', file: 'segment-story-rewrite'},
    {name: '故事板简报', file: 'storyboard-brief'},
    {name: '故事板生图', file: 'storyboard-image'},
    {name: '故事板修订生图', file: 'storyboard-revision-image'},
    {name: '视频提示词简报（Gemini生成）', file: 'video-prompt-brief'},
    {name: '视频提示词（回退模板）', file: 'video-segment'},
    {name: '视频默认提示词（百炼）', file: 'video-default-bailian'},
    {name: '视频默认提示词（KIE）', file: 'video-default-kie'}
  ];
  templates.forEach(t => {
    html += `<details class="prompt-vault-section"><summary>${t.name} <span style="font-size:10px;color:var(--text-muted);">(${t.file}.md)</span></summary>
      <textarea id="pvTpl_${t.file}" readonly style="color:var(--text-muted);font-style:italic;">加载中...</textarea></details>`;
  });
  html += '</div>';

  body.innerHTML = html || '<div class="prompt-vault-empty">还没有生成过提示词。<br>完成各步骤后，所有提示词会按类型自动出现在这里。</div>';

  templates.forEach(async t => {
    try {
      const text = await MVStudioAPI.prompts.load(t.file);
      const el = document.getElementById('pvTpl_' + t.file);
      if (el) { el.value = text; el.style.color = ''; el.style.fontStyle = ''; }
    } catch(e) {
      const el = document.getElementById('pvTpl_' + t.file);
      if (el) el.value = '(加载失败)';
    }
  });
}

function updatePromptVaultField(kind, id, val) {
  if (kind === 'character') {
    const char = state.characters.find(c => c.id === id);
    if (!char) return;
    char.prompt = val;
    scheduleAutoSave('角色提示词已修改');
    return;
  }
  const seg = state.segments.find(s => s.id === id);
  if (!seg) return;
  if (kind === 'storyboard') {
    seg.sbPrompt = val;
    seg.sbPromptEdited = true;
    scheduleAutoSave('故事板提示词已修改');
  } else if (kind === 'video') {
    seg.videoPrompt = val;
    scheduleAutoSave('视频提示词已修改');
  }
}

function setPromptVaultDetails(open) {
  document.querySelectorAll('#promptVaultBody details').forEach(detail => {
    detail.open = open;
  });
}

let _promptVaultUnlocked = false;
const PROMPT_VAULT_PASSWORD = 'uiop';

function unlockPromptVault() {
  if (_promptVaultUnlocked) return true;
  const input = prompt('请输入 Prompt 库密码');
  if (input === null) return false;
  if (input === PROMPT_VAULT_PASSWORD) {
    _promptVaultUnlocked = true;
    return true;
  }
  showNotif('Prompt 库密码不正确', 'error');
  return false;
}

function togglePromptVault(force) {
  const vault = document.getElementById('promptVault');
  if (!vault) return;
  const shouldOpen = typeof force === 'boolean' ? force : !vault.classList.contains('open');
  if (shouldOpen && !unlockPromptVault()) return;
  if (shouldOpen) renderPromptVault();
  vault.classList.toggle('open', shouldOpen);
  vault.setAttribute('aria-hidden', shouldOpen ? 'false' : 'true');
}

  const api = {
    render: renderPromptVault,
    updateField: updatePromptVaultField,
    setDetails: setPromptVaultDetails,
    toggle: togglePromptVault,
  };
  window.MVStudio = window.MVStudio || {};
  window.MVStudio.promptVault = api;
  window.MVStudio.registerActions?.({
    renderPromptVault,
    updatePromptVaultField,
    setPromptVaultDetails,
    togglePromptVault,
  });
})();
