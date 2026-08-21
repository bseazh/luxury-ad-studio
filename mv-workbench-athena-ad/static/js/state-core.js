// ── State core and project serialization ───────────────────────────────
const state = {
  schemaVersion: 3,
  currentStep: 1,
  maxVisitedStep: 1,
  projectId: '',
  projectTitle: '未命名MV',
  projectUpdatedAt: '',
  songTitle: '',
  songStyle: '',
  lyrics: '',
  coverLyrics: '',
  coverStyle: '',
  coverTitle: '',
  analysis: null,
  selectedPlan: null,
  songPlans: [],
  songKeywords: '',
  mvStyle: 'A',
  globalArtStyle: 'anime',
  // Multi-character
  characters: [{ id: 'char-1', name: '主角', roleType: '主角', desc: '', imageData: null, generatedImage: null, style: 'A', artStyle: 'anime', prompt: '' }],
  activeCharId: 'char-1',
  charDescDerived: false,
  charactersConfirmedAt: '',
  // Multi-segment
  segments: [],
  songDuration: 60,
  timedLyrics: null,      // [{time, text}] from transcription of adopted clip
  timedLyricsSource: null, // 'timestamps' | 'estimated'
  timedLyricsOnly: null,  // timedLyrics with section markers removed
  timedSegments: [],      // server-computed 15s windows
  storyTheme: '',         // user-defined story theme / emotional tone
  storySpineOptions: [],
  selectedStorySpineId: '',
  storyStatus: 'idle',    // idle | running | complete | error
  storyError: '',
  songFingerprint: null,
  visualWorld: '',
  scenePack: [],
  characterBriefs: [],
  adoptedClipIdx: 0,
  globalMvType: 'dance',  // global camera/editing style selected in Step 4 and reused by Step 5
  storyboardGrid: 12,     // 12 = current video storyboard format
  videoProvider: 'bailian',
  storyData: null,
  directorPack: null,
  sunoAudioUrl: '',
  sunoClips: [],
  coverClips: [],
  coverAdoptedIdx: 0,
  lyricsStore: {},
};

window.state = state;

const DEFAULT_STATE_SNAPSHOT = JSON.parse(JSON.stringify(state));
let _saveTimer = null;
let _isRestoringProject = false;

function migrateProjectState(saved = {}) {
  const migrated = JSON.parse(JSON.stringify(saved || {}));
  const savedVersion = migrated.schemaVersion || 1;
  const hasModernStorySceneFields = Object.prototype.hasOwnProperty.call(migrated, 'visualWorld')
    || Object.prototype.hasOwnProperty.call(migrated, 'scenePack')
    || Object.prototype.hasOwnProperty.call(migrated, 'characterBriefs');

  // v2 swapped the product flow from "characters -> story" to "story/scenes -> characters".
  // Only legacy projects lack the new story-scene fields, so modern v1 autosaves are not remapped.
  if (savedVersion < 2 && !hasModernStorySceneFields) {
    const remapStep = (step) => {
      if (step === 2) return 3;
      if (step === 3) return 2;
      return step;
    };
    migrated.currentStep = remapStep(migrated.currentStep || 1);
    if ((migrated.maxVisitedStep || 1) >= 2) {
      migrated.maxVisitedStep = Math.max(3, migrated.maxVisitedStep || 1);
    }
  }

  migrated.globalArtStyle = migrated.globalArtStyle || migrated.characters?.[0]?.artStyle || 'anime';
  migrated.visualWorld = migrated.visualWorld || '';
  migrated.scenePack = Array.isArray(migrated.scenePack) ? migrated.scenePack : [];
  migrated.characterBriefs = Array.isArray(migrated.characterBriefs) ? migrated.characterBriefs : [];
  migrated.charactersConfirmedAt = migrated.charactersConfirmedAt || '';
  if (migrated.videoProvider === 'kie-seedance2') {
    migrated.storyboardGrid = 12;
  }
  if (['running', 'outline-running', 'sections-running'].includes(migrated.storyStatus)) {
    const hasSegments = Array.isArray(migrated.segments) && migrated.segments.length;
    migrated.storyStatus = hasSegments
      ? 'complete'
      : (migrated.storyData?.mvOverview ? 'outline-complete' : 'idle');
  }
  // Synchronous image generation (storyboard / environment) has no resumable
  // server task. If the page was closed mid-run, a persisted 'running'/'queued'
  // status would leave the button disabled forever — reset it on load.
  // Video (vidStatus) is intentionally NOT reset: it resumes polling via vidTaskId.
  if (Array.isArray(migrated.segments)) {
    migrated.segments.forEach(seg => {
      if (seg && migrated.videoProvider === 'kie-seedance2') {
        seg.duration = 15;
        seg.vidDuration = 15;
      }
      if (seg && (seg.sbStatus === 'running' || seg.sbStatus === 'queued')) {
        seg.sbStatus = seg.sbImage ? 'done' : 'idle';
      }
    });
  }
  if (Array.isArray(migrated.scenePack)) {
    migrated.scenePack.forEach(scene => {
      if (scene && scene.envStatus === 'running') {
        scene.envStatus = scene.envImage ? 'done' : 'idle';
      }
    });
  }
  if (!migrated.storyStatus) {
    migrated.storyStatus = Array.isArray(migrated.segments) && migrated.segments.length ? 'complete' : 'idle';
  }
  migrated.storyError = migrated.storyError || '';
  migrated.schemaVersion = 3;
  return migrated;
}

function setProjectStatus(msg, type = '') {
  const el = document.getElementById('projectStatus');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'project-status' + (type ? ' ' + type : '');
}

function updateProjectChrome() {
  const title = state.projectTitle || state.songTitle || '未命名MV';
  const chip = document.getElementById('projectTitleChip');
  const input = document.getElementById('projectTitleInput');
  if (chip) chip.textContent = title;
  if (input && document.activeElement !== input) input.value = title;
}

function serializeProjectState() {
  const snapshot = JSON.parse(JSON.stringify(state));
  return snapshot;
}
