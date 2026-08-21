// ── Step 5: video task submission and polling ─────────────────────────
const _activeVideoPolls = new Set();
const _activeVideoProgressStops = new Map();

function isTransientVideoStatusError(e) {
  const msg = String(e?.message || e || '');
  return /Failed to fetch|Load failed|NetworkError|ERR_CONNECTION|Network request failed|接口返回非 JSON/.test(msg);
}

function stopSegmentVideoProgress(segId, success = false) {
  const stop = _activeVideoProgressStops.get(segId);
  if (!stop) return;
  _activeVideoProgressStops.delete(segId);
  stop(success);
}

function finishSegmentVideoProgress(segId, stopProgress, success = false) {
  const trackedStop = _activeVideoProgressStops.get(segId);
  if (trackedStop && trackedStop !== stopProgress) {
    _activeVideoProgressStops.delete(segId);
    trackedStop(success);
  }
  if (typeof stopProgress === 'function') stopProgress(success);
}

function restartSegmentVideoProgress(seg, totalMs = 8 * 60 * 1000) {
  if (!seg || seg.vidStatus !== 'running') return (() => {});
  stopSegmentVideoProgress(seg.id, false);
  const stop = startVidProgress(seg.id, totalMs, seg.vidSubmittedAt);
  const wrappedStop = (success) => {
    if (_activeVideoProgressStops.get(seg.id) === wrappedStop) {
      _activeVideoProgressStops.delete(seg.id);
    }
    stop(success);
  };
  _activeVideoProgressStops.set(seg.id, wrappedStop);
  return wrappedStop;
}

async function submitSegmentVideoTask(segId, options = {}) {
  const { startProgress = true, persistReason = '' } = options;
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) return null;
  const segCharIds = seg.charIds || [seg.charId];
  const chars = segCharIds.map(id => state.characters.find(c => c.id === id)).filter(Boolean);
  if (!chars.length) chars.push(state.characters[0]);
  const primaryChar = chars[0];

  if (!primaryChar?.generatedImage) { showNotif('请先在 Step 2 为主角色生成形象图', 'error'); return; }
  if (!seg.sbImage) { showNotif('请先在 Step 4 为该段落生成故事板图', 'error'); return; }

  seg.vidStatus = 'running';
  seg.vidSubmittedAt = Date.now();
  seg.vidFilename = null;
  seg.vidError = null;
  renderVideoSegments();

  const EXPECTED_MS = 8 * 60 * 1000; // 8 minutes worst-case estimate
  const stopProgress = startProgress ? restartSegmentVideoProgress(seg, EXPECTED_MS) : (() => {});

  const prompt = await buildSegmentVideoPrompt(seg, chars);
  seg.videoPrompt = prompt;
  MVStudio.promptVault?.render();
  const envRef = typeof getSegmentEnvironmentRef === 'function' ? getSegmentEnvironmentRef(seg) : null;

  log('req', 'Video', `提交 ${seg.label} 视频任务，时长=${seg.vidDuration}s`);

  try {
    const characterRefs = chars
      .filter(c => c?.generatedImage)
      .map(c => ({
        name: c.name || '角色',
        mime: 'image/jpeg',
        base64: c.generatedImage
      }));
    const data = await MVStudioAPI.video.generate({
      storyboardBase64: seg.sbImage,
      storyboardMime: 'image/jpeg',
      characterBase64: primaryChar.generatedImage,
      characterMime: 'image/jpeg',
      characterRefs,
      environmentBase64: envRef?.image || '',
      environmentMime: 'image/jpeg',
      prompt,
      duration: seg.vidDuration || getSegmentSeconds(),
      provider: state.videoProvider || 'bailian',
      ratio: '16:9'
    });

    seg.vidTaskId = data.task_id;
    log('ok', 'Video', `${seg.label} 任务已提交 task_id=${data.task_id}`);
    await persistProjectNow(persistReason || `${seg.label} 视频任务已提交`);

    return { taskId: data.task_id, stopProgress };
  } catch(e) {
    log('err', 'Video', e.message);
    finishSegmentVideoProgress(seg.id, stopProgress, false);
    seg.vidStatus = 'error';
    seg.vidError = e.message;
    showNotif(`${seg.label} 视频生成失败：` + e.message, 'error');
    renderVideoSegments();
    await persistProjectNow(`${seg.label} 视频状态已更新`);
    throw e;
  }
}

async function generateSegmentVideo(segId) {
  const result = await submitSegmentVideoTask(segId, { startProgress: true });
  if (!result) return;
  try {
    await pollSegmentVideoTask(segId, result.taskId, result.stopProgress);
  } catch(e) {
    log('err', 'Video', e.message);
    showNotif('视频轮询失败：' + e.message, 'error');
  }
}

