// ── Step 4: storyboard revision history ───────────────────────────────────

function renderStoryboardRevisionListHtml(seg) {
  const revisions = seg.sbRevisions || [];
  if (!revisions.length) {
    return '<div style="font-size:12px;color:var(--text-muted);">还没有版本历史。当前故事板会在下一次保存时作为 v0 留档。</div>';
  }
  return revisions.map((rev, i) => `
    <div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px;background:var(--bg2);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <div>
          <span style="color:var(--gold);font-weight:700;font-size:12px;">${rev.version || 'v' + i}</span>
          <span style="color:var(--text-muted);font-size:11px;margin-left:8px;">${rev.createdAt || ''}</span>
        </div>
        <button class="btn btn-copy" data-mv-action="adoptStoryboardRevision" data-mv-args="${actionArgs([seg.id, i])}">采用此版</button>
      </div>
      ${rev.resultImage ? `<img data-zoomable src="data:image/jpeg;base64,${rev.resultImage}" style="width:100%;max-height:180px;object-fit:contain;border-radius:6px;border:1px solid var(--border);cursor:zoom-in;" />` : ''}
      <div style="font-size:11px;color:var(--text-dim);margin-top:8px;white-space:pre-wrap;">${rev.userNote || ''}</div>
    </div>
  `).join('');
}

function toggleStoryboardRevisionPanel(segId) {
  const panel = document.getElementById('sbRevisionPanel-' + segId);
  if (!panel) return;
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}

function adoptStoryboardRevision(segId, idx) {
  const seg = state.segments.find(s => s.id === segId);
  const rev = seg?.sbRevisions?.[idx];
  if (!seg || !rev?.resultImage) return;
  seg.sbImage = rev.resultImage;
  seg.sbPrompt = rev.refinedPrompt || seg.sbPrompt || '';
  seg.sbStale = false;
  renderStoryboardSegments();
  showNotif(`已采用故事板 ${rev.version}`, 'success');
  persistProjectNow(`已采用故事板 ${rev.version}`);
}

async function generateStoryboardRevision(segId) {
  const seg = state.segments.find(s => s.id === segId);
  if (!seg?.sbImage) { showNotif('请先生成故事板图', 'error'); return; }
  const note = document.getElementById('sbRevisionNote-' + segId)?.value?.trim();
  if (!note) { showNotif('请先写一下想修改哪里', 'error'); return; }
  const loading = document.getElementById('sbRevisionLoading-' + segId);
  if (loading) loading.style.display = 'block';
  try {
    const panelCount = getStoryboardPanelCount();
    const segCharIds = seg.charIds?.length ? seg.charIds : [seg.charId];
    const chars = segCharIds.map(id => state.characters.find(c => c.id === id)).filter(Boolean);
    const mvType = getGlobalMvType();
    const mvConcept = getMvConcept();
    const artStyleDesc = getGlobalArtStyleDesc();
    const originalPromptText = sanitizeStoryboardRevisionOriginalPrompt(seg.sbPrompt || '');
    const characterReferenceText = chars.map((c, i) => {
      const imageNo = i + 2;
      const identity = c.identityAnchor || c.desc || '';
      return `[Image ${imageNo}] = ${c.name || c.id} 的角色参考。需要重点保持：${identity || '性别、年龄感、脸型、发型、服装轮廓和整体气质。'}`;
    }).join('\n');
    const refinePrompt = fillPromptTemplate(await loadPromptTemplate('storyboard-revision-refine'), {
      label: seg.label,
      lyrics: seg.lyrics || '（无歌词）',
      storyBeat: seg.storyBeat || '',
      beatsText: (seg.beats || []).map((b, i) => `${i + 1}. ${b}`).join('\n'),
      mvTypeLabel: mvType.label,
      mvTypeDesc: mvType.desc,
      mvConceptLabel: mvConcept.label,
      mvConceptRules: mvConcept.storyboardRules,
      artStyleDesc,
      originalPrompt: originalPromptText,
      characterReferenceText,
      note,
      panelCount
    });
    const refined = await callGemini(refinePrompt);
    const storyboardRef = `data:image/jpeg;base64,${seg.sbImage}`;
    const charRefs = chars
      .filter(c => c.generatedImage)
      .map(c => `data:image/jpeg;base64,${c.generatedImage}`);
    const prompt = fillPromptTemplate(await loadPromptTemplate('storyboard-revision-image'), {
      artStyleDesc,
      originalPrompt: originalPromptText,
      characterReferenceText,
      refinedInstruction: refined,
      note,
      panelCount
    });
    log('req', 'Storyboard', `${seg.label} 修改版提交，意见=${note}`);
    const img = await callNanoBanana(prompt, storyboardRef, charRefs);
    log('ok', 'Storyboard', `${seg.label} 修改版返回，图片大小=${img.length}`);
    ensureImageRevision(seg, 'storyboard', img, note, prompt);
    renderStoryboardSegments();
    showNotif('故事板修改版已生成', 'success');
    await persistProjectNow(`${seg.label} 故事板修改版已生成`);
  } catch(e) {
    showNotif('故事板修改失败：' + e.message, 'error');
  } finally {
    if (loading) loading.style.display = 'none';
  }
}

function sanitizeStoryboardRevisionOriginalPrompt(prompt) {
  return (prompt || '')
    .replace(/\[Image\s+\d+\]/g, '[原始参考图编号已忽略]')
    .replace(/【角色参考图】[\s\S]*?(?=【环境参考图】|为故事板创建|16:9 故事板|$)/, '')
    .replace(/【环境参考图】[\s\S]*?(?=为故事板创建|16:9 故事板|$)/, '')
    .trim();
}
