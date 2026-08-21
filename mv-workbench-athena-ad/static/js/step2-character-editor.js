// ── Step 2: character list, editor, and description ───────────────────────

function addCharacter() {
  const id = 'char-' + Date.now();
  state.characters.push({ id, name: '配角', roleType: '', desc: '', imageData: null, generatedImage: null, style: 'A', artStyle: 'anime', prompt: '' });
  invalidateCharacterConfirmation();
  selectCharacter(id);
  scheduleAutoSave('已添加角色');
}

function deleteCharacter(charId) {
  if (state.characters.length <= 1) { showNotif('至少保留一个角色', 'error'); return; }
  state.characters = state.characters.filter(c => c.id !== charId);
  if (state.activeCharId === charId) {
    selectCharacter(state.characters[0].id);
  } else {
    renderCharacterList();
  }
  state.segments.forEach(seg => {
    if (seg.charId === charId) seg.charId = state.characters[0].id;
    if (seg.charIds) {
      seg.charIds = seg.charIds.filter(id => id !== charId);
      if (!seg.charIds.length) seg.charIds = [state.characters[0].id];
    }
  });
  invalidateCharacterConfirmation();
  scheduleAutoSave('已删除角色');
}

function selectCharacter(charId) {
  state.activeCharId = charId;
  renderCharacterList();
  renderCharEditor();
}

function updateActiveCharName(val) {
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (char) {
    char.name = val;
    invalidateCharacterConfirmation();
    renderCharacterList();
    scheduleAutoSave('角色名称已修改');
  }
}

function setCharRole(label) {
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (!char) return;
  char.name = label;
  char.roleType = label;
  const inp = document.getElementById('charNameInput');
  if (inp) inp.value = label;
  invalidateCharacterConfirmation();
  document.querySelectorAll('#roleChips .role-chip').forEach(el => {
    el.classList.toggle('active', el.textContent === label);
  });
  renderCharacterList();
  scheduleAutoSave('角色身份已修改');
}

