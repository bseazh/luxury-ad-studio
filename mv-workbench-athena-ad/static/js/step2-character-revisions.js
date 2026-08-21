// ── Step 2: character and storyboard image revision history ────────────────

function nextVersionLabel(revisions) {
  return 'v' + (revisions?.length || 0);
}

function ensureImageRevision(owner, kind, imageData, userNote, refinedPrompt) {
  if (!owner || !imageData) return null;
  const key = kind === 'storyboard' ? 'sbRevisions' : 'revisions';
  if (!owner[key]) owner[key] = [];
  const version = nextVersionLabel(owner[key]);
  const rev = {
    id: `${version}_${Date.now()}`,
    version,
    userNote: userNote || '初始版本',
    refinedPrompt: refinedPrompt || '',
    resultImage: imageData,
    createdAt: new Date().toLocaleString(),
  };
  owner[key].push(rev);
  return rev;
}

function toggleCharRevisionPanel() {
  const panel = document.getElementById('charRevisionPanel');
  if (!panel) return;
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  renderCharRevisionList(state.activeCharId);
}

function renderCharRevisionList(charId) {
  const char = state.characters.find(c => c.id === charId);
  const el = document.getElementById('charRevisionList');
  if (!char || !el) return;
  const revisions = char.revisions || [];
  if (!revisions.length) {
    el.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">还没有版本历史。当前图会在下一次保存时作为 v0 留档。</div>';
    return;
  }
  el.innerHTML = revisions.map((rev, i) => `
    <div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px;background:var(--bg2);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <div>
          <span style="color:var(--gold);font-weight:700;font-size:12px;">${rev.version || 'v' + i}</span>
          <span style="color:var(--text-muted);font-size:11px;margin-left:8px;">${rev.createdAt || ''}</span>
        </div>
        <button class="btn btn-copy" data-mv-action="adoptCharRevision" data-mv-args="${actionArgs([charId, i])}">采用此版</button>
      </div>
      ${rev.resultImage ? `<img data-zoomable src="data:image/jpeg;base64,${rev.resultImage}" style="width:100%;max-height:180px;object-fit:contain;border-radius:6px;border:1px solid var(--border);cursor:zoom-in;" />` : ''}
      <div style="font-size:11px;color:var(--text-dim);margin-top:8px;white-space:pre-wrap;">${rev.userNote || ''}</div>
    </div>
  `).join('');
}

function adoptCharRevision(charId, idx) {
  const char = state.characters.find(c => c.id === charId);
  const rev = char?.revisions?.[idx];
  if (!char || !rev?.resultImage) return;
  char.generatedImage = rev.resultImage;
  invalidateCharacterConfirmation?.();
  char.prompt = rev.refinedPrompt || char.prompt || '';
  document.getElementById('charGeneratedImg').src = 'data:image/jpeg;base64,' + char.generatedImage;
  renderCharacterList();
  renderCharRevisionList(charId);
  showNotif(`已采用角色图 ${rev.version}`, 'success');
  persistProjectNow(`已采用角色图 ${rev.version}`);
}

async function generateCharRevision(charId) {
  const char = state.characters.find(c => c.id === charId);
  if (!char?.generatedImage) { showNotif('请先生成角色图', 'error'); return; }
  const note = document.getElementById('charRevisionNote')?.value?.trim();
  if (!note) { showNotif('请先写一下想修改哪里', 'error'); return; }
  const loading = document.getElementById('charRevisionLoading');
  if (loading) loading.style.display = 'block';
  try {
    const artStyleDesc = ART_STYLE_DESC_MAP[char.artStyle || 'anime'] || ART_STYLE_DESC_MAP.anime;
    const refinePrompt = fillPromptTemplate(await loadPromptTemplate('character-revision-refine'), {
      name: char.name || '角色',
      desc: char.desc || '',
      style: char.style || 'A',
      artStyleDesc,
      originalPrompt: char.prompt || '',
      note
    });
    const refined = await callGemini(refinePrompt);
    const currentRef = `data:image/jpeg;base64,${char.generatedImage}`;
    const refs = char.imageData ? [currentRef] : [];
    const originalPrompt = char.prompt || await buildCharPrompt(char, null);
    const prompt = fillPromptTemplate(await loadPromptTemplate('character-revision-image'), {
      artStyleDesc,
      referenceGuide: char.imageData
        ? '[Image 1] 是真人/原始参考图，只用于保持脸型、五官比例、肤色年龄感、身材比例和体态身份锚点，不用于继承服装、发型、妆容、姿势、背景、光线或照片风格。[Image 2] 是当前角色图，需要在此基础上修改。'
        : '[Image 1] 是当前角色图，需要在此基础上修改。',
      originalPrompt,
      refinedInstruction: refined
    });
    const img = await callNanoBanana(prompt, char.imageData || currentRef, refs);
    ensureImageRevision(char, 'character', img, note, prompt);
    renderCharRevisionList(charId);
    document.getElementById('charRevisionNote').value = '';
    showNotif('角色修改版已生成', 'success');
    await persistProjectNow('角色修改版已生成');
  } catch(e) {
    showNotif('角色修改失败：' + e.message, 'error');
  } finally {
    if (loading) loading.style.display = 'none';
  }
}
