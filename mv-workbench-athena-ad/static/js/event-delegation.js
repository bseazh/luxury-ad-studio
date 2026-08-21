// ── Shared data-action event delegation ───────────────────────────────────

(function initMVStudioNamespace() {
  const studio = window.MVStudio = window.MVStudio || {};
  studio.actions = studio.actions || {};
  studio.registerActions = studio.registerActions || function registerActions(actions) {
    Object.assign(studio.actions, actions || {});
  };
  studio.run = studio.run || function runAction(name, ...args) {
    const target = studio.actions[name] || window[name];
    if (typeof target !== 'function') {
      throw new Error(`MVStudio action not found: ${name}`);
    }
    return target(...args);
  };
})();

function actionArgs(args = []) {
  return JSON.stringify(args)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function readPath(root, path) {
  return String(path || '').split('.').reduce((cur, part) => (cur == null ? undefined : cur[part]), root);
}

function normalizeActionArgs(action, args, trigger) {
  const text = trigger.textContent.trim();
  const label = trigger.querySelector('.style-card-label')?.textContent.trim() || '';
  const title = trigger.querySelector('.style-card-title')?.textContent.trim() || '';
  if ((action === 'toggleGenChip' || action === 'toggleCoverChip') && args[0] === '') {
    args[0] = text;
  }
  if (action === 'setCharRole' && args[0] === '') {
    args[0] = text;
  }
  if (action === 'selectCharStyle' && args[0] === '') {
    args[0] = label;
  }
  if (action === 'selectCharArtStyle' && args[0] === '') {
    const artStyleMap = {
      '写实动漫': 'anime',
      '赛博朋克': 'cyberpunk',
      '水彩插画': 'watercolor',
      '国风水墨': 'inkwash',
      '欧美漫画': 'comic',
      '3D 渲染': '3d',
      '真人写实': 'realistic',
    };
    args[0] = artStyleMap[trigger.querySelector('.art-style-name')?.textContent.trim()] || 'anime';
  }
  if (action === 'selectStoryboardGrid' && args.length === 0) {
    args[0] = Number(label) || 12;
  }
  if (action === 'selectStyle') {
    if (args[0] === '') args[0] = 'mv';
    if (args[1] === '') args[1] = label;
  }
  if (action === 'selectMvType' && args[0] === '') {
    const mvTypeByLabel = { A: 'dance', B: 'narrative', C: 'abstract', D: 'live', E: 'fashion' };
    const mvTypeByTitle = { '舞蹈卡点': 'dance', '剧情叙事': 'narrative', '情绪抽象': 'abstract', '音乐现场': 'live', '时尚大片': 'fashion' };
    args[0] = mvTypeByLabel[label] || mvTypeByTitle[title] || 'dance';
  }
  return args;
}

function parseDatasetArgs(el, key) {
  try {
    return JSON.parse(el.dataset[key] || '[]');
  } catch(e) {
    return [];
  }
}

function buildActionArgs(el, action, value) {
  let args = parseDatasetArgs(el, 'mvArgs');
  const stateArgs = parseDatasetArgs(el, 'mvStateArgs');
  const appState = window.MVStudio?.state || window.state;
  args.push(...stateArgs.map(path => readPath(appState, path)));
  if (value !== undefined) {
    const idx = Number(el.dataset.mvValueArgIndex);
    if (Number.isFinite(idx)) args.splice(idx, 0, value);
    else args.push(value);
  }
  return normalizeActionArgs(action, args, el);
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-mv-click-stop="true"]')) {
    event.stopPropagation();
  }
  const trigger = event.target.closest('[data-mv-action]');
  if (!trigger) return;
  if (trigger.dataset.mvStop === 'true') event.stopPropagation();
  if (trigger.dataset.mvPrevent !== 'false') event.preventDefault();
  const action = trigger.dataset.mvAction;
  const args = buildActionArgs(trigger, action);
  if (trigger.dataset.mvTriggerArgIndex !== undefined) {
    const idx = Number(trigger.dataset.mvTriggerArgIndex);
    args.splice(Number.isFinite(idx) ? idx : args.length, 0, trigger);
  }
  MVStudio.run(action, ...args);
});

document.addEventListener('input', (event) => {
  const trigger = event.target.closest('[data-mv-input-action]');
  if (!trigger) return;
  const action = trigger.dataset.mvInputAction;
  MVStudio.run(action, ...buildActionArgs(trigger, action, trigger.value));
});

document.addEventListener('change', (event) => {
  const trigger = event.target.closest('[data-mv-change-action]');
  if (!trigger) return;
  const action = trigger.dataset.mvChangeAction;
  const args = buildActionArgs(trigger, action);
  if (trigger.dataset.mvPassEvent === 'true') args.unshift(event);
  if (trigger.dataset.mvPassTrigger === 'true') args.unshift(trigger);
  MVStudio.run(action, ...args);
});

['dragover', 'dragleave', 'drop'].forEach(type => {
  document.addEventListener(type, (event) => {
    const key = `mv${type.charAt(0).toUpperCase()}${type.slice(1)}Action`;
    const trigger = event.target.closest(`[data-${key.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}]`);
    if (!trigger) return;
    const action = trigger.dataset[key];
    MVStudio.run(action, event, ...buildActionArgs(trigger, action));
  });
});
