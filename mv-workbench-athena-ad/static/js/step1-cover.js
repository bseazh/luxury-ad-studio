// ── Step 1: Suno cover / upload helpers ───────────────────────────────────

function selectStep1Mode(mode) {
  document.getElementById('step1ModeChoice').style.display    = mode ? 'none'     : 'flex';
  document.getElementById('step1PanelGenerate').style.display = mode === 'generate' ? '' : 'none';
  document.getElementById('step1PanelCover').style.display    = mode === 'cover'    ? '' : 'none';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function selectSunoMode(mode) {
  document.getElementById('sunoModeChoice').style.display       = mode ? 'none' : 'flex';
  document.getElementById('sunoTabPanelGenerate').style.display = mode === 'generate' ? '' : 'none';
  document.getElementById('sunoTabPanelCover').style.display    = mode === 'cover'    ? '' : 'none';
  if (mode === 'cover') syncCoverInputsFromSongContext();
}

function switchSunoTab(tab) { selectSunoMode(tab); }

const _coverIdeaChipSelection = { mood: [], scene: [], rhythm: [] };
const _coverIdeaChipClasses = { mood: 'cover-chip-mood', scene: 'cover-chip-scene', rhythm: 'cover-chip-rhythm' };
const _coverIdeaLabels = { mood: '心情', scene: '场景', rhythm: '节奏' };

function updateCoverLyricCount() {
  const txt = document.getElementById('coverLyricsEdit').value;
  const lines = txt.split('\n').filter(l => l.trim() && !l.trim().startsWith('['));
  const secs = Math.round(lines.length * 10);
  document.getElementById('coverLyricLineCount').textContent = `${lines.length} 行 ≈ ${secs}s`;
  state.coverLyrics = txt;
  scheduleAutoSave('Cover 歌词已修改');
}

function useCoverIdea(text) {
  document.getElementById('coverLyricIdea').value = text;
}

function toggleCoverIdeaChip(group, value) {
  if (!_coverIdeaChipSelection[group] || !value) return;
  const list = _coverIdeaChipSelection[group];
  const exists = list.includes(value);
  _coverIdeaChipSelection[group] = exists ? list.filter(item => item !== value) : [...list, value];
  renderCoverIdeaFromChips();
  syncCoverIdeaChipHighlights();
}

function renderCoverIdeaFromChips() {
  const ideaEl = document.getElementById('coverLyricIdea');
  if (!ideaEl) return;
  const lines = ['mood', 'scene', 'rhythm']
    .map(group => {
      const values = _coverIdeaChipSelection[group] || [];
      return values.length ? `${_coverIdeaLabels[group]}：${values.join('、')}` : '';
    })
    .filter(Boolean);
  ideaEl.value = lines.join('\n');
}

function syncCoverIdeaChipHighlights() {
  Object.entries(_coverIdeaChipClasses).forEach(([group, className]) => {
    const selected = _coverIdeaChipSelection[group] || [];
    document.querySelectorAll(`.${className}`).forEach(chip => {
      const args = chip.dataset.mvArgs;
      if (!args) return;
      let chipValue = '';
      try { chipValue = JSON.parse(args)[1] || ''; } catch(e) { return; }
      setChipSelected(chip, selected.includes(chipValue));
    });
  });
}

function escapeCoverHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function applyCoverTitle(title) {
  const titleInput = document.getElementById('coverTitle');
  if (!titleInput) return;
  titleInput.value = title || '';
  state.coverTitle = titleInput.value.trim();
  scheduleAutoSave('Cover 歌名已修改');
}

function renderCoverTitleOptions(options = []) {
  const wrap = document.getElementById('coverTitleOptions');
  if (!wrap) return;
  const titles = [...new Set((options || []).map(t => String(t || '').trim()).filter(Boolean))].slice(0, 5);
  if (!titles.length) {
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    return;
  }
  wrap.style.display = 'flex';
  wrap.innerHTML = titles.map(title => `
    <button class="btn btn-ghost" style="padding:4px 10px; font-size:12px;" data-mv-action="applyCoverTitle" data-mv-args="${actionArgs([title])}">
      ${escapeCoverHtml(title)}
    </button>
  `).join('');
}

function looksLikeCoverFileTitle(title, fileName = '') {
  const text = String(title || '').trim();
  if (!text) return true;
  const stem = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  if (stem && text === stem) return true;
  return /\.\d{2}\.\d{2}|kanna|mp3|wav|m4a|开场|BGM/i.test(text);
}

function fallbackCoverTitleFromLyrics(lyrics, idea = '') {
  const source = `${lyrics || ''}\n${idea || ''}`
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !/^\[.+\]$/.test(line))
    .join(' ');
  const cleaned = source
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9\s]/g, ' ')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned) return '一分钟翻唱';
  return cleaned.slice(0, 6);
}

