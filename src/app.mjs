import {
  PLAYBACK_MODES, groupBlocksIntoTurns, estimateTurnDurationSeconds, advanceTurnProgress,
  STORAGE_KEY,
  DEFAULT_SETTINGS,
  DEFAULT_SCRIPTS,
  COLOR_IDS,
  COLOR_PALETTE,
  EMU_WAR_SCRIPT_ID,
  EMU_WAR_SPEAKER_COLORS,
  sanitizeSettings,
  createScript,
  normalizeScripts,
  parseScriptContent,
  countWords,
  estimateReadingSeconds,
  advanceScrollPosition,
  computeProgress,
  loadState,
  saveState,
  exportWorkspaceJson,
  parseImportedWorkspaceJson,
} from './core.mjs';

const $ = (id) => document.getElementById(id);
const ui = Object.fromEntries([
  'playbackModeButton', 'turnModeInput',
  'app', 'editorDrawer', 'closeDrawer', 'scriptSearch', 'newScript',
  'renameScript', 'duplicateScript', 'deleteScript', 'scriptList',
  'scriptTitle', 'scriptContent', 'dropZone', 'importText', 'exportText',
  'backupWorkspace', 'restoreWorkspace', 'textFileInput', 'jsonFileInput',
  'wordCount', 'estimatedDuration', 'viewport', 'stageMirror',
  'prompterContent', 'guideOverlay', 'progressTrack', 'progressFill',
  'toggleDrawer', 'chapterSelect', 'progressPercent', 'timeHint',
  'themeSelect', 'hideHud', 'fullscreenButton', 'shortcutsButton',
  'countdownOverlay', 'countdownNumber', 'playButton', 'playIcon',
  'playLabel', 'resetButton', 'speedInput', 'speedValue', 'countdownSelect',
  'mirrorXButton', 'mirrorYButton', 'alignButton', 'displayButton',
  'displayPanel', 'closeDisplay', 'fontSizeInput', 'fontSizeValue',
  'lineHeightInput', 'lineHeightValue', 'contentWidthInput',
  'contentWidthValue', 'guidePositionInput', 'guidePositionValue',
  'dimOpacityInput', 'dimOpacityValue', 'showGuideInput', 'restoreHud',
  'toast', 'shortcutsDialog', 'closeShortcuts',
  'multiSpeakerButton', 'speakerBar', 'multiSpeakerInput', 'colorfulCuesInput',
].map((id) => [id, $(id)]));

const root = document.documentElement;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let storageAvailable = true;
let state;
try {
  state = loadState(window.localStorage, STORAGE_KEY);
} catch {
  storageAvailable = false;
  const scripts = normalizeScripts(DEFAULT_SCRIPTS.map((script) => ({ ...script })));
  state = {
    version: 1,
    activeScriptId: scripts[0]?.id,
    scripts,
    settings: { ...DEFAULT_SETTINGS },
  };
}

