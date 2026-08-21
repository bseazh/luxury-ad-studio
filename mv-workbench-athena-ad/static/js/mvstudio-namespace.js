(function exposeMVStudioNamespace() {
  const fn = (name) => (typeof window[name] === 'function' ? window[name] : undefined);
  const actionNames = [
    'addCharacter', 'addKeyword', 'adoptCharRevision', 'adoptSmokeResult', 'adoptStoryboardRevision', 'applyCoverTitle',
    'adoptSunoClip', 'cancelSegmentVideo', 'clearLog', 'copyLyrics', 'createProjectFromStart',
    'deleteCharacter', 'deleteProject', 'downloadCharImage', 'downloadSceneEnvironment', 'downloadSegSbImage', 'downloadSmokeImg',
    'duplicateProject', 'estimateDurationFromLyrics', 'exportProject', 'generateAllStoryboards',
    'generateAllStoryboardsParallel',
    'generateAllSceneEnvironments', 'generateCharImage', 'generateCharRevision', 'generateCoverLyrics',
    'generateSceneEnvironment', 'generateSegmentStoryboard',
    'generateSegmentVideo', 'generateAllVideos', 'generateSongPlans', 'generateStory', 'generateStoryOutline', 'generateStorySections', 'generateStorySpineOptions', 'generateStoryboardRevision',
    'generateSunoSong', 'goToStep', 'handleCoverDrop', 'handleDragLeave', 'handleDragOver',
    'handleDrop', 'handleFileSelect', 'loadProject', 'newProject', 'onCoverFileChange',
    'onSongDurationChange', 'confirmCharacterSetup', 'openCharFilePicker', 'refreshProjectList', 'refineSegmentStoryAndBeats', 'regenCharDesc', 'regenSegment',
    'pollAllVideoTasks', 'removeCharRefImage', 'renameCurrentProject', 'resetPlanSelection', 'resumeVideoTaskPolling', 'retryFetchLyrics',
    'runSmokeTest', 'saveCurrentProject', 'seekToLyric', 'selectCharArtStyle', 'selectCharStyle',
    'selectCharacter', 'selectGlobalArtStyle', 'selectMvType', 'selectSongPlan', 'selectStep1Mode', 'selectStoryboardGrid',
    'selectStorySpineOption', 'skipStorySpineToGenerate',
    'selectStyle', 'selectSunoMode', 'setCharRole', 'setPromptVaultDetails',
    'stepTabClick', 'submitAllVideoTasks', 'submitCoverSong', 'toggleCharRevisionPanel', 'toggleCoverChip', 'toggleCoverIdeaChip', 'toggleGenChip', 'toggleIdeaChip',
    'toggleLog', 'toggleProjectPanel', 'togglePromptVault', 'toggleRefLyrics', 'toggleSbCard',
    'toggleSegCard', 'toggleSegmentChar', 'toggleStoryboardRevisionPanel', 'toggleVidCard',
    'toggleVideoRevisionPanel', 'submitVideoRevision', 'resumeVideoRevisionPolling',
    'updateActiveCharDesc', 'updateActiveCharName', 'updateCoverLyricCount', 'updateProjectTitle',
    'updatePromptVaultField', 'updateSegmentLabel', 'updateSegmentLyrics', 'updateSegmentStoryField', 'updateStoryThemeInput',
    'rewriteSegmentStory',
    'updateSunoLyricsInput', 'updateSunoStyleInput',
  ];
  const legacyActions = Object.fromEntries(
    actionNames
      .map(name => [name, fn(name)])
      .filter(([, target]) => typeof target === 'function')
  );
  const actions = Object.assign({}, window.MVStudio?.actions || {}, legacyActions);

  window.MVStudio = Object.assign(window.MVStudio || {}, {
    state: window.state,
    actions,
    run(name, ...args) {
      const target = window.MVStudio?.actions?.[name] || window[name];
      if (typeof target !== 'function') {
        throw new Error(`MVStudio action not found: ${name}`);
      }
      return target(...args);
    },
    project: {
      ensureProject: fn('ensureProject'),
      persistProjectNow: fn('persistProjectNow'),
      loadProjectList: fn('refreshProjectList'),
      loadProject: fn('loadProject'),
      createNewProject: fn('createNewProject'),
      renameCurrentProject: fn('renameCurrentProject'),
      duplicateCurrentProject: fn('duplicateCurrentProject'),
      deleteCurrentProject: fn('deleteCurrentProject'),
    },
    api: {
      callGemini: fn('callGemini'),
      callNanoBanana: fn('callNanoBanana'),
      loadPromptTemplate: fn('loadPromptTemplate'),
      fillPromptTemplate: fn('fillPromptTemplate'),
      saveImageToServer: fn('saveImageToServer'),
    },
    steps: {
      song: {
        generateSongPlans: fn('generateSongPlans'),
        deriveDirectorPack: fn('deriveDirectorPack'),
        generateSuno: fn('generateSuno'),
      },
      characters: {
        addCharacter: fn('addCharacter'),
        removeCharacter: fn('removeCharacter'),
        generateCharImage: fn('generateCharImage'),
        generateCharRevision: fn('generateCharRevision'),
      },
      story: {
        generateStory: fn('generateStory'),
        generateStoryOutline: fn('generateStoryOutline'),
        generateStorySections: fn('generateStorySections'),
        regenSegment: fn('regenSegment'),
      },
      storyboard: {
        generateSegmentStoryboard: fn('generateSegmentStoryboard'),
        generateStoryboardRevision: fn('generateStoryboardRevision'),
        renderPromptVault: fn('renderPromptVault'),
      },
      video: {
        generateSegmentVideo: fn('generateSegmentVideo'),
        submitAllVideoTasks: fn('submitAllVideoTasks'),
        pollAllVideoTasks: fn('pollAllVideoTasks'),
      },
    },
  });
})();
