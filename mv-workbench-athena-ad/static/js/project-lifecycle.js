// ── Project lifecycle: create, load, save, rename, duplicate, delete ───
async function ensureProject(title = '') {
  if (state.projectId) return state.projectId;
  const finalTitle = (title || state.projectTitle || state.songTitle || state.songKeywords || '未命名MV').trim();
  if (await isProjectTitleTaken(finalTitle)) throw new Error('项目名已存在，请换一个名称');
  const data = await MVStudioAPI.projects.create(finalTitle);
  if (!data.ok) throw new Error(data.error || '项目创建失败');
  state.projectId = data.project.id;
  state.projectTitle = data.project.title || finalTitle;
  state.projectUpdatedAt = data.project.updatedAt || '';
  rememberCurrentProjectId();
  updateProjectChrome();
  await refreshProjectList();
  return state.projectId;
}

async function saveCurrentProject(showToast = false) {
  if (_isRestoringProject) return;
  try {
    await ensureProject();
    const title = state.projectTitle || state.songTitle || '未命名MV';
    const data = await MVStudioAPI.projects.save(state.projectId, title, serializeProjectState());
    if (!data.ok) throw new Error(data.error || '保存失败');
    state.projectId = data.project.id;
    state.projectTitle = data.project.title || title;
    state.projectUpdatedAt = data.project.updatedAt || '';
    rememberCurrentProjectId();
    updateProjectChrome();
    setProjectStatus(`已保存 · ${state.projectUpdatedAt}`, 'ok');
    if (showToast) showNotif('项目已保存', 'success');
    refreshProjectList();
  } catch(e) {
    setProjectStatus('保存失败：' + e.message, 'err');
    await restoreProjectTitleFromServer();
    if (showToast) showNotif('项目保存失败：' + e.message, 'error');
  }
}

async function persistProjectNow(reason = '') {
  clearTimeout(_saveTimer);
  if (reason) setProjectStatus(`正在保存 · ${reason}`);
  await saveCurrentProject(false);
}

function scheduleAutoSave(reason = '') {
  if (_isRestoringProject) return;
  clearTimeout(_saveTimer);
  setProjectStatus(reason ? `待保存 · ${reason}` : '待保存');
  _saveTimer = setTimeout(() => saveCurrentProject(false), 900);
}

function flushProjectBeforeUnload() {
  if (!state.projectId || _isRestoringProject) return;
  try {
    MVStudioAPI.projects.saveBeacon(
      state.projectId,
      state.projectTitle || state.songTitle || '未命名MV',
      serializeProjectState()
    );
  } catch(e) {}
}

function updateProjectTitle(val) {
  state.projectTitle = val.trim() || '未命名MV';
  updateProjectChrome();
  scheduleAutoSave('项目名已修改');
}