function renderCharacterList() {
  const grid = document.getElementById('charGrid');
  if (!grid) return;
  const cards = state.characters.map((char) => {
    const isActive = char.id === state.activeCharId;
    const hasDone = !!char.generatedImage;
    const imgHtml = hasDone
      ? `<img data-zoomable class="char-grid-img" src="data:image/jpeg;base64,${char.generatedImage}" alt="${char.name}" style="cursor:zoom-in;" />`
      : `<div class="char-grid-placeholder">
           <span style="font-size:28px;opacity:0.4;">👤</span>
           <span style="font-size:11px;color:var(--text-muted);">未生成</span>
         </div>`;
    const canDelete = state.characters.length > 1;
    return `
      <div class="char-grid-card${isActive ? ' active' : ''}" data-mv-action="selectCharacter" data-mv-args="${actionArgs([char.id])}">
        ${imgHtml}
        <div class="char-grid-footer">
          <span style="flex:1;font-size:13px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${char.name || '未命名'}</span>
          ${hasDone ? '<span style="font-size:10px;color:#4caf50;background:rgba(76,175,80,0.15);padding:2px 6px;border-radius:10px;">已生成</span>' : ''}
          ${canDelete ? `<button style="background:none;border:none;color:var(--text-muted);cursor:pointer;font-size:16px;padding:0 2px;line-height:1;" data-mv-action="deleteCharacter" data-mv-args="${actionArgs([char.id])}" data-mv-stop="true" title="删除">×</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
  const addCard = `
    <div class="char-grid-add" data-mv-action="addCharacter" title="添加角色">
      <span style="font-size:24px;opacity:0.5;">＋</span>
      <span style="font-size:12px;color:var(--text-muted);margin-top:4px;">添加角色</span>
    </div>
  `;
  grid.innerHTML = cards + addCard;
  updateCharacterGateUi();
}

function getCharacterGateIssues() {
  const chars = Array.isArray(state.characters) ? state.characters : [];
  const issues = [];
  if (!chars.length) issues.push('至少需要 1 位角色');
  chars.forEach((char, index) => {
    const label = char.name || `第${index + 1}位角色`;
    if (!String(char.name || '').trim()) issues.push(`${label}缺少名称`);
    if (!String(char.desc || '').trim() || String(char.desc || '').includes('推导失败')) issues.push(`${label}缺少形象描述`);
    if (!char.generatedImage) issues.push(`${label}还没有角色图`);
  });
  return issues;
}

function isCharacterSetupComplete() {
  return !!state.charactersConfirmedAt && getCharacterGateIssues().length === 0;
}

function invalidateCharacterConfirmation() {
  if (state.charactersConfirmedAt) state.charactersConfirmedAt = '';
  updateCharacterGateUi();
}

function updateCharacterGateUi() {
  const nextBtn = document.getElementById('charNextBtn');
  const hint = document.getElementById('charGateHint');
  const confirmBtn = document.getElementById('charConfirmBtn');
  const countEl = document.getElementById('charExpectedCount');
  const issues = getCharacterGateIssues();
  const ready = issues.length === 0;
  const confirmed = isCharacterSetupComplete();
  if (countEl) {
    const expected = state.characterBriefs?.length || state.characters.length || 1;
    countEl.textContent = `故事需要 ${expected} 位角色，当前 ${state.characters.length} 位`;
  }
  if (confirmBtn) {
    confirmBtn.disabled = !ready;
    confirmBtn.textContent = confirmed ? '✓ 角色已确认' : '确认角色设定';
  }
  if (nextBtn) nextBtn.disabled = !confirmed;
  if (hint) {
    if (confirmed) {
      hint.textContent = '角色已确认，可以进入故事板';
      hint.style.color = 'var(--text-muted)';
    } else if (ready) {
      hint.textContent = '请确认角色设定后进入故事板';
      hint.style.color = 'var(--gold)';
    } else {
      hint.textContent = issues.slice(0, 2).join('；') + (issues.length > 2 ? '…' : '');
      hint.style.color = 'var(--red)';
    }
  }
}

function confirmCharacterSetup() {
  const issues = getCharacterGateIssues();
  if (issues.length) {
    showNotif('角色还没确认完整：' + issues.slice(0, 2).join('；'), 'error');
    updateCharacterGateUi();
    return false;
  }
  state.charactersConfirmedAt = new Date().toISOString();
  updateCharacterGateUi();
  showNotif(`已确认 ${state.characters.length} 位角色，后续故事板和视频会按这些角色生成`, 'success');
  persistProjectNow('角色设定已确认');
  return true;
}

function requireCharactersCompleteForNext(targetStep) {
  if (targetStep < 4) return true;
  if (isCharacterSetupComplete()) return true;
  const issues = getCharacterGateIssues();
  if (issues.length) {
    showNotif('请先完成角色设定：' + issues.slice(0, 2).join('；'), 'error');
  } else {
    showNotif('请先点击“确认角色设定”，再进入故事板', 'error');
  }
  goToStep(3);
  updateCharacterGateUi();
  return false;
}

function renderCharEditor() {
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (!char) return;
  document.getElementById('charEditor').style.display = 'block';
  document.getElementById('charEditorTitle').textContent = '编辑：' + (char.name || '未命名');
  document.getElementById('charNameInput').value = char.name || '';
  document.querySelectorAll('#roleChips .role-chip').forEach(el => {
    el.classList.toggle('active', el.textContent === char.roleType);
  });
  const preview = document.getElementById('charPreview');
  // Migrate legacy single imageData to refImages array
  if (char.imageData && !char.refImages) char.refImages = [char.imageData];
  if (char.refImages && char.refImages.length) {
    renderCharRefPreview(char);
  } else {
    preview.innerHTML = '';
  }
  document.getElementById('charLoading').style.display = 'none';
  document.getElementById('charSmokeLoading').style.display = 'none';
  document.getElementById('charGenBtn').disabled = false;
  document.getElementById('charSmokeBtn').disabled = false;
  if (char.generatedImage) {
    document.getElementById('charGeneratedImg').src = 'data:image/jpeg;base64,' + char.generatedImage;
    document.getElementById('charImageResult').style.display = 'block';
    renderCharRevisionList(char.id);
  } else {
    document.getElementById('charImageResult').style.display = 'none';
  }
  const smokeEl = document.getElementById('charSmokeResult');
  if (char.generatedImageA || char.generatedImageB || char.generatedImageC) {
    smokeEl.style.display = 'block';
    renderSmokeTestResult(char.id);
  } else {
    smokeEl.style.display = 'none';
    smokeEl.innerHTML = '';
  }
  const descEl = document.getElementById('charAutoDesc');
  descEl.value = char.desc || '';
  descEl.placeholder = char.desc ? '' : '等待推导...（点击"AI 重新推导"）';
}

function renderCharacterStorySceneHint() {
  const el = document.getElementById('charStorySceneHint');
  if (!el) return;
  const hasStorySceneContext = !!state.visualWorld
    || !!state.storyTheme
    || !!state.mvOverview?.logline
    || (Array.isArray(state.scenePack) && state.scenePack.length > 0)
    || (Array.isArray(state.characterBriefs) && state.characterBriefs.length > 0);
  el.style.display = hasStorySceneContext ? 'none' : 'block';
}

async function onEnterStep2() {
  renderCharacterStorySceneHint();
  const planInfo = document.getElementById('charPlanInfo');
  if (state.selectedPlan) {
    planInfo.innerHTML = `<span style="color:var(--gold);font-weight:700;">${state.selectedPlan.title}</span> · ${state.selectedPlan.vibe}`;
  } else {
    planInfo.textContent = '（未选择歌曲方向）';
  }

  const pack = state.directorPack;
  const storyBriefs = state.characterBriefs?.length ? state.characterBriefs : null;
  if (storyBriefs && state.characters.length === 1 && !state.characters[0].desc) {
    state.characters = storyBriefs.map((c, i) => ({
      id: 'char-' + (i + 1),
      name: c.name || (i === 0 ? '主角' : '配角'),
      roleType: c.role || c.name || (i === 0 ? '主角' : '配角'),
      desc: [c.storyFunction, c.visualDirection].filter(Boolean).join('，'),
      imageData: null, generatedImage: null,
      style: 'A', artStyle: state.globalArtStyle || state.characters[0]?.artStyle || 'anime', prompt: ''
    }));
    state.activeCharId = state.characters[0].id;
    invalidateCharacterConfirmation();
    showNotif(`已根据故事和场景包推导出 ${state.characters.length} 个角色`, 'success');
  } else if (pack?.characters?.length && state.characters.length === 1 && !state.characters[0].desc) {
    state.characters = pack.characters.map((c, i) => ({
      id: 'char-' + (i + 1),
      name: c.name || (i === 0 ? '主角' : '配角'),
      roleType: c.name || (i === 0 ? '主角' : '配角'),
      desc: [c.identity, c.coreEmotion, c.visualSignature].filter(Boolean).join('，'),
      imageData: null, generatedImage: null,
      style: 'A', artStyle: state.globalArtStyle || 'anime', prompt: ''
    }));
    state.activeCharId = state.characters[0].id;
    invalidateCharacterConfirmation();
    showNotif(`已根据歌曲推导出 ${state.characters.length} 个角色`, 'success');
  }

  renderCharacterList();
  updateCharacterGateUi();
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (char && !char.desc) {
    await deriveCharDesc(state.activeCharId);
  } else {
    renderCharEditor();
  }
}

async function deriveCharDesc(charId) {
  const char = state.characters.find(c => c.id === charId);
  if (!char) return;
  const el = document.getElementById('charAutoDesc');
  el.value = '';
  el.placeholder = '正在从歌词推导角色形象...';
  el.disabled = true;
  document.getElementById('charEditor').style.display = 'block';

  const planInfo = state.selectedPlan
    ? `歌曲方向：${state.selectedPlan.title}\n感觉：${state.selectedPlan.vibe}\n风格：${state.selectedPlan.style}`
    : '通用MV';
  const lyricsSnippet = (state.lyrics || '').substring(0, 400);
  const sceneBlock = [
    state.visualWorld ? `全片场景世界观：${state.visualWorld}` : '',
    state.scenePack?.length ? `核心场景：\n${state.scenePack.map(s => `- ${s.name || s.id}: ${[s.emotion, s.visual].filter(Boolean).join('；')}`).join('\n')}` : '',
    state.mvOverview?.logline ? `故事主线：${state.mvOverview.logline}` : ''
  ].filter(Boolean).join('\n');
  const isMain = state.characters.indexOf(char) === 0;
  const roleHint = isMain ? '主角' : `配角（第${state.characters.indexOf(char) + 1}个角色）`;

  const prompt = fillPromptTemplate(await loadPromptTemplate('character-desc'), {
    roleHint,
    planInfo,
    lyricsBlock: [sceneBlock, lyricsSnippet ? `歌词片段：\n${lyricsSnippet}` : ''].filter(Boolean).join('\n\n')
  });

  try {
    const result = await callGemini(prompt);
    char.desc = result;
    invalidateCharacterConfirmation();
    el.value = result;
    el.placeholder = '';
    el.disabled = false;
    scheduleAutoSave('角色形象描述已推导');
  } catch(e) {
    el.value = '';
    el.placeholder = `推导失败：${e.message}`;
    el.disabled = false;
  }
}

function updateActiveCharDesc(val) {
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (!char) return;
  char.desc = val;
  invalidateCharacterConfirmation();
  state.segments.forEach(seg => {
    const ids = seg.charIds || [seg.charId];
    if (ids.includes(char.id) && seg.sbImage) seg.sbStale = true;
  });
  renderStoryboardSegments();
  scheduleAutoSave('角色描述已修改');
}

async function regenCharDesc() {
  const char = state.characters.find(c => c.id === state.activeCharId);
  if (char) char.desc = '';
  await deriveCharDesc(state.activeCharId);
}
