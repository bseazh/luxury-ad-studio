// ── Step 2: character image generation ──

async function generateCharImageA(charId) {
  const char = state.characters.find(c => c.id === charId);
  const refs = char?.refImages || (char?.imageData ? [char.imageData] : []);
  if (!char || !refs.length) return;
  const visionDesc = await analyzeRefImage(refs[0]);
  const prompt = await buildConservativeCharPrompt(char, visionDesc);
  char.promptA = prompt;
  char.identityAnchor = visionDesc;
  char.generatedImageA = await callNanoBanana(prompt, refs[0], refs.slice(1));
}

async function generateCharImageB(charId) {
  const char = state.characters.find(c => c.id === charId);
  if (!char) return;
  const refs = char.refImages || (char.imageData ? [char.imageData] : []);
  const prompt = await buildCharPrompt(char, null);
  char.promptB = prompt;
  char.generatedImageB = await callNanoBanana(prompt, refs[0] || null, refs.slice(1));
}

async function generateCharImageC(charId) {
  const char = state.characters.find(c => c.id === charId);
  const refs = char?.refImages || (char?.imageData ? [char.imageData] : []);
  if (!char || !refs.length) return;
  const visionDesc = char.identityAnchor || await analyzeRefImage(refs[0]);
  const prompt = await buildCharPrompt(char, visionDesc);
  char.promptC = prompt;
  char.generatedImageC = await callNanoBanana(prompt, refs[0], refs.slice(1));
}

async function runSmokeTest(charId) {
  const char = state.characters.find(c => c.id === charId);
  if (!char) return;
  const refs = char.refImages || (char.imageData ? [char.imageData] : []);
  if (!refs.length) {
    showNotif('请先上传参考图，才能使用对比生成', 'error');
    return;
  }
  document.getElementById('charGenBtn').disabled = true;
  document.getElementById('charSmokeBtn').disabled = true;
  document.getElementById('charSmokeLoading').style.display = 'block';
  document.getElementById('charSmokeResult').style.display = 'none';
  document.getElementById('charImageResult').style.display = 'none';
  try {
    await Promise.all([generateCharImageA(charId), generateCharImageB(charId), generateCharImageC(charId)]);
    await persistProjectNow('角色对比图已生成');
    if (state.activeCharId === charId) {
      renderSmokeTestResult(charId);
    }
  } catch(e) {
    showNotif('对比生成失败：' + e.message, 'error');
  } finally {
    document.getElementById('charGenBtn').disabled = false;
    document.getElementById('charSmokeBtn').disabled = false;
    document.getElementById('charSmokeLoading').style.display = 'none';
  }
}