function syncCoverInputsFromSongContext(force = false) {
  const ideaEl = document.getElementById('coverLyricIdea');
  const styleEl = document.getElementById('coverStyleInput');
  const titleEl = document.getElementById('coverTitle');
  const sourceLyrics = document.getElementById('sunoLyrics')?.value?.trim() || state.lyrics || state.selectedPlan?.lyrics || '';
  const sourceStyle = document.getElementById('sunoStyleTags')?.value?.trim() || state.songStyle || state.selectedPlan?.style || '';
  if (ideaEl && (force || !ideaEl.value.trim())) {
    const plan = state.selectedPlan || {};
    const ideaParts = [
      plan.title ? `歌名：${plan.title}` : '',
      plan.vibe ? `情绪：${plan.vibe}` : '',
      state.songKeywords ? `创作关键词：${state.songKeywords}` : '',
      sourceLyrics ? `参考歌词：\n${sourceLyrics}` : ''
    ].filter(Boolean);
    ideaEl.value = ideaParts.join('\n\n');
  }
  if (styleEl && (force || !styleEl.value.trim())) {
    styleEl.value = sourceStyle;
    syncCoverChipHighlights();
  }
  if (titleEl && (force || !titleEl.value.trim())) {
    titleEl.value = state.selectedPlan?.title || state.songTitle || titleEl.value;
  }
}

function parseStyleTags(value) {
  return (value || '')
    .split(',')
    .map(t => t.trim())
    .filter(Boolean);
}

