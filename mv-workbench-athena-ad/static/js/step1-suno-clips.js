// ── Step 1: Suno clips, download, lyrics transcription ────────────────────

// lyrics store: { clipIdx -> [{time, text}] }
const _lyricsStore = {};

function getClipCdnUrl(url) {
  if (!url) return '';
  if (url.includes('audiopipe.suno.ai')) {
    const m = url.match(/item_id=([a-f0-9-]+)/);
    if (m) return `https://cdn1.suno.ai/${m[1]}.mp3`;
  }
  return url;
}
const _lyricsAutoScrollPausedUntil = {};

window.addEventListener('wheel', () => {
  const now = Date.now();
  Object.keys(_lyricsAutoScrollPausedUntil).forEach(key => {
    _lyricsAutoScrollPausedUntil[key] = now + 5000;
  });
}, { passive: true });

window.addEventListener('touchmove', () => {
  const now = Date.now();
  Object.keys(_lyricsAutoScrollPausedUntil).forEach(key => {
    _lyricsAutoScrollPausedUntil[key] = now + 5000;
  });
}, { passive: true });

function inferLyricsSource(lines, fallback = 'timestamps') {
  if (!Array.isArray(lines) || !lines.length) return fallback;
  if (lines._source) return lines._source;
  const timed = lines.some(line => Number(line?.time || 0) > 0);
  return timed ? fallback : 'estimated';
}

function setLyricsStoreEntry(storeKey, lines, source) {
  if (!Array.isArray(lines)) return;
  _lyricsStore[storeKey] = lines;
  _lyricsStore[storeKey]._source = source || inferLyricsSource(lines);
  syncLyricsStoreState();
}

function syncLyricsStoreState() {
  const snapshot = {};
  for (const [key, lines] of Object.entries(_lyricsStore)) {
    if (!Array.isArray(lines)) continue;
    snapshot[key] = {
      lines: lines.map(line => ({ ...line })),
      source: inferLyricsSource(lines),
    };
  }
  state.lyricsStore = snapshot;
}

function normalizedKnownLyrics(prefix, clipIdx) {
  const refInput = document.getElementById(`${prefix}refLyricsInput_${clipIdx}`);
  const manual = refInput?.value?.trim() || '';
  if (manual) return manual;
  return prefix ? (state.coverLyrics || '').trim() : '';
}