function newId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `script-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function makeScript(title, content) {
  return createScript({
    id: newId(),
    title,
    content,
    updatedAt: Date.now(),
  });
}

if (!state.scripts.length) {
  state.scripts = [makeScript('我的第一份講稿', '')];
}
const EMU_SEED_KEY = 'teleprompter-app-seeded-emu-war-v1';
const builtInEmuScript = DEFAULT_SCRIPTS.find((script) => script.id === EMU_WAR_SCRIPT_ID);
if (builtInEmuScript) {
  let alreadySeeded = false;
  if (storageAvailable) {
    try {
      alreadySeeded = window.localStorage.getItem(EMU_SEED_KEY) === '1';
    } catch {
      storageAvailable = false;
    }
  }
  if (!alreadySeeded) {
    if (!state.scripts.some((script) => script.id === EMU_WAR_SCRIPT_ID)) {
      state.scripts.unshift({ ...builtInEmuScript });
    }
    state.activeScriptId = EMU_WAR_SCRIPT_ID;
    state.settings = sanitizeSettings({
      ...state.settings,
      multiSpeakerMode: true,
      colorfulCues: true,
      speakerColors: {
        ...EMU_WAR_SPEAKER_COLORS,
        ...state.settings.speakerColors,
      },
    });
    if (storageAvailable) {
      try {
        saveState(window.localStorage, STORAGE_KEY, state);
        window.localStorage.setItem(EMU_SEED_KEY, '1');
      } catch {
        storageAvailable = false;
      }
    }
  }
}
const TURN_MODE_SEED_KEY = 'teleprompter-app-seeded-turn-mode-v1';
if (storageAvailable) {
  try {
    if (window.localStorage.getItem(TURN_MODE_SEED_KEY) !== '1') {
      state.settings = sanitizeSettings({ ...state.settings, playbackMode: 'turn' });
      if (saveState(window.localStorage, STORAGE_KEY, state)) {
        window.localStorage.setItem(TURN_MODE_SEED_KEY, '1');
      }
    }
  } catch { storageAvailable = false; }
}
if (!state.scripts.some((script) => script.id === state.activeScriptId)) {
  state.activeScriptId = state.scripts[0].id;
}
state.settings = sanitizeSettings(state.settings);

let scrollPos = 0;
let maxScroll = 0;
let expectedScrollTop = 0;
let playing = false;
let countdownEnd = 0;
let frameId = 0;
let previousFrameTime = 0;
let seekAnimation = null;
let layoutFrame = 0;
let saveTimer = 0;
let toastTimer = 0;
let dirty = false;
let parsed = { blocks: [], chapters: [], speakers: [], cues: [] };
let renderedScriptId = null;
let blockElements = [];
let grouped = { items: [], turns: [] };
let turnElements = [];
let headingElements = new Map();
let activeTurnIndex = 0;
let turnProgress = 0;
let turnDurations = [];
let remainingTurnSeconds = [0];
const isTurnMode = () => state.settings.playbackMode === 'turn';
let alignmentTop = 0;
let dragDepth = 0;
let hudHidden = false;

function activeScript() {
  return state.scripts.find((script) => script.id === state.activeScriptId);
}

function formatTime(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

function notify(message, error = false) {
  clearTimeout(toastTimer);
  ui.toast.textContent = message;
  ui.toast.dataset.error = String(error);
  ui.toast.hidden = false;
  toastTimer = window.setTimeout(() => { ui.toast.hidden = true; }, error ? 5500 : 2500);
}

function persist(showFeedback = false) {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!dirty) return;
  let saved = false;
  try {
    saved = saveState(window.localStorage, STORAGE_KEY, state);
  } catch {
    saved = false;
  }
  storageAvailable = saved;
  if (saved) {
    dirty = false;
    if (showFeedback) notify('已儲存在此瀏覽器');
  } else {
    notify('無法儲存至瀏覽器；請備份 .json，以免關閉後遺失講稿。', true);
  }
}

function markChanged(immediate = false, feedback = false) {
  dirty = true;
  clearTimeout(saveTimer);
  if (immediate) persist(feedback);
  else saveTimer = window.setTimeout(() => persist(feedback), 550);
}

function updateStats() {
  const script = activeScript();
  ui.wordCount.textContent = countWords(script.content).toLocaleString('zh-TW');
  ui.estimatedDuration.textContent = formatTime(
    isTurnMode() ? remainingTurnSeconds[0]
      : estimateReadingSeconds(script.content, state.settings.speed, state.settings.fontSize),
  );
}

function updateProgress() {
  const progress = isTurnMode()
    ? (activeTurnIndex + turnProgress) / Math.max(1, grouped.turns.length)
    : computeProgress(scrollPos, maxScroll);
  const percent = Math.round(progress * 100);
  ui.progressFill.style.transform = `scaleX(${progress})`;
  ui.progressPercent.textContent = `${percent}%`;
  ui.progressTrack.setAttribute('aria-valuenow', String(percent));
  const elapsed = scrollPos / state.settings.speed;
  const remaining = Math.max(0, maxScroll - scrollPos) / state.settings.speed;
  ui.timeHint.textContent = `已讀 ${formatTime(elapsed)} · 剩餘 ${formatTime(remaining)}`;
  if (isTurnMode()) {
    const remainingSeconds = (remainingTurnSeconds[activeTurnIndex] ?? 0)
      - (turnDurations[activeTurnIndex] ?? 0) * turnProgress;
    ui.timeHint.textContent = `第 ${grouped.turns.length ? activeTurnIndex + 1 : 0} / ${grouped.turns.length} 段 · 剩餘 ${formatTime(remainingSeconds)}`;
  }
  ui.progressPercent.title = ui.timeHint.textContent;
}

function updateMirrorOrigin() {
  // Reflect around the visible window; the viewport and its scrollbar stay untransformed.
  ui.stageMirror.style.setProperty(
    '--mirror-origin',
    `${ui.viewport.scrollTop + ui.viewport.clientHeight / 2}px`,
  );
}

function writeScroll(value) {
  scrollPos = Math.max(0, Math.min(maxScroll, value));
  ui.viewport.scrollTop = scrollPos;
  // Keep the floating-point accumulator separate from the browser's rounded value.
  expectedScrollTop = ui.viewport.scrollTop;
  updateMirrorOrigin();
  updateProgress();
}

function measureStage() {
  const settings = state.settings;
  const height = ui.viewport.clientHeight;
  if (!height) return;
  const lineBox = settings.fontSize * settings.lineHeight;
  const topHud = document.querySelector('.hud-top');
  const barTop = topHud.offsetTop + topHud.offsetHeight + 8;
  ui.speakerBar.style.top = `${barTop}px`;
  const barBottom = !hudHidden && !ui.speakerBar.hidden
    ? barTop + ui.speakerBar.offsetHeight + 12 : 0;
  const guideY = Math.min(Math.max(0, height - Math.min(lineBox, height)),
    Math.max(height * settings.guidePosition / 100, barBottom));
  const bandHeight = Math.min(lineBox, height - guideY);
  alignmentTop = settings.mirrorY
    ? Math.max(0, height - guideY - bandHeight)
    : guideY;
  root.style.setProperty('--guide-y', `${guideY}px`);
  root.style.setProperty('--guide-band-height', `${bandHeight}px`);
  ui.prompterContent.style.setProperty('--stage-top', `${alignmentTop}px`);

  const lastBlock = blockElements.at(-1);
  const lastHeight = lastBlock?.getBoundingClientRect().height || lineBox;
  const bottomPadding = Math.max(0, height - alignmentTop - Math.min(lastHeight, lineBox));
  ui.prompterContent.style.setProperty('--stage-bottom', `${bottomPadding}px`);
  maxScroll = Math.max(0, ui.viewport.scrollHeight - height);
  if (seekAnimation) seekAnimation = null;
  writeScroll(scrollPos);
  if (isTurnMode()) alignActiveTurn();
}

function scheduleLayout() {
  if (layoutFrame) return;
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = 0;
    measureStage();
  });
}

function renderLibrary() {
  const query = ui.scriptSearch.value.trim().toLocaleLowerCase();
  const fragment = document.createDocumentFragment();
  const matches = state.scripts.filter((script) =>
    `${script.title}\n${script.content}`.toLocaleLowerCase().includes(query),
  );
  for (const script of matches) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'script-card';
    button.setAttribute('aria-current', String(script.id === state.activeScriptId));
    const title = document.createElement('strong');
    title.textContent = script.title || '未命名講稿';
    const details = document.createElement('span');
    const snippet = script.content.replace(/\s+/g, ' ').trim().slice(0, 42);
    details.textContent = `${countWords(script.content).toLocaleString('zh-TW')} 字 · ${snippet || '尚無內容'}`;
    button.append(title, details);
    button.addEventListener('click', () => selectScript(script.id));
    fragment.append(button);
  }
  if (!matches.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-list';
    empty.textContent = '找不到符合的講稿';
    fragment.append(empty);
  }
  ui.scriptList.replaceChildren(fragment);
}

function renderPrompter() {
  parsed = parseScriptContent(activeScript().content, { speakerColors: state.settings.speakerColors });
  if (state.settings.focusSpeaker && !parsed.speakers.some(({ name }) => name === state.settings.focusSpeaker)) {
    state.settings.focusSpeaker = '';
    // The surrounding edit/switch persists this change; initial load stays read-only.
  }
  ui.prompterContent.classList.toggle('multi-speaker-active', state.settings.multiSpeakerMode);
  blockElements = [];
  const fragment = document.createDocumentFragment();
  grouped = groupBlocksIntoTurns(parsed.blocks);
  refreshTurnDurations();
  turnElements = [];
  headingElements = new Map();
  for (const item of grouped.items) {
    if (item.kind !== 'turn') {
      const element = document.createElement(item.kind === 'heading' ? 'h2' : 'div');
      element.className = item.kind === 'heading' ? 'prompter-heading' : 'prompter-spacer';
      if (item.kind === 'heading') {
        appendTokens(element, item.block.tokens);
        headingElements.set(item.blockIndex, { element, item });
      } else element.setAttribute('aria-hidden', 'true');
      blockElements[item.blockIndex] = element;
      fragment.append(element);
      continue;
    }
    const card = document.createElement('section');
    card.className = 'turn-card';
    card.id = item.id;
    if (item.speaker) {
      card.classList.add('has-speaker', `color-${item.speakerColorId}`);
      if (state.settings.focusSpeaker && state.settings.focusSpeaker !== item.speaker) card.classList.add('speaker-dimmed');
    }
    item.blocks.forEach((block, index) => {
      const line = document.createElement('div');
      line.className = 'turn-line';
      if (/^(?:\[中譯\]|【中譯】)/u.test((block.body ?? block.text).trim())) line.classList.add('is-translation');
      const hasBadge = state.settings.multiSpeakerMode && item.speaker;
      if (hasBadge && index === 0) {
        const badge = document.createElement('span');
        badge.className = `speaker-badge color-${item.speakerColorId}`;
        badge.textContent = item.speaker;
        line.append(badge);
      }
      appendTokens(line, hasBadge ? block.bodyTokens : block.tokens);
      card.append(line);
      blockElements[item.startBlockIndex + index] = card;
    });
    const footer = document.createElement('div');
    footer.className = 'turn-footer';
    const track = document.createElement('div');
    track.className = 'turn-progress';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('div');
    fill.className = 'turn-progress-fill';
    const meta = document.createElement('span');
    meta.className = 'turn-pacing-meta';
    track.append(fill);
    footer.append(meta, track);
    card.append(footer);
    card.addEventListener('click', () => {
      if (isTurnMode()) setActiveTurn(item.turnIndex, { resetProgress: true, smooth: true });
    });
    card.addEventListener('keydown', event => {
      if (isTurnMode() && event.key === 'Enter') {
        event.preventDefault();
        setActiveTurn(item.turnIndex, { resetProgress: true, smooth: true });
      }
    });
    turnElements.push({ card, fill, meta });
    fragment.append(card);
  }
  ui.prompterContent.replaceChildren(fragment);

  const options = document.createDocumentFragment();
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = parsed.chapters.length ? '跳至章節' : '尚無章節';
  options.append(placeholder);
  parsed.chapters.forEach((chapter, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = chapter.title;
    options.append(option);
  });
  ui.chapterSelect.replaceChildren(options);
  ui.chapterSelect.disabled = parsed.chapters.length === 0;
  activeTurnIndex = Math.max(0, Math.min(activeTurnIndex, grouped.turns.length - 1));
  if (!grouped.turns.length) { turnProgress = 0; stop(); }
  updateTurnCards();
  renderSpeakerBar();
  updateStats();
  measureStage();
}

function appendTokens(element, tokens = []) {
  for (const token of tokens) {
    const span = document.createElement('span');
    if (token.type === 'cue') {
      span.className = 'prompter-cue';
      if (state.settings.colorfulCues && token.colorId) span.classList.add(`color-${token.colorId}`);
      span.title = '演出提示，不需朗讀';
    }
    span.textContent = token.value;
    element.append(span);
  }
}

function refreshTurnDurations() {
  turnDurations = grouped.turns.map(turn => estimateTurnDurationSeconds(turn, state.settings.speed));
  remainingTurnSeconds = new Array(turnDurations.length + 1).fill(0);
  for (let i = turnDurations.length - 1; i >= 0; i -= 1) {
    remainingTurnSeconds[i] = remainingTurnSeconds[i + 1] + turnDurations[i];
  }
}

function updateTurnCards() {
  turnElements.forEach(({ card, fill }, index) => {
    const active = isTurnMode() && index === activeTurnIndex;
    card.classList.toggle('is-active', active);
    card.tabIndex = isTurnMode() ? 0 : -1;
    card.setAttribute('aria-current', String(active));
    if (!active) card.style.removeProperty('font-size');
    fill.style.setProperty('--turn-progress', '0');
  });
  updateTurnPacing();
}

function updateTurnPacing() {
  const element = turnElements[activeTurnIndex];
  if (!element) return;
  const duration = turnDurations[activeTurnIndex] ?? 1.6;
  element.fill.style.setProperty('--turn-progress', String(turnProgress));
  element.meta.textContent = `${(duration * turnProgress).toFixed(1)}s / ${duration.toFixed(1)}s`;
}

function elementOffset(element) {
  let offset = 0;
  for (let node = element; node && node !== ui.stageMirror; node = node.offsetParent) offset += node.offsetTop;
  return offset;
}

function alignActiveTurn(smooth = false) {
  const card = turnElements[activeTurnIndex]?.card;
  if (!card) return;
  const height = ui.viewport.clientHeight;
  const topHud = document.querySelector('.hud-top');
  const bottomHud = document.querySelector('.hud-bottom');
  const top = hudHidden ? 16 : Math.max(topHud.offsetTop + topHud.offsetHeight,
    ui.speakerBar.hidden ? 0 : ui.speakerBar.offsetTop + ui.speakerBar.offsetHeight) + 16;
  const bottom = hudHidden ? height - 16 : bottomHud.offsetTop - 16;
  const available = Math.max(1, bottom - top);
  // Fit long turns to the unobscured reading zone without splitting the card.
  let size = state.settings.fontSize;
  card.style.fontSize = `${size}px`;
  for (let attempt = 0; card.offsetHeight > available && size > 16 && attempt < 12; attempt += 1) {
    size = Math.max(16, size * Math.min(.92, Math.sqrt(available / card.offsetHeight)));
    card.style.fontSize = `${size}px`;
  }
  maxScroll = Math.max(0, ui.viewport.scrollHeight - height);
  const visualTop = top + Math.max(0, (available - card.offsetHeight) / 2);
  const targetTop = state.settings.mirrorY ? height - visualTop - card.offsetHeight : visualTop;
  const target = Math.max(0, Math.min(maxScroll, elementOffset(card) - targetTop));
  seekAnimation = null;
  if (smooth && !reducedMotion.matches) {
    seekAnimation = { from: scrollPos, to: target, startedAt: performance.now(), duration: 320 };
    ensureFrame();
  } else writeScroll(target);
}

function setActiveTurn(index, { resetProgress = false, smooth = false } = {}) {
  activeTurnIndex = Math.max(0, Math.min(grouped.turns.length - 1, index));
  if (resetProgress) turnProgress = 0;
  updateTurnCards();
  alignActiveTurn(smooth);
  updateProgress();
}

function navigateTurn(direction) {
  if (isTurnMode()) setActiveTurn(activeTurnIndex + direction, { resetProgress: true, smooth: true });
  else jumpTo(scrollPos + direction * 120);
}

function togglePlaybackMode() {
  changeSettings({ playbackMode: PLAYBACK_MODES.find(mode => mode !== state.settings.playbackMode) });
}

function toggleSpeakerFocus(name) {
  changeSettings({ focusSpeaker: state.settings.focusSpeaker === name ? '' : name });
}

function renderSpeakerBar() {
  const focused = document.activeElement;
  const focusKey = ui.speakerBar.contains(focused) ? focused.dataset.speakerControl : null;
  ui.speakerBar.replaceChildren();
  ui.speakerBar.hidden = !state.settings.multiSpeakerMode;
  if (ui.speakerBar.hidden) return;
  const button = (label, action, key) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.dataset.speakerControl = key;
    element.addEventListener('click', action);
    return element;
  };
  if (!parsed.speakers.length) {
    const hint = document.createElement('span');
    hint.className = 'speaker-hint';
    hint.textContent = '輸入「講者名稱：台詞」即可自動分色';
    const demo = button('載入多人示範', () => {
      const sample = DEFAULT_SCRIPTS.find((script) => script.id === 'demo-multispeaker');
      if (!state.scripts.some((script) => script.id === sample.id)) {
        state.scripts.push(createScript(sample));
      }
      ui.scriptSearch.value = '';
      selectScript(sample.id);
    }, 'demo');
    ui.speakerBar.append(hint, demo);
  } else {
    const all = button('全部', () => changeSettings({ focusSpeaker: '' }), 'all');
    all.setAttribute('aria-pressed', String(!state.settings.focusSpeaker));
    ui.speakerBar.append(all);
    for (const speaker of parsed.speakers) {
      const item = document.createElement('div');
      item.className = `speaker-item color-${speaker.colorId}`;
      const focus = button(`${speaker.name} · ${speaker.wordCount} 字`,
        () => toggleSpeakerFocus(speaker.name), `focus:${speaker.name}`);
      focus.setAttribute('aria-pressed', String(state.settings.focusSpeaker === speaker.name));
      const color = button('', () => {
        const next = COLOR_IDS[(COLOR_IDS.indexOf(speaker.colorId) + 1) % COLOR_IDS.length];
        const colors = { ...state.settings.speakerColors, [speaker.name]: next };
        // Keep the most recently changed speaker if the saved override limit is reached.
        if (Object.keys(colors).length > 32) delete colors[Object.keys(colors).find((name) => name !== speaker.name)];
        changeSettings({ speakerColors: colors });
      }, `color:${speaker.name}`);
      color.className = 'speaker-swatch';
      const label = COLOR_PALETTE.find(({ id }) => id === speaker.colorId).label;
      color.title = `${speaker.name}：${label}（點擊切換顏色）`;
      color.setAttribute('aria-label', color.title);
      const dot = document.createElement('span');
      dot.className = 'speaker-dot';
      dot.setAttribute('aria-hidden', 'true');
      color.append(dot);
      item.append(color, focus);
      ui.speakerBar.append(item);
    }
  }
  if (focusKey) {
    [...ui.speakerBar.querySelectorAll('button')]
      .find((element) => element.dataset.speakerControl === focusKey)?.focus({ preventScroll: true });
  }
}

function renderActiveScript() {
  const script = activeScript();
  if (renderedScriptId !== null && renderedScriptId !== script.id) state.settings.focusSpeaker = '';
  if (renderedScriptId !== script.id) { activeTurnIndex = 0; turnProgress = 0; }
  renderedScriptId = script.id;
  ui.scriptTitle.value = script.title;
  ui.scriptContent.value = script.content;
  renderLibrary();
  renderPrompter();
}

function selectScript(id) {
  if (id === state.activeScriptId) return;
  if (!state.scripts.some((script) => script.id === id)) return;
  stop();
  state.activeScriptId = id;
  scrollPos = 0;
  renderActiveScript();
  markChanged(true);
}

function addScript(title, content, message) {
  stop();
  const script = makeScript(title, content);
  state.scripts.push(script);
  state.activeScriptId = script.id;
  scrollPos = 0;
  ui.scriptSearch.value = '';
  renderActiveScript();
  markChanged(true);
  if (storageAvailable && message) notify(message);
}

const rangeBindings = [
  ['speed', 'speedInput', 'speedValue', (value) => isTurnMode() ? `${(value / DEFAULT_SETTINGS.speed).toFixed(1)}x (${value})` : `${value} px/s`],
  ['fontSize', 'fontSizeInput', 'fontSizeValue', (value) => `${value} px`],
  ['lineHeight', 'lineHeightInput', 'lineHeightValue', (value) => Number(value).toFixed(2)],
  ['contentWidth', 'contentWidthInput', 'contentWidthValue', (value) => `${value}%`],
  ['guidePosition', 'guidePositionInput', 'guidePositionValue', (value) => `${value}%`],
  ['dimOpacity', 'dimOpacityInput', 'dimOpacityValue', (value) => `${Math.round(value * 100)}%`],
];

function applySettings() {
  const settings = state.settings;
  refreshTurnDurations();
  root.dataset.theme = settings.theme;
  root.style.setProperty('--font-size', `${settings.fontSize}px`);
  root.style.setProperty('--line-height', String(settings.lineHeight));
  root.style.setProperty('--content-width', `${settings.contentWidth}%`);
  root.style.setProperty('--text-align', settings.align);
  root.style.setProperty('--dim-opacity', String(settings.dimOpacity));
  ui.stageMirror.classList.toggle('mirror-x', settings.mirrorX);
  ui.stageMirror.classList.toggle('mirror-y', settings.mirrorY);
  ui.guideOverlay.hidden = isTurnMode() || !settings.showGuide;
  ui.prompterContent.classList.toggle('turn-mode-active', isTurnMode());
  ui.turnModeInput.checked = isTurnMode();
  ui.playbackModeButton.setAttribute('aria-pressed', String(isTurnMode()));
  ui.playbackModeButton.textContent = isTurnMode() ? '逐段配速' : '連續捲動';
  updateTurnCards();
  ui.themeSelect.value = settings.theme;
  ui.countdownSelect.value = String(settings.countdownSeconds);
  ui.showGuideInput.checked = settings.showGuide;
  ui.multiSpeakerInput.checked = settings.multiSpeakerMode;
  ui.colorfulCuesInput.checked = settings.colorfulCues;
  ui.multiSpeakerButton.setAttribute('aria-pressed', String(settings.multiSpeakerMode));
  ui.mirrorXButton.setAttribute('aria-pressed', String(settings.mirrorX));
  ui.mirrorYButton.setAttribute('aria-pressed', String(settings.mirrorY));
  ui.alignButton.setAttribute('aria-pressed', String(settings.align === 'center'));
  ui.alignButton.textContent = settings.align === 'center' ? '置中' : '靠左';
  for (const [key, inputId, outputId, format] of rangeBindings) {
    ui[inputId].value = String(settings[key]);
    ui[outputId].textContent = format(settings[key]);
  }
  updateStats();
  scheduleLayout();
  updateProgress();
}

function changeSettings(patch) {
  const modeChanged = Object.hasOwn(patch, 'playbackMode') && patch.playbackMode !== state.settings.playbackMode;
  if (modeChanged) {
    seekAnimation = null;
    if (countdownEnd) stop();
    if (patch.playbackMode === 'turn' && turnElements.length) {
      const readingY = ui.viewport.getBoundingClientRect().top + alignmentTop;
      const distance = ({ card }) => {
        const rect = card.getBoundingClientRect();
        return readingY < rect.top ? rect.top - readingY : Math.max(0, readingY - rect.bottom);
      };
      activeTurnIndex = turnElements.reduce((nearest, entry, index) =>
        distance(entry) < distance(turnElements[nearest]) ? index : nearest, 0);
      turnProgress = 0;
    }
  }
  state.settings = sanitizeSettings({ ...state.settings, ...patch });
  applySettings();
  if (['multiSpeakerMode', 'colorfulCues', 'speakerColors', 'focusSpeaker']
    .some((key) => Object.hasOwn(patch, key))) renderPrompter();
  markChanged();
}

function updateTransport() {
  const active = playing || Boolean(countdownEnd);
  ui.playButton.setAttribute('aria-pressed', String(active));
  ui.playLabel.textContent = countdownEnd ? '取消倒數' : playing ? '暫停提詞' : '開始提詞';
  ui.playIcon.setAttribute('d', active ? 'M8 5v14M16 5v14' : 'm8 5 11 7-11 7Z');
  ui.countdownOverlay.hidden = !countdownEnd;
}

function ensureFrame() {
  if (!frameId) {
    previousFrameTime = performance.now();
    frameId = requestAnimationFrame(tick);
  }
}

function stop() {
  playing = false;
  countdownEnd = 0;
  seekAnimation = null;
  if (frameId) cancelAnimationFrame(frameId);
  frameId = 0;
  previousFrameTime = 0;
  updateTransport();
}

function startPlayback() {
  if (!activeScript().content.trim()) {
    notify('先輸入講稿，再開始提詞。');
    return;
  }
  measureStage();
  if (isTurnMode()) {
    if (!grouped.turns.length) return;
    if (turnProgress >= 1 && activeTurnIndex === grouped.turns.length - 1) setActiveTurn(0, { resetProgress: true });
  } else if (scrollPos >= maxScroll - 1 && maxScroll > 0) writeScroll(0);
  seekAnimation = null;
  if ((isTurnMode() ? activeTurnIndex === 0 && turnProgress <= 0.01 : scrollPos <= 4)
    && state.settings.countdownSeconds > 0) {
    countdownEnd = performance.now() + state.settings.countdownSeconds * 1000;
    ui.countdownNumber.textContent = String(state.settings.countdownSeconds);
  } else {
    playing = true;
  }
  updateTransport();
  ensureFrame();
}

function togglePlayback() {
  if (playing || countdownEnd) stop();
  else startPlayback();
}

function tick(now) {
  frameId = 0;
  let deltaMs = Math.min(100, Math.max(0, now - previousFrameTime));
  previousFrameTime = now;

  if (countdownEnd) {
    const remaining = Math.ceil((countdownEnd - now) / 1000);
    if (remaining > 0) {
      const text = String(remaining);
      if (ui.countdownNumber.textContent !== text) ui.countdownNumber.textContent = text;
    } else {
      countdownEnd = 0;
      playing = true;
      deltaMs = 0;
      updateTransport();
    }
  }

  if (seekAnimation) {
    const elapsed = Math.min(1, (now - seekAnimation.startedAt) / seekAnimation.duration);
    const eased = 1 - (1 - elapsed) ** 3;
    writeScroll(seekAnimation.from + (seekAnimation.to - seekAnimation.from) * eased);
    if (elapsed >= 1) seekAnimation = null;
  }
  if (playing && isTurnMode()) {
    const next = advanceTurnProgress({ turnIndex: activeTurnIndex, turnProgress,
      turnCount: grouped.turns.length,
      turnDurationSec: turnDurations[activeTurnIndex], deltaMs });
    turnProgress = next.turnProgress;
    if (next.advanced) setActiveTurn(next.turnIndex, { smooth: true });
    updateTurnPacing();
    updateProgress();
    if (next.reachedEnd) {
      playing = false;
      updateTransport();
      notify('講稿已播放完畢');
    }
  } else if (playing && !seekAnimation) {
    const next = advanceScrollPosition({
      position: scrollPos,
      maxScroll,
      speedPxPerSec: state.settings.speed,
      deltaMs,
    });
    writeScroll(next.position);
    if (next.reachedEnd) {
      playing = false;
      updateTransport();
      notify('講稿已播放完畢');
    }
  }

  if (!frameId && (playing || countdownEnd || seekAnimation)) frameId = requestAnimationFrame(tick);
}

function reset() {
  stop();
  if (isTurnMode()) setActiveTurn(0, { resetProgress: true });
  else writeScroll(0);
  ui.chapterSelect.value = '';
}

function jumpTo(position, smooth = false) {
  if (countdownEnd) stop();
  seekAnimation = null;
  const target = Math.max(0, Math.min(maxScroll, position));
  if (!smooth || reducedMotion.matches) {
    writeScroll(target);
    return;
  }
  stop();
  seekAnimation = {
    from: scrollPos,
    to: target,
    startedAt: performance.now(),
    duration: 320,
  };
  ensureFrame();
}

ui.viewport.addEventListener('scroll', () => {
  const actual = ui.viewport.scrollTop;
  if (Math.abs(actual - expectedScrollTop) > 0.01) {
    scrollPos = actual;
    expectedScrollTop = actual;
    seekAnimation = null;
    updateProgress();
  }
  updateMirrorOrigin();
}, { passive: true });

function prepareManualScroll() {
  seekAnimation = null;
  scrollPos = ui.viewport.scrollTop;
  expectedScrollTop = scrollPos;
  if (countdownEnd) stop();
}
ui.viewport.addEventListener('wheel', prepareManualScroll, { passive: true });
ui.viewport.addEventListener('touchstart', prepareManualScroll, { passive: true });
ui.viewport.addEventListener('pointerdown', prepareManualScroll, { passive: true });

ui.playbackModeButton.addEventListener('click', togglePlaybackMode);
ui.turnModeInput.addEventListener('change', () => changeSettings({ playbackMode: ui.turnModeInput.checked ? 'turn' : 'scroll' }));
ui.playButton.addEventListener('click', togglePlayback);
ui.resetButton.addEventListener('click', reset);
ui.chapterSelect.addEventListener('change', () => {
  if (ui.chapterSelect.value === '') return;
  const chapter = parsed.chapters[Number(ui.chapterSelect.value)];
  if (isTurnMode()) {
    const heading = headingElements.get(chapter?.blockIndex);
    if (heading?.item.firstTurnIndex >= 0) setActiveTurn(heading.item.firstTurnIndex, { resetProgress: true, smooth: true });
    return;
  }
  const element = blockElements[chapter?.blockIndex];
  if (!element) return;
  // offsetTop is untransformed, so chapter navigation also works in mirror mode.
  let offset = 0;
  let node = element;
  while (node && node !== ui.stageMirror) {
    offset += node.offsetTop;
    node = node.offsetParent;
  }
  jumpTo(offset - alignmentTop, true);
});

ui.scriptSearch.addEventListener('input', renderLibrary);
ui.newScript.addEventListener('click', () => {
  addScript('未命名講稿', '', '已新增講稿');
  ui.scriptTitle.focus();
  ui.scriptTitle.select();
});
ui.renameScript.addEventListener('click', () => {
  setDrawer(true);
  ui.scriptTitle.focus();
  ui.scriptTitle.select();
});
ui.duplicateScript.addEventListener('click', () => {
  const script = activeScript();
  addScript(`${script.title || '未命名講稿'}（副本）`, script.content, '已複製講稿');
});
ui.deleteScript.addEventListener('click', () => {
  if (state.scripts.length <= 1) {
    notify('至少需要保留一份講稿；你可以清空內容重新開始。');
    return;
  }
  stop();
  const index = state.scripts.findIndex((script) => script.id === state.activeScriptId);
  state.scripts.splice(index, 1);
  state.activeScriptId = state.scripts[Math.min(index, state.scripts.length - 1)].id;
  scrollPos = 0;
  renderActiveScript();
  markChanged(true);
  if (storageAvailable) notify('已刪除講稿');
});
ui.scriptTitle.addEventListener('input', () => {
  const script = activeScript();
  script.title = ui.scriptTitle.value.trim() || '未命名講稿';
  script.updatedAt = Date.now();
  renderLibrary();
  markChanged(false, true);
});
ui.scriptTitle.addEventListener('blur', () => {
  ui.scriptTitle.value = activeScript().title;
  persist();
});
ui.scriptTitle.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    ui.scriptTitle.blur();
    ui.scriptContent.focus();
  }
});
ui.scriptContent.addEventListener('input', () => {
  const script = activeScript();
  script.content = ui.scriptContent.value;
  script.updatedAt = Date.now();
  renderPrompter();
  renderLibrary();
  markChanged(false, true);
});

for (const [key, inputId] of rangeBindings) {
  ui[inputId].addEventListener('input', () => changeSettings({ [key]: Number(ui[inputId].value) }));
  ui[inputId].addEventListener('change', () => persist());
}
ui.themeSelect.addEventListener('change', () => changeSettings({ theme: ui.themeSelect.value }));
ui.countdownSelect.addEventListener('change', () => {
  if (countdownEnd) stop();
  changeSettings({ countdownSeconds: Number(ui.countdownSelect.value) });
});
ui.showGuideInput.addEventListener('change', () => changeSettings({ showGuide: ui.showGuideInput.checked }));
ui.multiSpeakerButton.addEventListener('click', () => changeSettings({ multiSpeakerMode: !state.settings.multiSpeakerMode }));
ui.multiSpeakerInput.addEventListener('change', () => changeSettings({ multiSpeakerMode: ui.multiSpeakerInput.checked }));
ui.colorfulCuesInput.addEventListener('change', () => changeSettings({ colorfulCues: ui.colorfulCuesInput.checked }));
ui.mirrorXButton.addEventListener('click', () => changeSettings({ mirrorX: !state.settings.mirrorX }));
ui.mirrorYButton.addEventListener('click', () => changeSettings({ mirrorY: !state.settings.mirrorY }));
ui.alignButton.addEventListener('click', () => changeSettings({ align: state.settings.align === 'left' ? 'center' : 'left' }));

function setDrawer(open) {
  ui.app.classList.toggle('drawer-open', open);
  ui.editorDrawer.inert = !open || hudHidden;
  ui.toggleDrawer.setAttribute('aria-expanded', String(open));
  scheduleLayout();
}
ui.toggleDrawer.addEventListener('click', () => setDrawer(!ui.app.classList.contains('drawer-open')));
ui.closeDrawer.addEventListener('click', () => {
  ui.toggleDrawer.focus();
  setDrawer(false);
});

function setDisplay(open, restoreFocus = false) {
  ui.displayPanel.hidden = !open;
  ui.displayButton.setAttribute('aria-expanded', String(open));
  if (!open && restoreFocus) ui.displayButton.focus();
}
ui.displayButton.addEventListener('click', () => setDisplay(ui.displayPanel.hidden));
ui.closeDisplay.addEventListener('click', () => setDisplay(false, true));
document.addEventListener('pointerdown', (event) => {
  if (!ui.displayPanel.hidden
    && !ui.displayPanel.contains(event.target)
    && !ui.displayButton.contains(event.target)) setDisplay(false);
});

function setHud(hidden) {
  hudHidden = hidden;
  if (hidden) setDisplay(false);
  ui.app.classList.toggle('hud-hidden', hidden);
  ui.restoreHud.hidden = !hidden;
  ui.editorDrawer.inert = hidden || !ui.app.classList.contains('drawer-open');
  if (hidden) ui.restoreHud.focus({ preventScroll: true });
  else ui.hideHud.focus({ preventScroll: true });
  scheduleLayout();
}
ui.hideHud.addEventListener('click', () => setHud(true));
ui.restoreHud.addEventListener('click', () => setHud(false));

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (root.requestFullscreen) await root.requestFullscreen();
    else notify('此瀏覽器不支援全螢幕模式。', true);
  } catch {
    notify('無法切換全螢幕，請確認瀏覽器權限。', true);
  }
}
ui.fullscreenButton.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  const full = Boolean(document.fullscreenElement);
  ui.fullscreenButton.setAttribute('aria-pressed', String(full));
  ui.fullscreenButton.setAttribute('aria-label', full ? '離開全螢幕' : '進入全螢幕');
  scheduleLayout();
});

function toggleShortcuts() {
  if (ui.shortcutsDialog.open) ui.shortcutsDialog.close();
  else {
    stop();
    setDisplay(false);
    ui.shortcutsDialog.showModal();
  }
}
ui.shortcutsButton.addEventListener('click', toggleShortcuts);
ui.closeShortcuts.addEventListener('click', () => ui.shortcutsDialog.close());
ui.shortcutsDialog.addEventListener('click', (event) => {
  if (event.target !== ui.shortcutsDialog) return;
  const rect = ui.shortcutsDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right
    || event.clientY < rect.top || event.clientY > rect.bottom) ui.shortcutsDialog.close();
});

function isEditing(element) {
  return element instanceof Element
    && (element.matches('input, textarea, select') || element.isContentEditable);
}

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (event.key === 'Escape') {
    if (ui.shortcutsDialog.open) {
      event.preventDefault();
      ui.shortcutsDialog.close();
    }
    if (!ui.displayPanel.hidden) setDisplay(false, true);
    if (hudHidden) setHud(false);
    return;
  }
  if (isEditing(event.target) || isEditing(document.activeElement)) return;
  const key = event.key.toLowerCase();
  if (ui.shortcutsDialog.open) {
    if (key === '?' || (event.shiftKey && event.code === 'Slash')) {
      event.preventDefault();
      ui.shortcutsDialog.close();
    }
    return;
  }
  const actions = {
    p: () => changeSettings({ multiSpeakerMode: !state.settings.multiSpeakerMode }),
    ' ': togglePlayback,
    arrowup: () => changeSettings({ speed: Math.min(300, state.settings.speed + 5) }),
    w: () => changeSettings({ speed: Math.min(300, state.settings.speed + 5) }),
    arrowdown: () => changeSettings({ speed: Math.max(10, state.settings.speed - 5) }),
    s: () => changeSettings({ speed: Math.max(10, state.settings.speed - 5) }),
    v: togglePlaybackMode,
    arrowleft: () => navigateTurn(-1),
    arrowright: () => navigateTurn(1),
    pageup: () => navigateTurn(-1),
    pagedown: () => navigateTurn(1),
    home: reset,
    r: reset,
    m: () => changeSettings({ mirrorX: !state.settings.mirrorX }),
    f: toggleFullscreen,
    e: () => {
      if (hudHidden) setHud(false);
      setDrawer(!ui.app.classList.contains('drawer-open'));
    },
    h: () => setHud(!hudHidden),
    '[': () => changeSettings({ fontSize: Math.max(24, state.settings.fontSize - 4) }),
    ']': () => changeSettings({ fontSize: Math.min(120, state.settings.fontSize + 4) }),
    '?': toggleShortcuts,
  };
  if (state.settings.multiSpeakerMode) {
    actions['0'] = () => changeSettings({ focusSpeaker: '' });
    parsed.speakers.slice(0, 8).forEach((speaker, index) => {
      actions[String(index + 1)] = () => toggleSpeakerFocus(speaker.name);
    });
  }
  const action = event.shiftKey && event.code === 'Slash' ? toggleShortcuts : actions[key];
  if (!action) return;
  event.preventDefault();
  const repeatable = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 's', '[', ']'];
  if (event.repeat && !repeatable.includes(key)) return;
  action();
});

function safeFilename(title) {
  return (title || '講稿').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '').slice(0, 100) || '講稿';
}

function download(text, filename, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function importTextFile(file) {
  if (!file) return;
  if (!/\.(txt|md)$/i.test(file.name)) {
    notify('請選擇 .txt 或 .md 講稿檔案。', true);
    return;
  }
  try {
    const content = (await file.text()).replace(/^\uFEFF/, '');
    const title = file.name.replace(/\.(txt|md)$/i, '') || '匯入的講稿';
    addScript(title, content, `已匯入「${title}」`);
  } catch {
    notify('無法讀取檔案，請確認檔案可用並使用 UTF-8 編碼。', true);
  }
}
ui.importText.addEventListener('click', () => ui.textFileInput.click());
ui.textFileInput.addEventListener('change', async () => {
  const file = ui.textFileInput.files?.[0];
  ui.textFileInput.value = '';
  await importTextFile(file);
});
ui.exportText.addEventListener('click', () => {
  try {
    const script = activeScript();
    download(script.content, `${safeFilename(script.title)}.txt`, 'text/plain;charset=utf-8');
    notify('已準備講稿下載');
  } catch {
    notify('無法產生下載檔案，請稍後再試。', true);
  }
});
ui.backupWorkspace.addEventListener('click', () => {
  try {
    const date = new Date().toISOString().slice(0, 10);
    download(exportWorkspaceJson(state), `本地提詞機備份-${date}.json`, 'application/json;charset=utf-8');
    notify('已準備工作區備份下載');
  } catch {
    notify('無法建立備份，請稍後再試。', true);
  }
});
ui.restoreWorkspace.addEventListener('click', () => ui.jsonFileInput.click());
ui.jsonFileInput.addEventListener('change', async () => {
  const file = ui.jsonFileInput.files?.[0];
  ui.jsonFileInput.value = '';
  if (!file) return;
  try {
    const restored = parseImportedWorkspaceJson((await file.text()).replace(/^\uFEFF/, ''));
    if (!restored.scripts.length) throw new Error('Empty workspace');
    // Preserve the current workspace as a download before replacing its contents.
    download(exportWorkspaceJson(state), `還原前備份-${Date.now()}.json`, 'application/json;charset=utf-8');
    stop();
    state = restored;
    scrollPos = 0;
    ui.scriptSearch.value = '';
    applySettings();
    renderActiveScript();
    markChanged(true);
    if (storageAvailable) notify('已還原工作區，並準備下載還原前的備份。');
  } catch {
    notify('無法還原：請選擇有效的本地提詞機 .json 備份。原工作區未被取代。', true);
  }
});

ui.dropZone.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth += 1;
  ui.dropZone.classList.add('drag-over');
});
ui.dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
});
ui.dropZone.addEventListener('dragleave', (event) => {
  event.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) ui.dropZone.classList.remove('drag-over');
});
ui.dropZone.addEventListener('drop', async (event) => {
  event.preventDefault();
  dragDepth = 0;
  ui.dropZone.classList.remove('drag-over');
  const files = Array.from(event.dataTransfer?.files || []);
  for (const file of files) await importTextFile(file);
});
document.addEventListener('dragover', (event) => {
  if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
});
document.addEventListener('drop', (event) => {
  if (event.dataTransfer?.files.length) event.preventDefault();
  dragDepth = 0;
  ui.dropZone.classList.remove('drag-over');
});
document.addEventListener('dragend', () => {
  dragDepth = 0;
  ui.dropZone.classList.remove('drag-over');
});

window.addEventListener('resize', scheduleLayout);
if ('ResizeObserver' in window) {
  const observer = new ResizeObserver(scheduleLayout);
  observer.observe(ui.viewport);
  observer.observe(document.querySelector('.hud-top'));
  observer.observe(ui.speakerBar);
  observer.observe(document.querySelector('.hud-bottom'));
}
ui.app.addEventListener('transitionend', (event) => {
  if (event.propertyName === 'grid-template-columns') scheduleLayout();
});
document.addEventListener('visibilitychange', () => {
  previousFrameTime = performance.now();
  if (document.hidden) persist();
});
window.addEventListener('pagehide', () => persist());
window.addEventListener('beforeunload', () => persist());

setDrawer(!window.matchMedia('(max-width: 800px)').matches);
applySettings();
renderActiveScript();
updateTransport();
scheduleLayout();
if (!storageAvailable) {
  notify('瀏覽器儲存空間無法使用；請使用 .json 備份保存工作。', true);
}