function sameStyleTag(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function setChipSelected(el, selected) {
  if (!el) return;
  el.style.background = selected ? 'var(--gold)' : 'var(--bg3)';
  el.style.color = selected ? '#1a1a1a' : 'var(--text-dim)';
  el.style.borderColor = selected ? 'var(--gold)' : 'var(--border)';
}

function toggleTagInInput(input, tag) {
  if (!input || !tag) return [];
  const tags = parseStyleTags(input.value);
  const exists = tags.some(t => sameStyleTag(t, tag));
  const next = exists ? tags.filter(t => !sameStyleTag(t, tag)) : [...tags, tag];
  input.value = next.join(', ');
  return next;
}

function handleCoverDrop(e) {
  e.preventDefault();
  document.getElementById('coverUploadArea').classList.remove('drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (file) {
    document.getElementById('coverMp3File').files = e.dataTransfer.files;
    onCoverFileChange({files: e.dataTransfer.files});
  }
}

async function generateCoverLyrics() {
  const idea = document.getElementById('coverLyricIdea')?.value?.trim() || '';
  const styleInput = document.getElementById('coverStyleInput').value.trim();
  if (!idea) { showNotif('请先写下歌词想表达的内容', 'error'); return; }
  const btn = document.getElementById('coverLyricsBtn');
  const loading = document.getElementById('coverLyricsLoading');
  btn.style.display = 'none';
  loading.style.display = '';
  try {
    const body = { idea, style: styleInput, maxDuration: 60 };
    const data = await MVStudioAPI.suno.generateCoverLyrics(body);
    document.getElementById('coverLyricsEdit').value = data.lyrics;
    document.getElementById('coverLyricsPreview').style.display = '';
    updateCoverLyricCount();
    // Auto-fill title from Gemini-generated song name
    const titleInput = document.getElementById('coverTitle');
    if (titleInput && !titleInput.value.trim()) {
      titleInput.value = data.title || idea.slice(0, 12).replace(/[，。、！？,.!?\s]+$/, '');
    }
    state.coverLyrics = data.lyrics || '';
    state.coverStyle = styleInput;
    state.coverTitle = titleInput?.value?.trim() || '';
    renderCoverTitleOptions(data.titleOptions || (data.title ? [data.title] : []));
    await persistProjectNow('Cover 歌词与歌名已保存');
  } catch(e) {
    showNotif('生成歌词失败: ' + e.message, 'error');
  } finally {
    btn.style.display = '';
    loading.style.display = 'none';
  }
}

function toggleGenChip(el, tag) {
  const input = document.getElementById('sunoStyleTags');
  const nextTags = toggleTagInInput(input, tag);
  setChipSelected(el, nextTags.some(t => sameStyleTag(t, tag)));
  state.songStyle = input.value.trim();
  syncGenChipHighlights();
  scheduleAutoSave('Suno 曲风标签已修改');
}

function syncGenChipHighlights() {
  const input = document.getElementById('sunoStyleTags');
  if (!input) return;
  const tags = parseStyleTags(input.value);
  document.querySelectorAll('.style-chip[data-mv-action="toggleGenChip"]').forEach(chip => {
    const args = chip.dataset.mvArgs;
    if (!args) return;
    let chipTag = '';
    try { chipTag = JSON.parse(args)[0] || ''; } catch(e) { return; }
    const matched = tags.some(t => sameStyleTag(t, chipTag));
    setChipSelected(chip, matched);
  });
}

function onCoverFileChange(input) {
  const f = input.files[0];
  document.getElementById('coverFileName').textContent = f ? f.name : '点击选择文件...';
  if (f && !document.getElementById('coverTitle').value) {
    document.getElementById('coverTitle').value = f.name.replace(/\.[^.]+$/, '');
  }
  const playerWrap = document.getElementById('coverAudioPlayer');
  const audioEl = document.getElementById('coverAudioPreview');
  if (f) {
    const url = URL.createObjectURL(f);
    audioEl.src = url;
    playerWrap.style.display = '';
    validateCoverAudioDuration(f, input);
  } else {
    audioEl.src = '';
    playerWrap.style.display = 'none';
  }
}

function toggleCoverChip(el, tag) {
  const input = document.getElementById('coverStyleInput');
  const nextTags = toggleTagInInput(input, tag);
  setChipSelected(el, nextTags.some(t => sameStyleTag(t, tag)));
  syncCoverChipHighlights();
  state.coverStyle = input.value.trim();
  scheduleAutoSave('Cover 风格标签已修改');
}

function syncCoverChipHighlights() {
  const input = document.getElementById('coverStyleInput');
  if (!input) return;
  const tags = parseStyleTags(input.value);
  document.querySelectorAll('.style-chip[data-mv-action="toggleCoverChip"]').forEach(chip => {
    const args = chip.dataset.mvArgs;
    if (!args) return;
    let chipTag = '';
    try { chipTag = JSON.parse(args)[0] || ''; } catch(e) { return; }
    setChipSelected(chip, tags.some(t => sameStyleTag(t, chipTag)));
  });
}

async function submitCoverSong() {
  const audioFile = document.getElementById('coverMp3File')?.files?.[0];
  if (!audioFile) {
    showNotif('请先上传本地 mp3。', 'error');
    return;
  }
  let sourceDuration = 0;
  try {
    sourceDuration = await ensureCoverAudioDuration(audioFile);
  } catch (e) {
    showNotif(e.message, 'error');
    return;
  }

  const rawLyrics = document.getElementById('coverLyricsEdit')?.value?.trim() || '';
  const lyrics = typeof ensureShortSunoLyrics === 'function' ? ensureShortSunoLyrics(rawLyrics) : rawLyrics;
  const style = document.getElementById('coverStyleInput').value.trim();
  let title = document.getElementById('coverTitle').value.trim() || '';
  if (looksLikeCoverFileTitle(title, audioFile.name)) {
    title = state.coverTitle || fallbackCoverTitleFromLyrics(lyrics, document.getElementById('coverLyricIdea')?.value || '');
    applyCoverTitle(title);
  }
  title = title || '一分钟翻唱';
  const model = document.getElementById('coverModel').value;
  const instrumental = document.getElementById('coverInstrumental').checked;
  const lyricLines = lyrics.split('\n').filter(l => {
    const t = l.trim();
    return t && !(t.startsWith('[') && t.endsWith(']'));
  });
  if (lyricLines.length < 3) {
    showNotif('请先生成或填写 4-5 行 Cover 短歌词，再提交翻唱。', 'error');
    return;
  }
  state.coverLyrics = lyrics;
  state.coverStyle = style;
  state.coverTitle = title;
  state.coverClips = [];
  state.coverAdoptedIdx = 0;
  await persistProjectNow('Cover 提交内容已保存');

  const btn = document.getElementById('coverBtn');
  const loadEl = document.getElementById('coverLoading');
  btn.disabled = true;
  loadEl.style.display = 'block';
  const resultEl = document.getElementById('coverSunoResult');
  const clipListEl = document.getElementById('coverSunoClipList');
  const hintEl = document.getElementById('coverSunoResultHint');
  if (resultEl) resultEl.style.display = 'block';
  if (clipListEl) clipListEl.innerHTML = '';
  if (hintEl) hintEl.textContent = '新的翻唱任务已开始，正在等待 Suno 返回...';
  const stopProgress = startGenProgress(
    null,
    document.getElementById('coverProgressBar'),
    document.getElementById('coverProgressPct'),
    document.getElementById('coverProgressLabel'),
    90000
  );

  try {
    document.getElementById('coverProgressLabel').textContent = '上传音频...';
    showNotif(sourceDuration > 60 ? '原曲超过 60 秒，将在浏览器内截取约 60 秒再提交翻唱。' : '正在上传音频到 Suno 临时托管...', 'info');
    const uploadFile = await prepareCoverAudioForUpload(audioFile, sourceDuration);
    const uploadUrl = await uploadCoverAudioToTemporaryUrl(uploadFile, audioFile);
    log('info', 'Suno Cover', `上传完成 model=${model} customMode=true source=${formatCoverDuration(sourceDuration)} title=${title}`);

    document.getElementById('coverProgressLabel').textContent = '提交翻唱...';
    const submitData = await MVStudioAPI.suno.uploadCover({
      uploadUrl,
      style,
      prompt: lyrics,
      title,
      model,
      customMode: true,
      instrumental,
      negativeTags: 'long intro, long outro, extended instrumental, instrumental break, guitar solo, bridge, second verse, repeated chorus, double chorus, long song, over 60 seconds, over 90 seconds, under 45 seconds, fade out, continue singing, extra verse',
      styleWeight: 0.65,
      weirdnessConstraint: 0.2,
      audioWeight: 0.95
    });
    if (!submitData.ok) throw new Error(submitData.error || '提交失败');

    const taskId = submitData.taskId;
    log('ok', 'Suno Cover', `任务已提交 taskId=${taskId}`);
    document.getElementById('coverProgressLabel').textContent = '生成中...';

    let clips = [];
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 5000));
      const pollData = await MVStudioAPI.suno.status(taskId);
      const clipCount = pollData.audio_urls?.length || 0;
      log('info', 'Suno Cover', `轮询 #${i + 1}: ${pollData.status} durations=${(pollData.durations || []).join(',') || '-'} urls=${clipCount}`);
      if (shouldUseSunoPollResult(pollData)) {
        clips = buildSunoClipsFromPoll(pollData, title).map(clip => ({
          ...clip,
          duration: clip.duration || 120,
        }));
        break;
      }
      if (pollData.status === 'FAILED' || pollData.status === 'CANCELED') throw new Error('生成失败：' + pollData.status);
    }
    if (!clips.length) throw new Error('超时，请稍后重试');

    stopProgress(true);
    renderSunoClips(clips, { listId: 'coverSunoClipList', resultId: 'coverSunoResult', prefix: 'cover_' });
    await persistProjectNow('Cover 音频结果已保存');
    if (clips.length < SUNO_EXPECTED_CLIPS) {
      showNotif(`Suno 本次只返回 ${clips.length} 个翻唱版本，已先展示可用版本`, 'error');
    } else {
      showNotif('翻唱生成完成！', 'success');
    }
    autoDownloadAndTranscribe({
      audio_urls: clips.map(c => c.audio_url),
      titles: clips.map(c => c.title),
      image_urls: clips.map(c => c.image_url),
      durations: clips.map(c => c.duration)
    }, 'cover_');
  } catch(e) {
    stopProgress(false);
    showNotif('翻唱失败：' + e.message, 'error');
  } finally {
    btn.disabled = false;
    setTimeout(() => { loadEl.style.display = 'none'; }, 1600);
  }
}

