// ── Step 1: Suno song generation ──────────────────────────────────────────
const SUNO_EXPECTED_CLIPS = 2;

function isSunoTerminalStatus(status) {
  return ['SUCCESS', 'COMPLETE', 'SUCCEEDED', 'FAILED', 'CANCELED', 'CANCELLED'].includes(String(status || '').toUpperCase());
}

function buildSunoClipsFromPoll(pollData, fallbackTitle = '版本') {
  return (pollData.audio_urls || []).map((url, idx) => ({
    audio_url: url,
    title: pollData.titles?.[idx] || `${fallbackTitle} ${idx + 1}`,
    image_url: pollData.image_urls?.[idx] || '',
    duration: pollData.durations?.[idx] || 0,
  }));
}

function shouldUseSunoPollResult(pollData, expectedClips = SUNO_EXPECTED_CLIPS) {
  const count = pollData.audio_urls?.length || 0;
  if (count >= expectedClips) return true;
  return count > 0 && (pollData.done || isSunoTerminalStatus(pollData.status));
}

async function generateSunoSong() {
  if (!state.selectedPlan) { showNotif('请先选择一个歌曲方案', 'error'); return; }
  const pack = state.directorPack;
  const plan = state.selectedPlan;

  const sunoModel = document.getElementById('sunoModel')?.value || 'chirp-v4';

  document.getElementById('sunoBtn').disabled = true;
  document.getElementById('sunoLoading').style.display = 'block';
  document.getElementById('sunoResult').style.display = 'none';

  const durationTags = 'short song, radio edit, around 60 seconds, concise structure, short intro, single verse, single chorus, quick ending, no fade out';
  const negTags = 'long intro, long outro, extended instrumental, instrumental break, guitar solo, bridge, second verse, repeated chorus, double chorus, long song, over 60 seconds, over 90 seconds, fade out';

  const lyrics = document.getElementById('sunoLyrics')?.value?.trim() || '';
  if (!lyrics) { showNotif('请先填写歌词', 'error'); document.getElementById('sunoBtn').disabled = false; document.getElementById('sunoLoading').style.display = 'none'; return; }
  const userStyleTags = document.getElementById('sunoStyleTags')?.value?.trim() || '';
  if (!userStyleTags) { showNotif('请填写曲风/情绪标签，让 Suno 知道编曲风格', 'error'); document.getElementById('sunoBtn').disabled = false; document.getElementById('sunoLoading').style.display = 'none'; return; }
  state.lyrics = lyrics;
  state.songStyle = userStyleTags;
  await persistProjectNow('Suno 输入已保存');

  // Warn if too many lyric lines
  const lyricLines = lyrics.split('\n').filter(l => { const t = l.trim(); return t && !(t.startsWith('[') && t.endsWith(']')); });
  if (lyricLines.length > 6) {
    const ok = confirm(`当前歌词有 ${lyricLines.length} 行，预计生成 ${Math.round(lyricLines.length * 10)}s 以上，容易超过 1 分钟。\n\n建议压到 5-6 行，并只保留 [Verse] + [Chorus]。继续生成？`);
    if (!ok) { document.getElementById('sunoBtn').disabled = false; document.getElementById('sunoLoading').style.display = 'none'; return; }
  }
  const compactLyrics = ensureShortSunoLyrics(lyrics);
  const customTags = [userStyleTags, durationTags].filter(Boolean).join(', ');
  const body = {
    mode: 'custom',
    title: plan.title,
    lyrics: compactLyrics,
    tags: customTags,
    negativeTags: negTags,
    mv: sunoModel,
    styleWeight: 0.75,
    weirdnessConstraint: 0.35
  };

  try {
    // Step 1: Submit
    const submitData = await MVStudioAPI.suno.generate(body);
    if (!submitData.task_id) {
      showNotif('提交失败：' + JSON.stringify(submitData), 'error'); return;
    }

    const taskId = submitData.task_id;
    showNotif('Suno 任务已提交，生成约需 30-90 秒...', 'success');

    // Step 2: Poll until done
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 8000));
      const pollData = await MVStudioAPI.suno.status(taskId);
      const clipCount = pollData.audio_urls?.length || 0;
      log('info', 'Suno', `轮询 #${i+1}: ${pollData.status} ${pollData.progress} audio_urls=${clipCount}`);

      if (shouldUseSunoPollResult(pollData)) {
        const pollClips = buildSunoClipsFromPoll(pollData, '版本');
        renderSunoClips(pollClips);
        await persistProjectNow('Suno 音频结果已保存');
        if (pollClips.length < SUNO_EXPECTED_CLIPS) {
          showNotif(`Suno 本次只返回 ${pollClips.length} 个版本，已先展示可用版本`, 'error');
        } else {
          showNotif('Suno 歌曲生成完成，正在后台下载并识别歌词...', 'success');
        }
        // Auto-download all clips and transcribe lyrics in background
        autoDownloadAndTranscribe(pollData);
        return;
      }
      if (pollData.status === 'FAILED' || pollData.status === 'CANCELED') {
        showNotif('Suno 生成失败：' + pollData.status, 'error'); return;
      }
    }
    showNotif('Suno 轮询超时，task_id: ' + taskId, 'error');
  } catch(e) {
    showNotif('Suno 请求失败：' + e.message, 'error');
  } finally {
    document.getElementById('sunoBtn').disabled = false;
    document.getElementById('sunoLoading').style.display = 'none';
  }
}

function ensureShortSunoLyrics(lyrics) {
  const lines = (lyrics || '').split('\n').map(l => l.trim()).filter(Boolean);
  const output = [];
  let lyricCount = 0;
  let inChorus = false;
  for (const line of lines) {
    const isSection = /^\[.+\]$/.test(line);
    if (isSection) {
      if (/bridge|pre-chorus|verse\s*2|outro|intro/i.test(line)) continue;
      if (/chorus/i.test(line)) inChorus = true;
      if (!output.includes(line)) output.push(line);
      continue;
    }
    if (lyricCount >= 6) continue;
    output.push(line);
    lyricCount += 1;
    if (inChorus && lyricCount >= 5) break;
  }
  if (!output.some(line => /^\[end\]$/i.test(line))) output.push('[End]');
  return output.join('\n');
}