function estimateTimedLyricsFromText(text, duration = 60) {
  const rawLines = String(text || '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  const lyricCount = rawLines.filter(line => !/^\[.+\]$/.test(line)).length || 1;
  const step = Number(duration || 60) / lyricCount;
  let lyricIdx = 0;
  return rawLines.map(line => {
    const isSection = /^\[.+\]$/.test(line);
    const time = Math.round((isSection ? lyricIdx : lyricIdx++) * step * 10) / 10;
    return { time, text: line };
  });
}

function applyTimedLyrics(storeKey, lines, source, clipIdx, prefix, duration) {
  setLyricsStoreEntry(storeKey, lines, source);
  renderLyricsPanel(clipIdx, prefix);
  const isCover = !!prefix;
  const currentAdopted = isCover ? (state.coverAdoptedIdx ?? 0) : (state.adoptedClipIdx ?? 0);
  if (clipIdx === currentAdopted) {
    state.timedLyrics = lines;
    state.timedLyricsOnly = lines.filter(l => !/^\[.+\]$/.test(l.text || ''));
    state.timedLyricsSource = source;
    if (duration && duration > 10) state.songDuration = Math.round(duration);
    updateStep3LyricsStatus();
  }
  document.getElementById('step1NextBtn').disabled = false;
}

function restoreLyricsStoreFromState() {
  Object.keys(_lyricsStore).forEach(k => delete _lyricsStore[k]);
  const saved = state.lyricsStore || {};
  for (const [key, value] of Object.entries(saved)) {
    if (Array.isArray(value)) {
      const source = inferLyricsSource(value);
      _lyricsStore[key] = value;
      _lyricsStore[key]._source = source;
    } else if (value && Array.isArray(value.lines)) {
      _lyricsStore[key] = value.lines;
      _lyricsStore[key]._source = value.source || inferLyricsSource(value.lines);
    }
  }
  syncLyricsStoreState();
}

function refreshRenderedLyricsState(prefix = '') {
  const clips = prefix ? (state.coverClips || []) : (state.sunoClips || []);
  clips.forEach((clip, i) => {
    const storeKey = prefix + i;
    const lines = _lyricsStore[storeKey];
    const statusEl = document.getElementById(`${prefix}lyricsStatus_${i}`);
    if (lines?.length) {
      const cdnUrl = getClipCdnUrl(clip?.audio_url || '');
      const dur = clip?.duration || state.songDuration || 90;
      const title = clip?.title || '';
      if (statusEl) statusEl.innerHTML = `✓ 歌词已就绪（${lines.length} 行） <button class="btn btn-ghost" style="font-size:10px;padding:2px 8px;margin-left:4px;" data-mv-action="retryFetchLyrics" data-mv-args="${actionArgs([i, cdnUrl, title, dur, prefix])}">重新获取</button>`;
      renderLyricsPanel(i, prefix);
    } else if (statusEl) {
      statusEl.innerHTML = '未识别歌词';
    }
  });
}

function renderSunoClips(clips, opts) {
  const listId = opts?.listId || 'sunoClipList';
  const resultId = opts?.resultId || 'sunoResult';
  const prefix = opts?.prefix || '';
  const isCover = !!prefix;

  if (isCover) {
    state.coverClips = clips;
  } else {
    state.sunoClips = clips;
  }

  const clipList = document.getElementById(listId);
  const rawAdoptedIdx = isCover ? (state.coverAdoptedIdx ?? 0) : (state.adoptedClipIdx ?? 0);
  const isAcceptableCoverDuration = (clip) => {
    const seconds = Number(clip?.duration || 0);
    return !seconds || (seconds >= 45 && seconds <= 90);
  };
  const firstAcceptableIdx = isCover ? clips.findIndex(isAcceptableCoverDuration) : -1;
  const adoptedIdx = isCover
    ? (isAcceptableCoverDuration(clips[rawAdoptedIdx]) ? rawAdoptedIdx : firstAcceptableIdx)
    : rawAdoptedIdx;
  clipList.innerHTML = clips.map((clip, i) => {
    const { audio_url: url, title, image_url: imgUrl, duration } = clip;
    const isAdopted = i === adoptedIdx;
    const seconds = Number(duration || 0);
    const isTooShort = isCover && seconds > 0 && seconds < 45;
    const isTooLong = isCover && seconds > 90;
    const isOutOfRange = isTooShort || isTooLong;
    const p = prefix;
    return `<div style="border:1px solid ${isAdopted ? 'var(--gold)' : 'var(--border)'}; border-radius:10px; padding:14px; background:${isAdopted ? 'rgba(232,197,71,0.04)' : 'var(--bg2)'};" id="${p}sunoClip_${i}">
      <div style="display:flex; gap:14px; align-items:flex-start;">
        ${imgUrl ? `<img src="${imgUrl}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" style="width:72px; height:72px; border-radius:8px; object-fit:cover; flex-shrink:0; box-shadow:0 2px 8px rgba(0,0,0,0.3);" /><div style="width:72px;height:72px;border-radius:8px;background:var(--bg3);display:none;align-items:center;justify-content:center;font-size:28px;flex-shrink:0;">♪</div>` : `<div style="width:72px;height:72px;border-radius:8px;background:var(--bg3);display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0;">♪</div>`}
        <div style="flex:1; min-width:0;">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
            <div style="font-size:14px; font-weight:700; color:var(--text);">${title}</div>
            ${isAdopted ? '<div style="font-size:10px; background:var(--gold); color:#000; padding:2px 7px; border-radius:10px; font-weight:600;">已采用</div>' : ''}
            ${isTooShort ? '<div style="font-size:10px; background:rgba(239,68,68,0.14); color:var(--error); padding:2px 7px; border-radius:10px; font-weight:600;">低于 45 秒</div>' : ''}
            ${isTooLong ? '<div style="font-size:10px; background:rgba(239,68,68,0.14); color:var(--error); padding:2px 7px; border-radius:10px; font-weight:600;">超出 90 秒</div>' : ''}
          </div>
          ${isOutOfRange ? '<div style="font-size:11px; color:var(--error); margin-bottom:6px;">这版不在 45-90 秒目标范围内，不建议采用。请再生成一次，或换更明确结尾的源音频。</div>' : ''}
          <audio id="${p}sunoAudio_${i}" controls style="width:100%; height:36px;" src="${url}" data-clip-idx="${i}" data-prefix="${p}"></audio>
        </div>
      </div>
      <div style="display:flex; gap:8px; margin-top:12px; flex-wrap:wrap; align-items:center;">
        <button class="btn ${isAdopted ? 'btn-primary' : 'btn-ghost'}" style="font-size:12px; padding:6px 16px;" id="${p}sunoAdoptBtn_${i}" data-mv-action="adoptSunoClip" data-mv-args="${actionArgs([i, url, title, duration || 0, p])}">
          ${isAdopted ? '✓ 已采用' : '采用此版本'}
        </button>
        <button class="btn btn-ghost" style="font-size:12px; padding:6px 16px;" data-mv-action="toggleRefLyrics" data-mv-args="${actionArgs([i, p])}">✎ 参考歌词</button>
        <span id="${p}lyricsStatus_${i}" style="font-size:11px; color:var(--text-dim);">⏳ 歌词识别中...</span>
      </div>
      <div id="${p}refLyricsPanel_${i}" style="display:none; margin-top:10px;">
        <div style="font-size:11px; color:var(--text-dim); margin-bottom:4px;">参考歌词（可选）— Gemini 会以此为参照对齐时间戳，实际演唱内容以音频为准</div>
        <textarea id="${p}refLyricsInput_${i}" rows="5" style="width:100%; background:var(--bg); border:1px solid var(--border); color:var(--text); border-radius:6px; padding:8px 10px; font-size:12px; font-family:inherit; resize:vertical; line-height:1.6;" placeholder="粘贴歌词文本（每行一句，可包含 [主歌] 等段落标注）..."></textarea>
      </div>
      <div id="${p}lyricsPanel_${i}" style="display:none; margin-top:12px; max-height:220px; overflow-y:auto; padding:10px 12px; background:var(--bg); border-radius:8px; border:1px solid var(--border);"></div>
    </div>`;
  }).join('');
  bindSunoAudioEvents();
  document.getElementById(resultId).style.display = 'block';
  const hintId = isCover ? 'coverSunoResultHint' : 'sunoResultHint';
  const hintEl = document.getElementById(hintId);
  if (hintEl) {
    hintEl.textContent = clips.length > 1
      ? `Suno 生成了 ${clips.length} 个版本 · 选一个采用，采用后将用于后续所有步骤`
      : `Suno 本次只返回 1 个版本 · 可先采用，或重新生成再试`;
  }

  // Auto-adopt first clip
  const safeIdx = adoptedIdx >= 0 ? Math.min(adoptedIdx, Math.max(clips.length - 1, 0)) : -1;
  if (safeIdx >= 0 && clips[safeIdx]) {
    if (isCover) {
      state.coverAdoptedIdx = safeIdx;
    } else {
      state.adoptedClipIdx = safeIdx;
    }
    state.sunoAudioUrl = clips[safeIdx].audio_url;
    state.sunoTitle = clips[safeIdx].title;
    if (clips[safeIdx].duration) {
      state.songDuration = Math.round(clips[safeIdx].duration);
      const durInput = document.getElementById('songDurationInput');
      if (durInput) durInput.value = state.songDuration;
      updateSegmentCountHint(state.songDuration);
    }
    persistProjectNow('Suno 音频已更新');
  }
  refreshRenderedLyricsState(prefix);
}

function bindSunoAudioEvents() {
  document.querySelectorAll('#sunoClipList audio[data-clip-idx], #coverSunoClipList audio[data-clip-idx]').forEach(audio => {
    if (audio.dataset.mvTimeBound === 'true') return;
    audio.dataset.mvTimeBound = 'true';
    const prefix = audio.dataset.prefix || '';
    audio.addEventListener('timeupdate', () => syncLyrics(Number(audio.dataset.clipIdx), prefix));
  });
}

async function downloadSunoClip(url, title, btn) {
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '下载中...';
  try {
    const data = await MVStudioAPI.suno.download(url);
    const a = document.createElement('a');
    a.href = MVStudioAPI.media.videoFileUrl(data.filename);
    a.download = `${title}_60s.mp3`;
    a.click();
    btn.textContent = '✓ 已保存';
  } catch(e) {
    showNotif('下载失败：' + e, 'error');
    btn.textContent = orig;
  } finally {
    btn.disabled = false;
  }
}

async function adoptSunoClip(idx, url, title, duration, prefix) {
  prefix = prefix || '';
  const isCover = !!prefix;
  state.sunoAudioUrl = url;
  state.sunoTitle = title;
  if (isCover) {
    state.coverAdoptedIdx = idx;
  } else {
    state.adoptedClipIdx = idx;
  }
  // Determine duration: prefer metadata, fallback to audio element
  let dur = Math.round(Number(duration) || 0);
  if (!dur) {
    const audioEl = document.getElementById(`${prefix}sunoAudio_${idx}`);
    if (audioEl && audioEl.duration && isFinite(audioEl.duration)) {
      dur = Math.round(audioEl.duration);
    }
  }
  if (dur) {
    state.songDuration = dur;
    const durInput = document.getElementById('songDurationInput');
    if (durInput) durInput.value = state.songDuration;
    updateSegmentCountHint(state.songDuration);
  }
  const storeKey = prefix + idx;
  if (_lyricsStore[storeKey]) {
    state.timedLyrics = _lyricsStore[storeKey];
    state.timedLyricsSource = _lyricsStore[storeKey]._source || 'estimated';
    state.timedLyricsOnly = state.timedLyrics.filter(l => !/^\[.+\]$/.test(l.text || ''));
    updateStep3LyricsStatus();
  } else {
    state.timedLyrics = null;
    state.timedLyricsSource = null;
    updateStep3LyricsStatus();
  }
  document.querySelectorAll(`[id^="${prefix}sunoClip_"]`).forEach((card, i) => {
    const isThis = i === idx;
    card.style.borderColor = isThis ? 'var(--gold)' : 'var(--border)';
    card.style.background = isThis ? 'rgba(232,197,71,0.04)' : 'var(--bg2)';
  });
  document.querySelectorAll(`[id^="${prefix}sunoAdoptBtn_"]`).forEach((btn, i) => {
    if (i === idx) {
      btn.className = 'btn btn-primary';
      btn.style.cssText = 'font-size:12px; padding:6px 16px;';
      btn.textContent = '✓ 已采用';
    } else {
      btn.className = 'btn btn-ghost';
      btn.style.cssText = 'font-size:12px; padding:6px 16px;';
      btn.textContent = '采用此版本';
    }
  });
  showNotif(`已采用：${title}`, 'success');
  await persistProjectNow('已采用音频版本');
  const anyLyrics = Object.keys(_lyricsStore).some(k => _lyricsStore[k]?.length);
  document.getElementById('step1NextBtn').disabled = !anyLyrics;
}

// Called after Suno generation completes — downloads all clips server-side and transcribes lyrics.
async function autoDownloadAndTranscribe(pollData, prefix) {
  prefix = prefix || '';
  const urls = pollData.audio_urls || [];
  const titles = pollData.titles || [];
  const durations = pollData.durations || [];

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const title = titles[i] || `clip_${i}`;
    let duration = durations[i] || 0;
    // Try to get actual duration from audio element if metadata didn't provide it
    if (!duration) {
      const audioEl = document.getElementById(`${prefix}sunoAudio_${i}`);
      if (audioEl && audioEl.duration && isFinite(audioEl.duration)) {
        duration = Math.round(audioEl.duration);
      }
    }
    if (!duration) duration = 90;
    const statusEl = document.getElementById(`${prefix}lyricsStatus_${i}`);

    let cdnUrl = getClipCdnUrl(url);
    const mId = cdnUrl.match(/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/);
    const clipId = mId ? mId[1] : '';

    const knownLyrics = normalizedKnownLyrics(prefix, i);
    if (statusEl) statusEl.innerHTML = knownLyrics ? '⏳ 对齐参考歌词...' : '⏳ 识别中...';
    const storeKey = prefix + i;
    try {
      const data = await MVStudioAPI.suno.transcribe({ audio_url: cdnUrl, clip_id: clipId, title, duration, known_lyrics: knownLyrics, project_id: state.projectId, clip_idx: i, prefix });
      if (data.ok && data.lyrics?.length) {
        applyTimedLyrics(storeKey, data.lyrics, data.source || (knownLyrics ? 'aligned' : 'timestamps'), i, prefix, duration);
        if (statusEl) statusEl.innerHTML = `✓ 歌词已就绪（${data.lyrics.length} 行） <button class="btn btn-ghost" style="font-size:10px;padding:2px 8px;margin-left:4px;" data-mv-action="retryFetchLyrics" data-mv-args="${actionArgs([i, cdnUrl, title, duration, prefix])}">重新获取</button>`;
        await persistProjectNow('歌词时间戳已就绪');
      } else {
        if (knownLyrics) {
          const fallback = estimateTimedLyricsFromText(knownLyrics, duration);
          applyTimedLyrics(storeKey, fallback, 'reference-estimated', i, prefix, duration);
          if (statusEl) statusEl.innerHTML = `✓ 使用提交歌词估算时间轴（${fallback.length} 行）`;
          await persistProjectNow('Cover 提交歌词已作为时间轴');
        } else if (statusEl) {
          if (statusEl) statusEl.innerHTML = `<span style="color:var(--error)">✗ 识别失败</span> <button class="btn btn-ghost" style="font-size:11px;padding:2px 8px;" data-mv-action="retryFetchLyrics" data-mv-args="${actionArgs([i, cdnUrl, title, duration, prefix])}">重试</button>`;
        }
      }
    } catch(e) {
      if (knownLyrics) {
        const fallback = estimateTimedLyricsFromText(knownLyrics, duration);
        applyTimedLyrics(storeKey, fallback, 'reference-estimated', i, prefix, duration);
        if (statusEl) statusEl.innerHTML = `✓ 使用提交歌词估算时间轴（${fallback.length} 行）`;
        await persistProjectNow('Cover 提交歌词已作为时间轴');
      } else if (statusEl) {
        statusEl.innerHTML = `<span style="color:var(--error)">✗ 识别失败</span> <button class="btn btn-ghost" style="font-size:11px;padding:2px 8px;" data-mv-action="retryFetchLyrics" data-mv-args="${actionArgs([i, cdnUrl, title, duration, prefix])}">重试</button>`;
      }
    }
  }
}

