// ── Step 2: environment reference generation ───────────────────────────

function findSceneByKey(sceneKey) {
  const key = String(sceneKey || '');
  return (state.scenePack || []).find(scene => scene.id === key)
    || (state.scenePack || []).find(scene => scene.name === key)
    || null;
}

function getSceneSegments(scene) {
  if (!scene) return [];
  return (state.segments || []).filter(seg =>
    (scene.id && seg.sceneId === scene.id) || (scene.name && seg.sceneName === scene.name)
  );
}

function getSegmentScene(seg) {
  return (state.scenePack || []).find(scene => scene.id && scene.id === seg.sceneId)
    || (state.scenePack || []).find(scene => scene.name && scene.name === seg.sceneName)
    || null;
}

function getSegmentEnvironmentRef(seg) {
  const scene = getSegmentScene(seg);
  if (scene?.envViews?.length) {
    const segments = getSceneSegments(scene);
    const idx = Math.max(0, segments.findIndex(item => item.id === seg.id));
    const view = scene.envViews[idx % scene.envViews.length] || scene.envViews[0];
    if (view?.image) return { scene, image: view.image, view };
  }
  if (scene?.envImage) return { scene, image: scene.envImage };
  const fallback = (state.scenePack || []).find(scene => scene.envImage);
  return fallback ? { scene: fallback, image: fallback.envImage } : null;
}

function buildSegmentEnvironmentFocus(seg, environmentRef = null) {
  const view = environmentRef?.view;
  const focusHints = [
    view?.label ? `采用“${view.label}”视角` : '',
    seg.environmentChange ? `环境变化：${seg.environmentChange}` : '',
    seg.sceneActionType ? `动作类型：${seg.sceneActionType}` : '',
    seg.storyBeat ? `剧情动作：${seg.storyBeat}` : '',
    Array.isArray(seg.beats) && seg.beats.length ? `节拍：${seg.beats.slice(0, 3).join('；')}` : '',
  ].filter(Boolean);
  if (focusHints.length) return focusHints.join('；');
  return '选择最能承载本段动作的前景/中景交界处，保留可互动道具和清晰运动路径';
}

function buildSegmentEnvironmentAnchor(seg, environmentRef = null) {
  const ref = environmentRef || getSegmentEnvironmentRef(seg);
  const scene = ref?.scene || getSegmentScene(seg);
  const sceneLabel = scene?.name || seg.sceneName || '未指定场景';
  const viewLabel = ref?.view?.label || (ref?.image ? '主环境参考图' : '未生成环境图');
  const localArea = buildSegmentEnvironmentFocus(seg, ref);
  const hasImage = !!ref?.image;
  const summary = `${sceneLabel} / ${viewLabel} / ${localArea}`;
  const promptBlock = [
    `主场景：${sceneLabel}`,
    `引用视角：${viewLabel}`,
    `本段局部区域/动线：${localArea}`,
    ref?.view?.instruction ? `视角规则：${ref.view.instruction}` : '',
    hasImage ? '已有环境参考图，必须把本段动作落到该图的明确局部区域。' : '尚未生成环境参考图，请按局部区域文字约束空间。'
  ].filter(Boolean).join('\n');
  return { scene, ref, sceneLabel, viewLabel, localArea, summary, promptBlock, hasImage };
}

function markSceneStoryboardsStale(scene) {
  getSceneSegments(scene).forEach(seg => {
    if (seg.sbImage) seg.sbStale = true;
  });
}

const ENVIRONMENT_VIEW_PRESETS = [
  {
    key: 'wide',
    label: '建立全景',
    instruction: '广角建立镜头，完整展示场景空间结构、入口出口、前中远景层次、主光源和角色可行动区域。'
  },
  {
    key: 'action',
    label: '动作中景',
    instruction: '中景或低机位动作视角，突出角色将要奔跑、舞蹈、追逐、碰撞或表演的空间动线，保留关键道具。'
  },
  {
    key: 'detail',
    label: '道具细节 / 反向角度',
    instruction: '换到反向角度或近景，突出关键道具、材质、光影细节和可被角色触发的环境元素。'
  }
];

