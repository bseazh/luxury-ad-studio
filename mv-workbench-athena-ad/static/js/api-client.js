(function createMVStudioApi() {
  async function parseJson(resp) {
    const text = await resp.text();
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        const snippet = text
          .replace(/<[^>]*>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300);
        throw new Error(`接口返回非 JSON（HTTP ${resp.status}）${snippet ? '：' + snippet : ''}`);
      }
    }
    if (!resp.ok || data.error) {
      throw new Error(formatApiError(data, resp.status));
    }
    return data;
  }

  function formatApiError(data, status) {
    const main = data.error || `HTTP ${status}`;
    const detail = data.detail;
    if (!detail) return main;
    if (typeof detail === 'string') return `${main}：${detail}`;
    const detailText = detail.message || detail.msg || detail.error || detail.code || JSON.stringify(detail);
    return `${main}：${String(detailText).slice(0, 500)}`;
  }

  async function getJson(path) {
    return parseJson(await fetch(path));
  }

  async function postJson(path, body = {}, options = {}) {
    const timeoutMs = Number(options.timeoutMs || 0);
    const controller = timeoutMs > 0 ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return parseJson(await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        ...(controller ? { signal: controller.signal } : {})
      }));
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`请求超过 ${Math.round(timeoutMs / 1000)} 秒未返回，请稍后重试`);
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function deleteJson(path) {
    return parseJson(await fetch(path, { method: 'DELETE' }));
  }

  window.MVStudioAPI = {
    config: {
      get: () => getJson('/api/config')
    },
    prompts: {
      async load(name) {
        const resp = await fetch(`prompts/${name}.md`);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.text();
      }
    },
    gemini: {
      generate: (body, options = {}) => postJson('/api/gemini', body, options),
      submitTask: (body) => postJson('/api/gemini-task', body),
      taskStatus: (taskId) => getJson(`/api/gemini-task/${encodeURIComponent(taskId)}`)
    },
    projects: {
      list: () => getJson('/api/projects'),
      active: () => getJson('/api/active-project'),
      get: (projectId) => getJson(`/api/projects/${encodeURIComponent(projectId)}`),
      create: (title) => postJson('/api/projects', { title }),
      save: (projectId, title, state) => postJson(`/api/projects/${encodeURIComponent(projectId)}`, { title, state }),
      rename: (projectId, title) => postJson(`/api/projects/${encodeURIComponent(projectId)}/rename`, { title }),
      duplicate: (projectId) => postJson(`/api/projects/${encodeURIComponent(projectId)}/duplicate`),
      remove: (projectId) => deleteJson(`/api/projects/${encodeURIComponent(projectId)}`),
      saveBeacon(projectId, title, state) {
        const blob = new Blob([JSON.stringify({ title, state })], { type: 'application/json' });
        return navigator.sendBeacon(`/api/projects/${encodeURIComponent(projectId)}`, blob);
      }
    },
    media: {
      saveImage: ({ base64, name, ext = 'jpg', type = 'characters' }) => postJson('/api/save-image', { base64, name, ext, type }),
      async exportProject({ title, images, state }) {
        const resp = await fetch('/api/export-project', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, images, state })
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.blob();
      },
      videoFileUrl: (filename) => `/api/video-file/${encodeURIComponent(filename)}`
    },
    suno: {
      generateCoverLyrics: (payload) => postJson(
        '/api/generate-cover-lyrics',
        typeof payload === 'string' ? { style: payload } : payload
      ),
      async uploadAudio(file) {
        const fd = new FormData();
        fd.append('file', file);
        return parseJson(await fetch('/api/upload-audio', { method: 'POST', body: fd }));
      },
      uploadCover: (payload) => postJson('/api/suno-upload-cover', payload),
      generate: (payload) => postJson('/api/suno-generate', payload),
      status: (taskId) => getJson(`/api/suno-status/${encodeURIComponent(taskId)}`),
      download: (audioUrl, clipId) => postJson('/api/suno-download', { audio_url: audioUrl, clip_id: clipId }),
      transcribe: (payload) => postJson('/api/transcribe-lyrics', payload)
    },
    video: {
      generate: (payload) => postJson('/api/generate-video', payload),
      revise: (payload) => postJson('/api/revise-video', payload),
      status: (taskId) => getJson(`/api/video-status/${encodeURIComponent(taskId)}`),
      cancel: (taskId) => postJson(`/api/video-task/${encodeURIComponent(taskId)}/cancel`)
    }
  };
})();