async function retryFetchLyrics(clipIdx, cdnUrl, title, duration, prefix) {
  prefix = prefix || '';
  // Prefer actual audio duration over passed-in metadata
  const audioEl = document.getElementById(`${prefix}sunoAudio_${clipIdx}`);
  if (audioEl && audioEl.duration && isFinite(audioEl.duration)) {
    duration = Math.round(audioEl.duration);
  }
  const statusEl = document.getElementById(`${prefix}lyricsStatus_${clipIdx}`);
  if (statusEl) statusEl.innerHTML = '⏳ 重新获取中...';
  const mId = cdnUrl.match(/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/);
  const clipId = mId ? mId[1] : '';
  const knownLyrics = normalizedKnownLyrics(prefix, clipIdx);
  const storeKey = prefix + clipIdx;
  try {
    const data = await MVStudioAPI.suno.transcribe({ audio_url: cdnUrl, clip_id: clipId, title, duration, known_lyrics: knownLyrics, project_id: state.projectId, clip_idx: clipIdx, prefix });
    if (data.ok && data.lyrics?.length) {
      applyTimedLyrics(storeKey, data.lyrics, data.source || (knownLyrics ? 'aligned' : 'timestamps'), clipIdx, prefix, duration);
      if (statusEl) statusEl.innerHTML = `✓ 歌词已就绪（${data.lyrics.length} 行） <button class="btn btn-ghost" style="font-size:10px;padding:2px 8px;margin-left:4px;" data-mv-action="retryFetchLyrics" data-mv-args="${actionArgs([clipIdx, cdnUrl, title, duration, prefix])}">重新获取</button>`;
      await persistProjectNow('歌词时间戳已更新');
    } else {
      if (knownLyrics) {
        const fallback = estimateTimedLyricsFromText(knownLyrics, duration);
        applyTimedLyrics(storeKey, fallback, 'reference-estimated', clipIdx, prefix, duration);
        if (statusEl) statusEl.innerHTML = `✓ 使用提交歌词估算时间轴（${fallback.length} 行）`;
        await persistProjectNow('Cover 提交歌词已作为时间轴');
      } else if (statusEl) {
        statusEl.innerHTML = `<span style="color:var(--error)">✗ 失败：${data.error || '未知错误'}</span> <button class="btn btn-ghost" style="font-size:11px;padding:2px 8px;" data-mv-action="retryFetchLyrics" data-mv-args="${actionArgs([clipIdx, cdnUrl, title, duration, prefix])}">再试</button>`;
      }
    }
  } catch(e) {
    if (knownLyrics) {
      const fallback = estimateTimedLyricsFromText(knownLyrics, duration);
      applyTimedLyrics(storeKey, fallback, 'reference-estimated', clipIdx, prefix, duration);
      if (statusEl) statusEl.innerHTML = `✓ 使用提交歌词估算时间轴（${fallback.length} 行）`;
      await persistProjectNow('Cover 提交歌词已作为时间轴');
    } else if (statusEl) {
      statusEl.innerHTML = `<span style="color:var(--error)">✗ 网络错误</span>`;
    }
  }
}