function normalizeProjectTitle(title) {
  return String(title || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

async function isProjectTitleTaken(title, excludeId = state.projectId || '') {
  const wanted = normalizeProjectTitle(title);
  if (!wanted) return false;
  try {
    const data = await MVStudioAPI.projects.list();
    return (data.projects || []).some(p =>
      p.id !== excludeId && normalizeProjectTitle(p.title || p.id) === wanted
    );
  } catch(e) {
    return false;
  }
}

async function restoreProjectTitleFromServer() {
  if (!state.projectId) return;
  try {
    const data = await MVStudioAPI.projects.get(state.projectId);
    const project = data.project || {};
    if (project.title) {
      state.projectTitle = project.title;
      state.projectUpdatedAt = project.updatedAt || state.projectUpdatedAt || '';
      updateProjectChrome();
    }
  } catch(e) {}
}

function rememberCurrentProjectId() {
  try {
    if (state.projectId) localStorage.setItem('mvWorkbenchProjectId', state.projectId);
  } catch(e) {}
}

async function loadProject(projectId, options = {}) {
  try {
    _isRestoringProject = true;
    const data = await MVStudioAPI.projects.get(projectId);
    if (!data.ok) throw new Error(data.error || '项目读取失败');
    const project = data.project || {};
    const saved = migrateProjectState(project.state || {});
    Object.assign(state, JSON.parse(JSON.stringify(DEFAULT_STATE_SNAPSHOT)), saved);
    state.projectId = project.id || projectId;
    state.projectTitle = project.title || saved.projectTitle || saved.songTitle || '未命名MV';
    state.projectUpdatedAt = project.updatedAt || '';
    rememberCurrentProjectId();
    state.maxVisitedStep = Math.max(saved.maxVisitedStep || 1, saved.currentStep || 1);
    clearProjectUi();
    restoreProjectUi();
    goToStep(Math.max(1, Math.min(5, saved.currentStep || 1)));
    setProjectStatus(`已打开 · ${state.projectUpdatedAt || state.projectTitle}`, 'ok');
    document.getElementById('projectPanel')?.classList.remove('open');
    hideProjectStartScreen();
    if (!options.silent) showNotif('项目已打开：' + state.projectTitle, 'success');
    return true;
  } catch(e) {
    if (!options.silent) {
      setProjectStatus('打开失败：' + e.message, 'err');
      showNotif('打开项目失败：' + e.message, 'error');
    }
    return false;
  } finally {
    _isRestoringProject = false;
  }
}

async function loadActiveProject() {
  try {
    let preferredId = '';
    try { preferredId = localStorage.getItem('mvWorkbenchProjectId') || ''; } catch(e) {}
    if (preferredId && await loadProject(preferredId, { silent: true })) return;
    const data = await MVStudioAPI.projects.active();
    if (data.ok && data.project?.id) {
      await loadProject(data.project.id);
    } else {
      updateProjectChrome();
      refreshProjectList();
      showProjectStartScreen();
    }
  } catch(e) {
    updateProjectChrome();
    refreshProjectList();
    showProjectStartScreen();
  }
}

async function newProject() {
  const title = prompt('新项目名称', '未命名MV');
  if (title === null) return;
  const finalTitle = title.trim() || '未命名MV';
  if (await isProjectTitleTaken(finalTitle, '')) {
    showNotif('项目名已存在，请换一个名称', 'error');
    return;
  }
  try {
    const data = await MVStudioAPI.projects.create(finalTitle);
    if (!data.ok) throw new Error(data.error || '创建失败');
    await loadProject(data.project.id);
  } catch(e) {
    showNotif('新建项目失败：' + e.message, 'error');
  }
}

async function createProjectFromStart() {
  const input = document.getElementById('startProjectTitle');
  const title = input?.value?.trim() || '未命名MV';
  if (await isProjectTitleTaken(title, '')) {
    showNotif('项目名已存在，请换一个名称', 'error');
    input?.focus();
    return;
  }
  try {
    const data = await MVStudioAPI.projects.create(title);
    if (!data.ok) throw new Error(data.error || '创建失败');
    await loadProject(data.project.id);
  } catch(e) {
    showNotif('新建项目失败：' + e.message, 'error');
  }
}

async function renameCurrentProject() {
  await ensureProject().catch(() => {});
  if (!state.projectId) return;
  const title = prompt('新的项目名称', state.projectTitle || state.songTitle || '未命名MV');
  if (title === null) return;
  const finalTitle = title.trim() || '未命名MV';
  if (await isProjectTitleTaken(finalTitle)) {
    showNotif('项目名已存在，请换一个名称', 'error');
    return;
  }
  try {
    const data = await MVStudioAPI.projects.rename(state.projectId, finalTitle);
    if (!data.ok) throw new Error(data.error || '重命名失败');
    Object.assign(state, JSON.parse(JSON.stringify(DEFAULT_STATE_SNAPSHOT)), data.project.state || {});
    state.projectId = data.project.id;
    state.projectTitle = data.project.title;
    state.projectUpdatedAt = data.project.updatedAt || '';
    restoreProjectUi();
    setProjectStatus('已重命名 · ' + state.projectTitle, 'ok');
    refreshProjectList();
    showNotif('项目已重命名', 'success');
  } catch(e) {
    showNotif('重命名失败：' + e.message, 'error');
  }
}

async function duplicateProject(projectId) {
  try {
    const data = await MVStudioAPI.projects.duplicate(projectId);
    if (!data.ok) throw new Error(data.error || '复制失败');
    await loadProject(data.project.id);
    refreshProjectList();
    showNotif('项目副本已创建', 'success');
  } catch(e) {
    showNotif('复制项目失败：' + e.message, 'error');
  }
}

async function deleteProject(projectId, title) {
  if (!confirm(`确定删除项目「${title || projectId}」？此操作会删除项目文件夹和里面的素材。`)) return;
  try {
    const data = await MVStudioAPI.projects.remove(projectId);
    if (!data.ok) throw new Error(data.error || '删除失败');
    if (projectId === state.projectId) {
      location.reload();
      return;
    }
    refreshProjectList();
    showNotif('项目已删除', 'success');
  } catch(e) {
    showNotif('删除项目失败：' + e.message, 'error');
  }
}