let _environmentBatchRunning = false;

function getEnvironmentViewPlanLabel() {
  return `${ENVIRONMENT_VIEW_PRESETS.length} 张：${ENVIRONMENT_VIEW_PRESETS.map(v => v.label).join(' / ')}`;
}

function getEnvironmentCompletionStatus() {
  const scenes = Array.isArray(state.scenePack) ? state.scenePack : [];
  const expectedPerScene = ENVIRONMENT_VIEW_PRESETS.length;
  if (!scenes.length) {
    return {
      required: false,
      complete: true,
      doneScenes: 0,
      totalScenes: 0,
      doneImages: 0,
      totalImages: 0,
      missing: []
    };
  }
  let doneScenes = 0;
  let doneImages = 0;
  const missing = [];
  scenes.forEach(scene => {
    const views = Array.isArray(scene.envViews) ? scene.envViews.filter(view => view?.image) : [];
    doneImages += Math.min(views.length, expectedPerScene);
    if (views.length >= expectedPerScene) {
      doneScenes++;
    } else {
      missing.push(`${scene.name || scene.id || '未命名场景'} ${views.length}/${expectedPerScene}`);
    }
  });
  const totalImages = scenes.length * expectedPerScene;
  return {
    required: true,
    complete: doneScenes === scenes.length,
    doneScenes,
    totalScenes: scenes.length,
    doneImages,
    totalImages,
    missing
  };
}

function areEnvironmentRefsComplete() {
  return getEnvironmentCompletionStatus().complete;
}

async function buildSceneEnvironmentPrompt(scene, view = null) {
  const mvConcept = getMvConcept();
  const matchedSegments = getSceneSegments(scene);
  const usedIn = scene.usedIn?.length
    ? scene.usedIn.join('、')
    : matchedSegments.map(seg => seg.label || seg.id).join('、');
  const environmentChange = matchedSegments
    .map(seg => seg.environmentChange || seg.scenePurpose)
    .filter(Boolean)
    .join('\n');
  const overview = state.mvOverview || state.storyData?.mvOverview || {};

  const template = await loadPromptTemplate('environment-image');
  return fillPromptTemplate(template, {
    artStyleDesc: getGlobalArtStyleDesc(),
    visualWorld: state.visualWorld || overview.visualWorld || '（未指定，按故事主线建立统一空间世界观）',
    mvConceptLabel: mvConcept.label,
    mvConceptDesc: mvConcept.desc,
    storyLogline: overview.logline || state.storyTheme || '（未指定）',
    sceneName: scene.name || scene.id || '未命名场景',
    sceneEmotion: scene.emotion || '（未指定）',
    sceneVisual: scene.environmentPromptSeed || scene.visual || '（未指定）',
    usedIn: usedIn || '（未指定）',
    environmentChange: environmentChange || '（按场景情绪和角色动作预留可交互空间）',
    viewLabel: view?.label || '主环境参考图',
    viewInstruction: view?.instruction || '单张主视角，优先清晰展示整体空间结构、主色调、关键道具和可供角色行动的区域。'
  });
}

