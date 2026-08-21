// ── Shared image generation client ────────────────────────────────────────

function isTransientImageError(e) {
  const msg = String(e?.message || e || '');
  return /Failed to fetch|Load failed|NetworkError|ERR_CONNECTION|ERR_NETWORK|Network request failed|上传中断|连接已?中断|接口返回非 JSON|未返回图片数据|请求超过 \d+ 秒未返回/.test(msg);
}

async function callNanoBanana(prompt, referenceImageBase64 = null, extraImages = []) {
  const parts = [{ text: prompt }];
  const allRefs = [referenceImageBase64, ...extraImages].filter(Boolean);
  for (const ref of allRefs) {
    const match = ref.match(/^data:([^;]+);base64,(.+)$/);
    if (match) {
      parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }
  }
  const body = {
    model: 'nano-banana-pro-preview',
    contents: [{ role: 'user', parts }],
    generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
  };

  // The image endpoint is synchronous and uploads several MB of reference
  // images; under concurrency the upload can be dropped ("上传中断" / Failed
  // to fetch). Retry transient failures with backoff before giving up.
  const MAX_ATTEMPTS = 4;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const data = await MVStudioAPI.gemini.generate(body, { timeoutMs: 180000 });
      const parts2 = data.candidates?.[0]?.content?.parts || [];
      for (const p of parts2) {
        if (p.inlineData?.data) return p.inlineData.data;
      }
      throw new Error('未返回图片数据');
    } catch (e) {
      lastErr = e;
      if (attempt >= MAX_ATTEMPTS || !isTransientImageError(e)) throw e;
      const waitMs = 1500 * attempt + Math.floor(Math.random() * 800);
      if (typeof log === 'function') {
        log('warn', 'Storyboard', `图片生成第 ${attempt} 次失败（${e.message}），${Math.round(waitMs / 1000)}s 后重试`);
      }
      await new Promise(r => setTimeout(r, waitMs));
    }
  }
  throw lastErr || new Error('图片生成失败');
}
