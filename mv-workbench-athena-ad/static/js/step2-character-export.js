// ── Step 2: image persistence and project export ──────────────────────────

async function saveImageToServer(base64, name, ext = 'jpg', type = 'characters') {
  try {
    await MVStudioAPI.media.saveImage({ base64, name, ext, type });
  } catch(e) { /* silent */ }
}

async function exportProject() {
  if (typeof getExportProjectReadiness === 'function') {
    const readiness = getExportProjectReadiness();
    if (!readiness.ready) {
      showNotif(`请等全部视频完成后再导出（${readiness.done}/${readiness.total}）`, 'error');
      return;
    }
  }
  const btn = document.getElementById('exportProjectBtn');
  if (btn) { btn.disabled = true; btn.textContent = '打包中...'; }

  const images = [];
  for (const char of state.characters) {
    if (char.generatedImageA) images.push({ base64: char.generatedImageA, name: `character_${char.name || char.id}_方案A_${state.songTitle || 'mv'}`, ext: 'jpg' });
    if (char.generatedImageB) images.push({ base64: char.generatedImageB, name: `character_${char.name || char.id}_方案B_${state.songTitle || 'mv'}`, ext: 'jpg' });
    if (char.generatedImageC) images.push({ base64: char.generatedImageC, name: `character_${char.name || char.id}_方案C_${state.songTitle || 'mv'}`, ext: 'jpg' });
  }
  for (const scene of (state.scenePack || [])) {
    if (scene.envImage) images.push({ base64: scene.envImage, name: `environment_${scene.name || scene.id || 'scene'}_${state.songTitle || 'mv'}`, ext: 'jpg' });
    for (const view of (scene.envViews || [])) {
      if (view.image) images.push({ base64: view.image, name: `environment_${scene.name || scene.id || 'scene'}_${view.label || view.key || 'view'}_${state.songTitle || 'mv'}`, ext: 'jpg' });
    }
  }

  try {
    const exportTitle = state.projectTitle || state.songTitle || 'mv_project';
    const blob = await MVStudioAPI.media.exportProject({
      title: exportTitle,
      images,
      state: serializeProjectState()
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${exportTitle}.zip`;
    a.click();
    showNotif('导出完成！', 'success');
  } catch(e) {
    showNotif('导出失败：' + e, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '⬇ 导出全套'; }
    if (typeof updateExportProjectAvailability === 'function') updateExportProjectAvailability();
  }
}

function downloadSmokeImg(charId, which) {
  const char = state.characters.find(c => c.id === charId);
  if (!char) return;
  const data = { A: char.generatedImageA, B: char.generatedImageB, C: char.generatedImageC }[which];
  if (!data) return;
  const a = document.createElement('a');
  a.href = 'data:image/jpeg;base64,' + data;
  a.download = `char_${char.name || 'char'}_方案${which}.jpg`;
  a.click();
}