function toggleRefLyrics(clipIdx, prefix) {
  prefix = prefix || '';
  const panel = document.getElementById(`${prefix}refLyricsPanel_${clipIdx}`);
  if (!panel) return;
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}

async function fetchLyrics(clipIdx, audioUrl, title, duration = 120) {
  const panel = document.getElementById(`lyricsPanel_${clipIdx}`);
  panel.style.display = 'block';
  panel.innerHTML = '<div style="color:var(--text-dim); font-size:12px;">正在识别歌词，约需 20-40 秒...</div>';

  let cdnUrl = audioUrl;
  if (audioUrl.includes('audiopipe.suno.ai')) {
    const m = audioUrl.match(/item_id=([a-f0-9-]+)/);
    if (m) cdnUrl = `https://cdn1.suno.ai/${m[1]}.mp3`;
  }

  let clipId = '';
  const mId = cdnUrl.match(/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/);
  if (mId) clipId = mId[1];

  const refInput = document.getElementById(`refLyricsInput_${clipIdx}`);
  const knownLyrics = refInput?.value?.trim() || '';

  try {
    const data = await MVStudioAPI.suno.transcribe({
      audio_url: cdnUrl,
      clip_id: clipId,
      title,
      duration,
      known_lyrics: knownLyrics
    });
    if (!data.ok || !data.lyrics?.length) {
      panel.innerHTML = `<div style="color:#e74c3c; font-size:12px;">识别失败：${data.error || '无歌词返回'}</div>`;
      return;
    }
    setLyricsStoreEntry(String(clipIdx), data.lyrics, data.source || 'estimated');
    if (clipIdx === state.adoptedClipIdx) {
      state.timedLyrics = data.lyrics;
      state.timedLyricsSource = data.source || 'estimated';
      if (duration && duration > 10) state.songDuration = Math.round(duration);
      const durInput = document.getElementById('songDurationInput');
      if (durInput) durInput.value = state.songDuration;
      updateSegmentCountHint(state.songDuration);
      updateStep3LyricsStatus();
    }
    renderLyricsPanel(clipIdx);
    showNotif('歌词识别完成', 'success');
    await persistProjectNow('歌词识别完成');
  } catch(e) {
    panel.innerHTML = `<div style="color:#e74c3c; font-size:12px;">请求失败：${e.message}</div>`;
  }
}