async function validateCoverAudioDuration(file, input) {
  try {
    await ensureCoverAudioDuration(file);
  } catch (e) {
    showNotif(e.message, 'error');
    input.value = '';
    document.getElementById('coverFileName').textContent = '点击或拖拽上传 mp3';
  }
}

function ensureCoverAudioDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const cleanup = () => URL.revokeObjectURL(url);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number(audio.duration);
      cleanup();
      resolve(duration);
    };
    audio.onerror = () => {
      cleanup();
      reject(new Error('无法读取音频时长，请换一个 mp3 文件。'));
    };
    audio.src = url;
  });
}

function formatCoverDuration(seconds) {
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = String(total % 60).padStart(2, '0');
  return `${minutes}:${rest}`;
}

async function prepareCoverAudioForUpload(file, sourceDuration, maxDuration = 60) {
  if (!sourceDuration || sourceDuration <= maxDuration + 1) return file;
  try {
    const clipped = await clipCoverAudioInBrowser(file, maxDuration);
    showNotif(`已在浏览器内截取翻唱音频：${formatCoverDuration(sourceDuration)} → ${formatCoverDuration(maxDuration)}`, 'success');
    return clipped;
  } catch (e) {
    console.warn('[cover] browser audio clipping failed, uploading original file', e);
    showNotif('浏览器内截取失败，将上传原曲；Cover 可能仍会超过 1 分钟。', 'warning');
    return file;
  }
}

