// ── Step 1: Song Plan Generation ──
const _ideaChipSelection = { mood: [], scene: [], rhythm: [] };
const _ideaChipColors = { mood: '#e8c547', scene: '#5bb8f0', rhythm: '#e07bea' };

function toggleIdeaChip(group, value) {
  const classMap = { mood: 'chip-mood', scene: 'chip-scene', rhythm: 'chip-rhythm' };
  const cls = classMap[group];
  if (!cls) return;
  const arr = _ideaChipSelection[group];
  const idx = arr.indexOf(value);
  if (idx >= 0) {
    arr.splice(idx, 1);
  } else {
    arr.push(value);
  }
  const color = _ideaChipColors[group];
  document.querySelectorAll('.' + cls).forEach(btn => {
    const selected = arr.includes(btn.textContent.trim());
    btn.style.background = selected ? color : '';
    btn.style.color = selected ? '#1a1a1a' : '';
    btn.style.borderColor = selected ? color : '';
  });
  const all = [..._ideaChipSelection.mood, ..._ideaChipSelection.scene, ..._ideaChipSelection.rhythm];
  const input = document.getElementById('songKeywords');
  if (input) input.value = all.join(' · ');
}

function copyLyrics() {
  const text = document.getElementById('selectedPlanLyrics')?.textContent || '';
  if (!text) return;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById('copyLyricsBtn');
    btn.textContent = '已复制 ✓';
    btn.style.color = 'var(--green)';
    setTimeout(() => { btn.textContent = '复制'; btn.style.color = ''; }, 2000);
  });
}

function addKeyword(word) {
  const input = document.getElementById('songKeywords');
  const cur = input.value.trim();
  input.value = cur ? `${cur}\n${word}` : word;
  input.focus();
}

async function generateSongPlans() {
  const creativeBrief = document.getElementById('songKeywords').value.trim();
  if (!creativeBrief) { showNotif('先简单写一句想表达的故事、画面或感觉', 'error'); return; }

  document.getElementById('planBtn').disabled = true;
  document.getElementById('planLoading').style.display = 'block';
  document.getElementById('songPlansResult').style.display = 'none';
  document.getElementById('selectedPlanDisplay').style.display = 'none';
  document.getElementById('step1NextBtn').disabled = true;

  const prompt = fillPromptTemplate(await loadPromptTemplate('song-plans'), { creativeBrief });

  try {
    const result = await callGemini(prompt);
    let json;
    try {
      const cleaned = result.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      json = JSON.parse(cleaned);
    } catch {
      showNotif('解析失败，请重试', 'error');
      return;
    }
    state.songPlans = json.plans;
    state.songKeywords = creativeBrief;
    renderSongPlans(json.plans);
    document.getElementById('songPlansResult').style.display = 'block';
    await persistProjectNow('歌曲方案已生成');
  } catch (e) {
    showNotif('生成失败：' + e.message, 'error');
  } finally {
    document.getElementById('planBtn').disabled = false;
    document.getElementById('planLoading').style.display = 'none';
  }
}

function renderSongPlans(plans) {
  const container = document.getElementById('songPlanCards');
  container.innerHTML = plans.map(plan => `
    <div class="song-plan-card" id="planCard-${plan.id}" data-mv-action="selectSongPlan" data-mv-args="${actionArgs([plan.id])}">
      <div class="song-plan-header">
        <div class="song-plan-badge">${plan.id}</div>
        <div>
          <div class="song-plan-title">${plan.title}</div>
          <div class="song-plan-vibe">${plan.vibe}</div>
        </div>
        <div class="song-plan-style">${plan.style}</div>
      </div>
      <div class="song-plan-lyrics">${plan.lyrics}</div>
      <div class="song-plan-select-btn">选这个方向 →</div>
    </div>
  `).join('');
}

async function selectSongPlan(id) {
  const plan = state.songPlans.find(p => p.id === id);
  if (!plan) return;

  state.selectedPlan = plan;
  state.lyrics = plan.lyrics;
  state.songTitle = plan.title;
  state.songStyle = plan.style;
  state.projectTitle = state.projectTitle === '未命名MV' ? plan.title : state.projectTitle;
  updateProjectChrome();
  await ensureProject(state.projectTitle || plan.title).catch(() => {});
  state.analysis = {
    protagonist: '根据歌词方向推断',
    imagery: plan.style,
    emotionArc: plan.vibe,
    mvDirection: plan.title + ' — ' + plan.vibe,
    keyScene: '',
    forbidden: ''
  };

  document.getElementById('selectedPlanTitle').textContent = plan.title;
  document.getElementById('selectedPlanDesc').textContent = plan.vibe + ' · ' + plan.style;
  document.getElementById('selectedPlanLyrics').textContent = plan.lyrics;
  document.getElementById('songPlansResult').style.display = 'none';
  document.getElementById('selectedPlanDisplay').style.display = 'block';
  document.getElementById('step1NextBtn').disabled = false;

  // Auto-fill Suno generation inputs
  const styleTags = (plan.style || '').replace(/[、，]/g, ', ');
  const vibeTag = (plan.vibe || '').replace(/[，。！？\s]/g, ' ').trim();
  const combinedTags = [styleTags, vibeTag].filter(Boolean).join(', ');
  const styleEl = document.getElementById('sunoStyleTags');
  if (styleEl) styleEl.value = combinedTags;
  if (typeof syncGenChipHighlights === 'function') syncGenChipHighlights();
  const lyricsEl = document.getElementById('sunoLyrics');
  if (lyricsEl) { lyricsEl.value = plan.lyrics; updateLyricCount(); }
  if (typeof syncCoverInputsFromSongContext === 'function') syncCoverInputsFromSongContext(true);

  showNotif('已选：' + plan.title + '，正在分析歌曲...', 'success');
  await persistProjectNow('已选择歌曲方案');

  // 异步做"歌生文"，推导角色数量、情绪弧线、MV约束
  deriveDirectorPack(plan);
}

async function deriveDirectorPack(plan) {
  const prompt = fillPromptTemplate(await loadPromptTemplate('director-pack'), {
    title: plan.title,
    style: plan.style,
    vibe: plan.vibe,
    lyrics: plan.lyrics
  });

  try {
    const result = await callGemini(prompt);
    const cleaned = result.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const pack = JSON.parse(cleaned);
    state.directorPack = pack;
    log('ok', 'Director', `歌生文完成：${pack.characterCount}个角色，情绪弧线：${pack.emotionArc?.join(' → ')}`);
    showNotif(`歌曲分析完成：${pack.characterCount}个角色，${pack.emotionArc?.[0]} → ${pack.emotionArc?.[2]}`, 'success');
    await persistProjectNow('歌曲分析完成');
  } catch(e) {
    log('warn', 'Director', '歌生文失败，使用默认值：' + e.message);
    state.directorPack = {
      characterCount: 1,
      characters: [{ name: '主角', identity: plan.vibe, coreEmotion: plan.vibe, visualSignature: '' }],
      emotionArc: [plan.vibe, '转折', '高潮'],
      lyricsConstraints: plan.style,
      editStyle: '卡点',
      colorPalette: '',
      forbidden: ''
    };
    await persistProjectNow('歌曲分析使用默认值');
  }
}

function resetPlanSelection() {
  state.selectedPlan = null;
  state.lyrics = '';
  document.getElementById('selectedPlanDisplay').style.display = 'none';
  document.getElementById('songPlansResult').style.display = 'block';
  document.getElementById('step1NextBtn').disabled = true;
}