function renderLyricsPanel(clipIdx, prefix) {
  prefix = prefix || '';
  const storeKey = prefix + clipIdx;
  const panel = document.getElementById(`${prefix}lyricsPanel_${clipIdx}`);
  if (!panel) return;
  const autoScrollKey = `${prefix}${clipIdx}`;
  _lyricsAutoScrollPausedUntil[autoScrollKey] = _lyricsAutoScrollPausedUntil[autoScrollKey] || 0;
  panel.onscroll = () => {
    _lyricsAutoScrollPausedUntil[autoScrollKey] = Date.now() + 5000;
  };
  panel.style.display = 'block';
  const lines = _lyricsStore[storeKey] || [];
  const src = lines._source === 'timestamps' ? '真实时间戳' : '估算时间戳';
  const srcColor = lines._source === 'timestamps' ? 'var(--green)' : 'var(--gold)';
  const header = `<div style="font-size:10px; color:${srcColor}; margin-bottom:6px; padding:3px 6px;">♪ ${src} · 点击歌词可跳转播放</div>`;
  panel.innerHTML = header + lines.map((l, i) => {
    const isSection = /^\[.+\]$/.test(l.text.trim());
    const timeStr = !isSection ? `<span style="font-size:10px; color:var(--text-muted); margin-right:6px; font-variant-numeric:tabular-nums;">${formatTime(l.time)}</span>` : '';
    const style = isSection
      ? 'padding:6px 6px 2px; font-size:11px; color:var(--text-muted); font-weight:600; letter-spacing:0.5px; text-transform:uppercase; cursor:default;'
      : 'padding:3px 6px; border-radius:4px; font-size:13px; color:var(--text-dim); line-height:1.7; cursor:pointer; transition:all 0.15s; display:flex; align-items:baseline;';
    const click = isSection ? '' : `data-mv-action="seekToLyric" data-mv-args="${actionArgs([clipIdx, l.time, prefix])}"`;
    return `<div id="${prefix}lyricLine_${clipIdx}_${i}" style="${style}" ${click}>${timeStr}${l.text}</div>`;
  }).join('');
}