async function cancelSegmentVideo(segId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg?.vidTaskId || seg.vidStatus !== 'running') return;
  try {
    await MVStudioAPI.video.cancel(seg.vidTaskId);
    stopSegmentVideoProgress(seg.id, false);
    seg.vidStatus = 'canceled';
    renderVideoSegments();
    showNotif(`${seg.label} 视频任务已取消`, 'success');
    await persistProjectNow(`${seg.label} 视频任务已取消`);
  } catch(e) {
    showNotif('取消视频任务失败：' + e.message, 'error');
  }
}

async function pollSegmentVideoTask(segId, taskId, stopProgress) {
  stopProgress = stopProgress || (() => {});
  const pollKey = `${segId}:${taskId}`;
  if (_activeVideoPolls.has(pollKey)) return;
  _activeVideoPolls.add(pollKey);
  const seg = state.segments.find(s => s.id === segId);
  if (!seg) {
    _activeVideoPolls.delete(pollKey);
    return;
  }
  try {
    let transientErrors = 0;
    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 15000));
      if (seg.vidStatus === 'canceled') {
        finishSegmentVideoProgress(seg.id, stopProgress, false);
        return;
      }
      try {
        const data = await MVStudioAPI.video.status(taskId);
        transientErrors = 0;
        log('info', 'Video', `${seg.label} 轮询 ${i+1}: ${data.status}`);

        if (data.status === 'SUCCEEDED' && !data.filename) {
          if (data.download_error) {
            finishSegmentVideoProgress(seg.id, stopProgress, false);
            seg.vidStatus = 'error';
            seg.vidError = '视频已生成但下载到本地失败：' + data.download_error + (data.video_url ? '（可用原始链接手动下载：' + data.video_url + '）' : '');
            seg.vidVideoUrl = data.video_url || null;
            seg.vidSubmittedAt = null;
            renderVideoSegments();
            await persistProjectNow(`${seg.label} 视频下载失败`);
            return;
          }
          log('info', 'Video', `${seg.label} 已生成，等待服务器下载文件...`);
          continue;
        }
        if (data.status === 'SUCCEEDED' && data.filename) {
          finishSegmentVideoProgress(seg.id, stopProgress, true);
          seg.vidStatus = 'done';
          seg.vidFilename = data.filename;
          seg.vidSubmittedAt = null;
          seg.vidError = null;
          renderVideoSegments();
          log('ok', 'Video', `${seg.label} 视频完成：` + data.filename);
          showNotif(`${seg.label} 视频生成完成！`, 'success');
          await persistProjectNow(`${seg.label} 视频已完成`);
          return;
        }
        if (data.status === 'CANCELED') {
          finishSegmentVideoProgress(seg.id, stopProgress, false);
          seg.vidStatus = 'canceled';
          seg.vidSubmittedAt = null;
          renderVideoSegments();
          await persistProjectNow(`${seg.label} 视频已取消`);
          return;
        }
        if (data.status === 'FAILED') {
          throw new Error('任务失败：' + JSON.stringify(data.detail || {}));
        }
        if (data.status === 'TIMEOUT') {
          finishSegmentVideoProgress(seg.id, stopProgress, false);
          seg.vidStatus = 'error';
          seg.vidError = data.error || '服务器轮询超时（20分钟），请稍后刷新查看';
          seg.vidSubmittedAt = null;
          renderVideoSegments();
          await persistProjectNow(`${seg.label} 视频轮询超时`);
          return;
        }
      } catch(e) {
        if (e.message.includes('任务失败')) {
          finishSegmentVideoProgress(seg.id, stopProgress, false);
          seg.vidStatus = 'error';
          seg.vidError = e.message;
          seg.vidSubmittedAt = null;
          renderVideoSegments();
          await persistProjectNow(`${seg.label} 视频失败`);
          throw e;
        }
        if (isTransientVideoStatusError(e)) {
          transientErrors++;
          const hint = transientErrors >= 2
            ? '本地服务暂时连不上，正在继续等待；请确认工作台窗口没有被关闭'
            : '本地服务短暂断开，正在继续轮询';
          seg.vidError = hint;
          renderVideoSegments();
          if (transientErrors === 2) showNotif(hint, 'warning');
          log('warn', 'Video', `${seg.label} ${hint}：${e.message}`);
          continue;
        }
        log('warn', 'Video', '轮询出错：' + e.message);
      }
    }
    finishSegmentVideoProgress(seg.id, stopProgress, false);
    seg.vidStatus = 'error';
    seg.vidError = '轮询超时';
    seg.vidSubmittedAt = null;
    renderVideoSegments();
    await persistProjectNow(`${seg.label} 视频轮询超时`);
    throw new Error('轮询超时（20分钟），请稍后刷新查看');
  } finally {
    _activeVideoPolls.delete(pollKey);
  }
}