function renderSmokeTestResult(charId) {
  const char = state.characters.find(c => c.id === charId);
  if (!char) return;
  const el = document.getElementById('charSmokeResult');
  const imgA = char.generatedImageA
    ? `<img data-zoomable src="data:image/jpeg;base64,${char.generatedImageA}" style="width:100%;border-radius:6px;display:block;cursor:zoom-in;" />`
    : `<div style="width:100%;aspect-ratio:16/9;background:var(--bg3);border-radius:6px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:12px;">生成失败</div>`;
  const imgB = char.generatedImageB
    ? `<img data-zoomable src="data:image/jpeg;base64,${char.generatedImageB}" style="width:100%;border-radius:6px;display:block;cursor:zoom-in;" />`
    : `<div style="width:100%;aspect-ratio:16/9;background:var(--bg3);border-radius:6px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:12px;">生成失败</div>`;
  const imgC = char.generatedImageC
    ? `<img data-zoomable src="data:image/jpeg;base64,${char.generatedImageC}" style="width:100%;border-radius:6px;display:block;cursor:zoom-in;" />`
    : `<div style="width:100%;aspect-ratio:16/9;background:var(--bg3);border-radius:6px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:12px;">生成失败</div>`;
  el.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;">
      <div>
        <div style="font-size:11px;color:var(--gold);font-weight:600;margin-bottom:6px;">方案A：保守多视图</div>
        <div style="font-size:10px;color:var(--text-muted);margin-bottom:6px;">无文字无标注，优先脸型/身材相似和剧情服装</div>
        ${imgA}
        <div style="display:flex;gap:8px;margin-top:8px;">
          ${char.generatedImageA ? `<button class="btn btn-ghost" style="font-size:11px;padding:4px 10px;" data-mv-action="downloadSmokeImg" data-mv-args="${actionArgs([charId, 'A'])}">下载</button>` : ''}
          ${char.generatedImageA ? `<button class="btn btn-primary" style="font-size:11px;padding:4px 10px;" data-mv-action="adoptSmokeResult" data-mv-args="${actionArgs([charId, 'A'])}">✓ 采用此方案</button>` : ''}
        </div>
      </div>
      <div>
        <div style="font-size:11px;color:var(--text-dim);font-weight:600;margin-bottom:6px;">方案B：直接传图</div>
        <div style="font-size:10px;color:var(--text-muted);margin-bottom:6px;">只用参考图约束，保留更多艺术发挥</div>
        ${imgB}
        <div style="display:flex;gap:8px;margin-top:8px;">
          ${char.generatedImageB ? `<button class="btn btn-ghost" style="font-size:11px;padding:4px 10px;" data-mv-action="downloadSmokeImg" data-mv-args="${actionArgs([charId, 'B'])}">下载</button>` : ''}
          ${char.generatedImageB ? `<button class="btn btn-primary" style="font-size:11px;padding:4px 10px;" data-mv-action="adoptSmokeResult" data-mv-args="${actionArgs([charId, 'B'])}">✓ 采用此方案</button>` : ''}
        </div>
      </div>
      <div>
        <div style="font-size:11px;color:var(--text-dim);font-weight:600;margin-bottom:6px;">方案C：艺术身份板</div>
        <div style="font-size:10px;color:var(--text-muted);margin-bottom:6px;">更像角色艺术书，版式更丰富但相似度更不稳定</div>
        ${imgC}
        <div style="display:flex;gap:8px;margin-top:8px;">
          ${char.generatedImageC ? `<button class="btn btn-ghost" style="font-size:11px;padding:4px 10px;" data-mv-action="downloadSmokeImg" data-mv-args="${actionArgs([charId, 'C'])}">下载</button>` : ''}
          ${char.generatedImageC ? `<button class="btn btn-primary" style="font-size:11px;padding:4px 10px;" data-mv-action="adoptSmokeResult" data-mv-args="${actionArgs([charId, 'C'])}">✓ 采用此方案</button>` : ''}
        </div>
      </div>
    </div>`;
  el.style.display = 'block';
}

function adoptSmokeResult(charId, which) {
  const char = state.characters.find(c => c.id === charId);
  if (!char) return;
  const imageByOption = { A: char.generatedImageA, B: char.generatedImageB, C: char.generatedImageC };
  const promptByOption = { A: char.promptA, B: char.promptB, C: char.promptC };
  char.generatedImage = imageByOption[which];
  invalidateCharacterConfirmation?.();
  char.prompt = promptByOption[which] || char.prompt || '';
  ensureImageRevision(char, 'character', char.generatedImage, `对比生成方案${which}`, char.prompt || '');
  document.getElementById('charGeneratedImg').src = 'data:image/jpeg;base64,' + char.generatedImage;
  document.getElementById('charImageResult').style.display = 'block';
  renderCharacterList();
  renderCharRevisionList(charId);
  showNotif('已采用方案' + which + '，角色图已更新', 'success');
  saveImageToServer(char.generatedImage, `character_${char.name || char.id}`, 'jpg', 'characters');
  persistProjectNow('角色图已采用');
}

async function generateCharImage(charId) {
  const char = state.characters.find(c => c.id === charId);
  if (!char) return;
  const charDesc = char.desc;
  if (!charDesc || charDesc.includes('推导失败')) {
    showNotif('请先等待角色形象推导完成', 'error'); return;
  }
  document.getElementById('charGenBtn').disabled = true;
  const charLoadEl = document.getElementById('charLoading');
  charLoadEl.style.display = 'block';
  const stopCharProgress = startGenProgress(
    null,
    document.getElementById('charProgressBar'),
    document.getElementById('charProgressPct'),
    document.getElementById('charProgressLabel'),
    35000
  );
  document.getElementById('charImageResult').style.display = 'none';
  document.getElementById('charSmokeResult').style.display = 'none';
  try {
    const refs = char.refImages || (char.imageData ? [char.imageData] : []);
    const prompt = await buildCharPrompt(char, null);
    char.prompt = prompt;
    const imgBase64 = await callNanoBanana(prompt, refs[0] || null, refs.slice(1));
    char.generatedImage = imgBase64;
    invalidateCharacterConfirmation?.();
    ensureImageRevision(char, 'character', imgBase64, '初始生成', prompt);
    stopCharProgress(true);
    renderCharacterList();
    saveImageToServer(imgBase64, `character_${char.name || char.id}`, 'jpg', 'characters');
    await persistProjectNow('角色图已生成');
    // Only update DOM if this character is still active
    if (state.activeCharId === charId) {
      document.getElementById('charGeneratedImg').src = 'data:image/jpeg;base64,' + imgBase64;
      document.getElementById('charImageResult').style.display = 'block';
    }
    showNotif('角色多视图生成完成', 'success');
  } catch(e) {
    stopCharProgress(false);
    showNotif('生成失败：' + e.message, 'error');
  } finally {
    document.getElementById('charGenBtn').disabled = false;
    document.getElementById('charSmokeBtn').disabled = false;
    setTimeout(() => { charLoadEl.style.display = 'none'; }, 1600);
  }
}


function downloadCharImage(charId) {
  const char = state.characters.find(c => c.id === (charId || state.activeCharId));
  if (!char || !char.generatedImage) return;
  const a = document.createElement('a');
  a.href = 'data:image/jpeg;base64,' + char.generatedImage;
  a.download = `character_${char.name || 'char'}_${state.songTitle || 'mv'}.jpg`;
  a.click();
}