function syncLyrics(clipIdx, prefix) {
  prefix = prefix || '';
  const storeKey = prefix + clipIdx;
  const autoScrollKey = `${prefix}${clipIdx}`;
  const audio = document.getElementById(`${prefix}sunoAudio_${clipIdx}`);
  if (!audio || !_lyricsStore[storeKey]) return;
  const t = audio.currentTime;
  const lines = _lyricsStore[storeKey];
  let activeIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\[.+\]$/.test(lines[i].text.trim())) continue;
    if (lines[i].time <= t) activeIdx = i;
  }
  lines.forEach((l, i) => {
    const el = document.getElementById(`${prefix}lyricLine_${clipIdx}_${i}`);
    if (!el || /^\[.+\]$/.test(l.text.trim())) return;
    if (i === activeIdx) {
      el.style.color = 'var(--accent, #6366f1)';
      el.style.fontWeight = '600';
      el.style.background = 'rgba(99,102,241,0.1)';
      if (Date.now() > (_lyricsAutoScrollPausedUntil[autoScrollKey] || 0)) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    } else {
      el.style.color = 'var(--text-dim)';
      el.style.fontWeight = 'normal';
      el.style.background = 'transparent';
    }
  });
}

function seekToLyric(clipIdx, time, prefix) {
  prefix = prefix || '';
  const audio = document.getElementById(`${prefix}sunoAudio_${clipIdx}`);
  if (audio) { audio.currentTime = time; audio.play(); }
}