function resumeVideoTaskPolling(showToast = false) {
  const running = state.segments.filter(seg => seg.vidStatus === 'running' && seg.vidTaskId);
  if (!running.length) return;
  let resumed = 0;
  running.forEach(seg => {
    const pollKey = `${seg.id}:${seg.vidTaskId}`;
    const stopProgress = restartSegmentVideoProgress(seg, 8 * 60 * 1000);
    if (_activeVideoPolls.has(pollKey)) return;
    resumed++;
    pollSegmentVideoTask(seg.id, seg.vidTaskId, stopProgress).catch(e => {
      log('warn', 'Video', `恢复轮询失败：${seg.label} ${e.message}`);
    });
  });
  if (showToast && resumed) showNotif(`已恢复 ${resumed} 个视频任务轮询`, 'success');
}

async function syncRunningVideoTaskStatuses() {
  const running = state.segments.filter(seg => seg.vidStatus === 'running' && seg.vidTaskId);
  if (!running.length) return 0;
  let updated = 0;
  for (const seg of running) {
    try {
      const data = await MVStudioAPI.video.status(seg.vidTaskId);
      if (data.status === 'SUCCEEDED' && data.filename) {
        stopSegmentVideoProgress(seg.id, true);
        seg.vidStatus = 'done';
        seg.vidFilename = data.filename;
        seg.vidSubmittedAt = null;
        seg.vidError = null;
        updated++;
      } else if (data.status === 'FAILED') {
        stopSegmentVideoProgress(seg.id, false);
        seg.vidStatus = 'error';
        seg.vidError = data.error || '任务失败';
        seg.vidSubmittedAt = null;
        updated++;
      } else if (data.status === 'CANCELED') {
        stopSegmentVideoProgress(seg.id, false);
        seg.vidStatus = 'canceled';
        seg.vidSubmittedAt = null;
        updated++;
      }
    } catch(e) {
      log('warn', 'Video', `${seg.label} 状态同步失败：${e.message}`);
    }
  }
  if (updated) {
    renderVideoSegments();
    await persistProjectNow('视频任务状态已同步');
  }
  return updated;
}

async function submitAllVideoTasks() {
  const eligible = state.segments.filter(seg =>
    seg.sbImage
    && seg.vidStatus !== 'running'
    && !seg.vidFilename
  );
  if (!eligible.length) {
    showNotif('没有需要生成的段落（已有视频的段落会自动跳过，不会重复生成）', 'error');
    return;
  }
  const btn = document.getElementById('vidGenAllBtn');
  const loading = document.getElementById('vidGenAllLoading');
  if (btn) btn.disabled = true;
  if (loading) {
    loading.style.display = '';
    loading.textContent = '正在提交任务...';
  }

  const concurrency = 4;
  const queue = [...eligible];
  const submittedTasks = [];
  let submitted = 0, failed = 0;

  async function worker() {
    while (queue.length) {
      const seg = queue.shift();
      try {
        const result = await submitSegmentVideoTask(seg.id, {
          startProgress: false,
          persistReason: `批量提交视频任务 ${submitted + 1}/${eligible.length}`
        });
        if (result?.taskId) {
          submitted++;
          submittedTasks.push({ segId: seg.id, taskId: result.taskId });
        }
        else failed++;
      } catch(e) {
        failed++;
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
    showNotif(`视频任务已提交：${submitted} 段${failed ? '，' + failed + ' 段失败' : ''}`, failed ? 'error' : 'success');
    await persistProjectNow('批量视频任务已提交');
  } finally {
    if (btn) btn.disabled = false;
    if (loading) loading.style.display = 'none';
  }
  submittedTasks.forEach(({ segId, taskId }) => {
    const seg = state.segments.find(s => s.id === segId);
    const stopProgress = restartSegmentVideoProgress(seg, 8 * 60 * 1000);
    pollSegmentVideoTask(segId, taskId, stopProgress).catch(e => {
      log('warn', 'Video', `${seg?.label || segId} 轮询失败：${e.message}`);
    });
  });
}

async function pollAllVideoTasks() {
  await syncRunningVideoTaskStatuses();
  const running = state.segments.filter(seg => seg.vidStatus === 'running' && seg.vidTaskId);
  if (!running.length) {
    showNotif('没有正在运行、可轮询的视频任务', 'error');
    return;
  }
  const btn = document.getElementById('vidPollAllBtn');
  const loading = document.getElementById('vidPollAllLoading');
  if (btn) btn.disabled = true;
  if (loading) loading.style.display = '';

  let started = 0;
  running.forEach(seg => {
    const pollKey = `${seg.id}:${seg.vidTaskId}`;
    const stopProgress = restartSegmentVideoProgress(seg, 8 * 60 * 1000);
    if (_activeVideoPolls.has(pollKey)) return;
    started++;
    pollSegmentVideoTask(seg.id, seg.vidTaskId, stopProgress).catch(e => {
      log('warn', 'Video', `${seg.label} 轮询失败：${e.message}`);
      showNotif(`${seg.label} 轮询失败：${e.message}`, 'error');
    });
  });

  if (btn) btn.disabled = false;
  if (loading) loading.style.display = 'none';
  showNotif(`已启动 ${started || running.length} 个视频任务轮询`, 'success');
}

async function generateAllVideos() {
  await submitAllVideoTasks();
}