async function generateSceneEnvironment(sceneKey, options = {}) {
  const { rethrow = false, view = null, single = false } = options;
  if (!view && !single) {
    return generateSceneEnvironmentViews(sceneKey, { rethrow });
  }
  const scene = findSceneByKey(sceneKey);
  if (!scene) {
    showNotif('找不到对应场景', 'error');
    return;
  }
  scene.envStatus = 'running';
  scene.envError = null;
  renderScenePackSummary();

  try {
    const prompt = await buildSceneEnvironmentPrompt(scene, view);
    if (view) {
      scene.envViewPrompts = scene.envViewPrompts || {};
      scene.envViewPrompts[view.key] = prompt;
    } else {
      scene.envPrompt = prompt;
    }
    MVStudio.promptVault?.render();
    const imgBase64 = await callNanoBanana(prompt);
    if (view) {
      scene.envViews = (scene.envViews || []).filter(item => item.key !== view.key);
      scene.envViews.push({ key: view.key, label: view.label, image: imgBase64, updatedAt: new Date().toISOString() });
      scene.envViews.sort((a, b) => ENVIRONMENT_VIEW_PRESETS.findIndex(v => v.key === a.key) - ENVIRONMENT_VIEW_PRESETS.findIndex(v => v.key === b.key));
      if (!scene.envImage && view.key === 'wide') scene.envImage = imgBase64;
    } else {
      scene.envImage = imgBase64;
    }
    scene.envStatus = 'done';
    scene.envStale = false;
    scene.envUpdatedAt = new Date().toISOString();
    markSceneStoryboardsStale(scene);
    saveImageToServer(imgBase64, `environment_${scene.name || scene.id || 'scene'}${view ? '_' + view.key : ''}`, 'jpg', 'environment');
    renderScenePackSummary();
    renderSegmentsList();
    renderStoryboardSegments();
    updateStoryGateUi?.();
    MVStudio.promptVault?.render();
    showNotif(`${scene.name || scene.id} ${view ? view.label : '环境参考图'}已生成`, 'success');
    await persistProjectNow('环境参考图已生成');
  } catch(e) {
    scene.envStatus = 'error';
    scene.envError = e.message;
    renderScenePackSummary();
    updateStoryGateUi?.();
    showNotif('环境图生成失败：' + e.message, 'error');
    if (rethrow) throw e;
  }
}

async function generateSceneEnvironmentViews(sceneKey, options = {}) {
  const { rethrow = false } = options;
  const scene = findSceneByKey(sceneKey);
  if (!scene) {
    showNotif('找不到对应场景', 'error');
    return;
  }
  if (scene.envStatus === 'running') {
    showNotif('环境图正在生成中，请稍候', 'info');
    return;
  }
  let done = 0, failed = 0;
  for (const view of ENVIRONMENT_VIEW_PRESETS) {
    try {
      await generateSceneEnvironment(sceneKey, { rethrow: true, view });
      done++;
    } catch(e) {
      failed++;
    }
  }
  showNotif(`${scene.name || scene.id} 多视角环境图完成：${done} 张成功${failed ? '，' + failed + ' 张失败' : ''}`, failed ? 'error' : 'success');
  if (failed && rethrow) throw new Error('部分环境视角生成失败');
}

async function generateAllSceneEnvironments() {
  const scenes = state.scenePack || [];
  if (!scenes.length) {
    showNotif('请先生成故事与场景包', 'error');
    return;
  }
  if (_environmentBatchRunning || scenes.some(scene => scene.envStatus === 'running')) {
    showNotif('环境图正在生成中，请稍候', 'info');
    return;
  }
  _environmentBatchRunning = true;
  renderScenePackSummary();
  let done = 0, failed = 0;
  const totalImages = scenes.length * ENVIRONMENT_VIEW_PRESETS.length;
  showNotif(`将为 ${scenes.length} 个主场景生成 ${totalImages} 张环境图`, 'info');
  try {
    for (const scene of scenes) {
      try {
        await generateSceneEnvironmentViews(scene.id || scene.name, { rethrow: true });
        done++;
      } catch(e) {
        failed++;
      }
    }
    showNotif(`环境图完成：${done} 个场景成功，目标共 ${totalImages} 张${failed ? '，' + failed + ' 个场景失败' : ''}`, failed ? 'error' : 'success');
  } finally {
    _environmentBatchRunning = false;
    renderScenePackSummary();
    updateStoryGateUi?.();
  }
}

function downloadSceneEnvironment(sceneKey) {
  const scene = findSceneByKey(sceneKey);
  if (!scene?.envImage) return;
  const a = document.createElement('a');
  a.href = 'data:image/jpeg;base64,' + scene.envImage;
  a.download = `environment_${scene.name || scene.id || 'scene'}_${state.songTitle || 'mv'}.jpg`;
  a.click();
}

function escapeEnvironmentHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSegmentEnvironmentRefHtml(seg, options = {}) {
  const { allowGenerate = false, compact = false } = options;
  const scene = getSegmentScene(seg);
  const ref = getSegmentEnvironmentRef(seg);
  const sceneLabel = scene?.name || seg.sceneName || '未指定场景';
  const isFallback = ref?.scene && scene && ref.scene !== scene;
  const imageHtml = ref?.image
    ? `<img data-zoomable src="data:image/jpeg;base64,${ref.image}" title="${escapeEnvironmentHtml(ref.scene?.name || sceneLabel)}" style="width:100%;height:100%;object-fit:cover;cursor:zoom-in;" />`
    : `<span style="font-size:11px;color:var(--text-muted);">未生成环境图</span>`;
  const generateBtn = allowGenerate && scene
    ? `<button class="btn btn-ghost" style="font-size:11px;padding:5px 10px;" data-mv-action="generateSceneEnvironment" data-mv-args="${actionArgs([scene.id || scene.name])}">${scene.envImage ? '重生成' : '生成环境图'}</button>`
    : '';
  return `
    <div style="${compact ? '' : 'margin-bottom:12px;'} padding:8px 10px; background:var(--bg); border:1px solid var(--border); border-radius:6px;">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:6px;">
        <div style="font-size:11px;color:var(--gold);">环境参考图 · ${escapeEnvironmentHtml(sceneLabel)}${isFallback ? '（回退参考）' : ''}</div>
        ${generateBtn}
      </div>
      <div style="width:100%;aspect-ratio:16/9;background:var(--bg3);border:1px solid var(--border);border-radius:6px;overflow:hidden;display:flex;align-items:center;justify-content:center;">
        ${imageHtml}
      </div>
      ${(seg.environmentChange || seg.scenePurpose) ? `<div style="font-size:11px;color:var(--text-muted);line-height:1.5;margin-top:6px;">${escapeEnvironmentHtml(seg.environmentChange || seg.scenePurpose)}</div>` : ''}
    </div>
  `;
}

function renderSegmentEnvironmentChipHtml(seg, options = {}) {
  const { allowGenerate = false } = options;
  const scene = getSegmentScene(seg);
  const ref = getSegmentEnvironmentRef(seg);
  const anchor = buildSegmentEnvironmentAnchor(seg, ref);
  const sceneLabel = anchor.sceneLabel;
  const title = ref?.image
    ? `环境锚点：${anchor.summary}`
    : scene
      ? `未生成环境参考图：${anchor.summary}`
      : '未指定环境参考图';
  const thumb = ref?.image
    ? `<img src="data:image/jpeg;base64,${ref.image}" style="width:18px;height:18px;border-radius:50%;object-fit:cover;border:1px solid var(--gold);" />`
    : `<span style="width:18px;height:18px;border-radius:50%;background:var(--bg3);border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;font-size:10px;color:var(--gold);">＋</span>`;
  const actionAttrs = allowGenerate && scene && !ref?.image
    ? ` data-mv-action="generateSceneEnvironment" data-mv-stop="true" data-mv-args="${actionArgs([scene.id || scene.name])}"`
    : '';
  const compactArea = anchor.localArea.length > 18 ? anchor.localArea.slice(0, 18) + '…' : anchor.localArea;
  const text = ref?.image ? `${sceneLabel} / ${anchor.viewLabel}` : (scene ? `生成环境（${ENVIRONMENT_VIEW_PRESETS.length}张）` : '无环境');
  const areaHtml = ref?.image
    ? `<span style="font-size:10px;color:var(--text-muted);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeEnvironmentHtml(compactArea)}</span>`
    : '';
  return `<span class="char-chip${ref?.image ? ' selected' : ''}" title="${escapeEnvironmentHtml(title)}"${actionAttrs}>${thumb}${escapeEnvironmentHtml(text)}${areaHtml}</span>`;
}