async function clipCoverAudioInBrowser(file, maxDuration = 60) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error('当前浏览器不支持 AudioContext');
  const arrayBuffer = await file.arrayBuffer();
  const audioContext = new AudioContextClass();
  try {
    const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
    const sampleRate = decoded.sampleRate;
    const frameCount = Math.min(decoded.length, Math.floor(maxDuration * sampleRate));
    const offline = new OfflineAudioContext(decoded.numberOfChannels, frameCount, sampleRate);
    const trimmed = offline.createBuffer(decoded.numberOfChannels, frameCount, sampleRate);
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      trimmed.copyToChannel(decoded.getChannelData(channel).slice(0, frameCount), channel);
    }
    const wavBlob = encodeAudioBufferToWav(trimmed);
    const stem = (file.name || 'cover-audio').replace(/\.[^.]+$/, '');
    return new File([wavBlob], `${stem}_60s.wav`, { type: 'audio/wav' });
  } finally {
    if (audioContext.close) audioContext.close().catch(() => {});
  }
}

function encodeAudioBufferToWav(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = buffer.length * blockAlign;
  const wav = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wav);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  const channels = Array.from({ length: numChannels }, (_, i) => buffer.getChannelData(i));
  for (let i = 0; i < buffer.length; i++) {
    for (let channel = 0; channel < numChannels; channel++) {
      const sample = Math.max(-1, Math.min(1, channels[channel][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([wav], { type: 'audio/wav' });
}

function writeAscii(view, offset, text) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

async function uploadCoverAudioToTemporaryUrl(file, originalFile) {
  const upData = await MVStudioAPI.suno.uploadAudio(file);
  const uploadUrl = upData.downloadUrl || upData.url;

  if (!uploadUrl) {
    throw new Error('Suno 临时托管没有返回音频链接');
  }
  if (isLocalCoverUrl(uploadUrl)) {
    throw new Error('音频还没有完成临时托管，Suno 无法读取本机地址');
  }
  if (file !== originalFile) showNotif('已上传截取后的短音频。', 'success');

  return uploadUrl;
}

function isLocalCoverUrl(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host.endsWith('.local');
  } catch {
    return false;
  }
}
