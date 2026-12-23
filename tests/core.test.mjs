import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAYBACK_MODES, groupBlocksIntoTurns, estimateTurnDurationSeconds, advanceTurnProgress,
  STORAGE_KEY,
  THEMES,
  DEFAULT_SETTINGS,
  DEFAULT_SCRIPTS,
  COLOR_PALETTE,
  COLOR_IDS,
  EMU_WAR_SCRIPT_ID,
  EMU_WAR_SPEAKER_COLORS,
  extractSpeakerLine,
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
  parseImportedWorkspaceJson
} from '../src/core.mjs';

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    }
  };
}

test('逐段模式：設定驗證與 version 1 相容', () => {
  assert.deepEqual(PLAYBACK_MODES, ['turn', 'scroll']);
  assert.ok(Object.isFrozen(PLAYBACK_MODES));
  for (const playbackMode of PLAYBACK_MODES) assert.equal(sanitizeSettings({ playbackMode }).playbackMode, playbackMode);
  for (const playbackMode of [undefined, null, '', 'invalid', 1, true]) {
    assert.equal(sanitizeSettings({ playbackMode }).playbackMode, 'turn');
  }
  const legacy = { version: 1, scripts: [{ id: 'old', title: '舊稿', content: '保留原稿' }], settings: { speed: 90 } };
  const loaded = loadState({ getItem: () => JSON.stringify(legacy) });
  assert.equal(loaded.settings.playbackMode, 'turn');
  assert.equal(loaded.settings.speed, 90);
  assert.equal(loaded.scripts[0].content, '保留原稿');
  assert.equal(parseImportedWorkspaceJson(JSON.stringify(legacy)).settings.playbackMode, 'turn');
  loaded.settings.playbackMode = 'scroll';
  assert.equal(parseImportedWorkspaceJson(exportWorkspaceJson(loaded)).settings.playbackMode, 'scroll');
});

test('整段卡片：鴯鶓戰爭精確保留 46 講者段落及 1 附錄', () => {
  const parsed = parseScriptContent(DEFAULT_SCRIPTS.find(s => s.id === EMU_WAR_SCRIPT_ID).content);
  const before = JSON.stringify(parsed.blocks);
  const { items, turns } = groupBlocksIntoTurns(parsed.blocks);
  assert.equal(turns.length, 47);
  assert.equal(turns.filter(turn => turn.speaker).length, 46);
  assert.equal(new Set(turns.filter(turn => turn.speaker).map(turn => turn.speaker)).size, 5);
  const target = turns.find(turn => turn.blocks.some(block => block.body === 'Yes! And the government sent the army!'));
  assert.equal(target.speaker, 'E 回答者');
  assert.ok(target.blocks.some(block => block.body === '[中譯] 對！而且政府派了「軍隊」去！'));
  assert.equal(target.blocks.length, 2);
  turns.forEach((turn, index) => {
    assert.equal(turn.turnIndex, index);
    assert.equal(turn.id, `turn-${index}`);
    assert.equal(turn.blocks.length, turn.endBlockIndex - turn.startBlockIndex + 1);
    assert.equal(items.includes(turn), true);
  });
  items.forEach((item, index) => {
    if (item.kind === 'heading') assert.equal(item.firstTurnIndex, items.slice(index + 1).find(next => next.kind === 'turn')?.turnIndex ?? -1);
  });
  assert.equal(JSON.stringify(parsed.blocks), before);
});

test('整段卡片：連續講者起始行各自成段，延續行及動作合併', () => {
  const source = '# 一\nA：Hello\n[中譯] 你好\n【動作：揮手】\nA：Again\nB：Hi\n\n旁白文字\n延續文字\n# 二\n# 三\n結尾\n# 空章';
  const { items, turns } = groupBlocksIntoTurns(parseScriptContent(source).blocks);
  assert.deepEqual(turns.map(turn => turn.blocks.length), [3, 1, 1, 2, 1]);
  assert.deepEqual(items.filter(item => item.kind === 'heading').map(item => item.firstTurnIndex), [0, 4, 4, -1]);
  assert.equal(items.filter(item => item.kind === 'spacer').length, 1);
  const demo = parseScriptContent(DEFAULT_SCRIPTS.find(s => s.id === 'demo-multispeaker').content);
  assert.equal(groupBlocksIntoTurns(demo.blocks).turns.length, demo.blocks.filter(block => block.isSpeakerStart).length);
  assert.deepEqual(groupBlocksIntoTurns([]), { items: [], turns: [] });
});

const pacingTurn = (...lines) => ({ blocks: lines.map(body => ({ body })) });

test('逐段配速：中譯不重複計時，只有中譯仍可播放', () => {
  const english = 'Yes! And the government sent the army!';
  const duration = estimateTurnDurationSeconds(pacingTurn(english));
  for (const translation of ['[中譯] 對！而且政府派了軍隊去！', '【中譯】 對！而且政府派了軍隊去！']) {
    assert.equal(estimateTurnDurationSeconds(pacingTurn(english, translation)), duration);
    assert.ok(estimateTurnDurationSeconds(pacingTurn(translation)) > 1.6);
  }
  assert.equal(estimateTurnDurationSeconds({ blocks: [{ text: english }] }), duration);
});

test('逐段配速：中英速率、停頓、靜默動作與名字占位符', () => {
  const text = 'One two three four five six seven eight nine';
  const duration = estimateTurnDurationSeconds(pacingTurn(text));
  assert.equal(duration, 4.65);
  assert.equal(estimateTurnDurationSeconds(pacingTurn(text + ' [停頓 2秒]')), duration + 2);
  assert.equal(estimateTurnDurationSeconds(pacingTurn(text + ' 【停頓 3秒】')), duration + 3);
  assert.equal(estimateTurnDurationSeconds(pacingTurn(text + ' 【動作：揮手】')), duration);
  assert.ok(estimateTurnDurationSeconds(pacingTurn(text + ' [E的名字]')) > duration);
  assert.equal(estimateTurnDurationSeconds(pacingTurn('一二三四五六七')), 2.65);
  assert.equal(estimateTurnDurationSeconds(pacingTurn(text + ' [停頓 999秒]')), duration + 30);
});

test('逐段配速：速度比例、短句下限與無效輸入', () => {
  const turn = pacingTurn('One two three four five six seven eight nine');
  const normal = estimateTurnDurationSeconds(turn);
  assert.equal(estimateTurnDurationSeconds(turn, 130), Number((normal / 2).toFixed(2)));
  assert.equal(estimateTurnDurationSeconds(turn, 32.5), normal * 2);
  assert.equal(estimateTurnDurationSeconds(pacingTurn('Bye!')), 1.6);
  assert.equal(estimateTurnDurationSeconds(pacingTurn('Bye!'), 300), 0.7);
  for (const speed of [NaN, Infinity, undefined, '65']) assert.equal(estimateTurnDurationSeconds(turn, speed), normal);
  assert.equal(estimateTurnDurationSeconds(undefined), 1.6);
});

test('逐段推進：小數進度、換段及最後一段完成', () => {
  assert.deepEqual(advanceTurnProgress({ turnCount: 3, turnProgress: .1, deltaMs: 500, turnDurationSec: 2 }),
    { turnIndex: 0, turnProgress: .35, advanced: false, reachedEnd: false });
  assert.deepEqual(advanceTurnProgress({ turnCount: 3, turnProgress: .9, deltaMs: 500 }),
    { turnIndex: 1, turnProgress: 0, advanced: true, reachedEnd: false });
  assert.deepEqual(advanceTurnProgress({ turnIndex: 2, turnCount: 3, deltaMs: 90000 }),
    { turnIndex: 2, turnProgress: 1, advanced: false, reachedEnd: true });
  assert.deepEqual(advanceTurnProgress({ turnCount: 1, deltaMs: 2000 }),
    { turnIndex: 0, turnProgress: 1, advanced: false, reachedEnd: true });
});

test('逐段推進：空段落、無效值與零時間安全處理', () => {
  const empty = { turnIndex: 0, turnProgress: 0, advanced: false, reachedEnd: false };
  assert.deepEqual(advanceTurnProgress(), empty);
  for (const turnCount of [0, -1, NaN, Infinity, '3']) assert.deepEqual(advanceTurnProgress({ turnCount, deltaMs: 100 }), empty);
  for (const bad of [0, -2, NaN, Infinity, 'bad']) {
    const result = advanceTurnProgress({ turnCount: 3, turnIndex: bad, turnProgress: bad, turnDurationSec: bad, deltaMs: bad });
    assert.ok(Number.isFinite(result.turnIndex));
    assert.ok(Number.isFinite(result.turnProgress));
  }
  assert.equal(advanceTurnProgress({ turnCount: 2, turnProgress: .5, deltaMs: 0 }).turnProgress, .5);
  assert.equal(advanceTurnProgress({ turnCount: 2, turnDurationSec: 0, deltaMs: 100 }).turnProgress, .05);
});

function sampleState() {
  return {
    version: 1,
    activeScriptId: 'second',
    scripts: [
      createScript({
        id: 'first',
        title: '開場',
        content: '# 歡迎\n大家好',
        updatedAt: '2026-01-01T00:00:00Z'
      }),
      createScript({
        id: 'second',
        title: '結語',
        content: '謝謝大家！',
        updatedAt: '2026-01-02T00:00:00Z'
      })
    ],
    settings: sanitizeSettings({ speed: 90, theme: 'oled', showGuide: false })
  };
}

test('公開常數與預設示範講稿', () => {
  assert.equal(STORAGE_KEY, 'teleprompter-app-state-v1');
  assert.deepEqual(THEMES, ['dark', 'oled', 'light', 'chroma']);
  assert.ok(Object.isFrozen(THEMES));
  assert.ok(Object.isFrozen(DEFAULT_SETTINGS));
  assert.deepEqual(DEFAULT_SETTINGS, {
    playbackMode: 'turn',
    speed: 65,
    fontSize: 56,
    lineHeight: 1.6,
    contentWidth: 76,
    guidePosition: 32,
    align: 'left',
    theme: 'dark',
    mirrorX: false,
    mirrorY: false,
    countdownSeconds: 3,
    showGuide: true,
    dimOpacity: 0.45,
    multiSpeakerMode: false,
    colorfulCues: true,
    speakerColors: {},
    focusSpeaker: ''
  });
  assert.equal(DEFAULT_SCRIPTS.length, 4);
  assert.deepEqual(
    DEFAULT_SCRIPTS.map(({ id, title }) => ({ id, title })),
    [
      { id: 'demo-quickstart', title: '提詞機快速上手' },
      { id: 'demo-keynote', title: '新品發表開場示範' },
      { id: 'demo-multispeaker', title: '雙人訪談示範（多人模式）' },
      { id: EMU_WAR_SCRIPT_ID, title: 'The Great Emu War (1932)《澳洲鴯鶓戰爭》' }
    ]
  );
  for (const script of DEFAULT_SCRIPTS) {
    assert.ok(parseScriptContent(script.content).chapters.length >= 2);
    assert.match(script.content, /\[[^\]]+\]/);
    assert.match(script.content, /【[^】]+】/);
    assert.equal(new Date(script.updatedAt).toISOString(), script.updatedAt);
  }
});

test('內建澳洲鴯鶓戰爭講稿：正確拆分 5 個角色、46 段台詞、6 個章節且無誤判', () => {
  const emu = DEFAULT_SCRIPTS.find(script => script.id === EMU_WAR_SCRIPT_ID);
  assert.ok(emu);
  const parsed = parseScriptContent(emu.content, { speakerColors: EMU_WAR_SPEAKER_COLORS });
  assert.deepEqual(
    parsed.speakers.map(({ name, colorId }) => ({ name, colorId })),
    [
      { name: 'S 說書人', colorId: 'emerald' },
      { name: 'A 發問者A', colorId: 'orange' },
      { name: 'B 發問者B', colorId: 'violet' },
      { name: 'E 回答者', colorId: 'sky' },
      { name: 'All 全體', colorId: 'rose' }
    ]
  );
  const speakerStarts = parsed.blocks.filter(block => block.isSpeakerStart);
  assert.equal(speakerStarts.length, 46);
  assert.equal(parsed.chapters.length, 6);
  const distinctCueColors = new Set(parsed.cues.map(cue => cue.colorId));
  assert.equal(distinctCueColors.size, COLOR_IDS.length);
});

test('sanitizeSettings：預設值、部分設定與獨立物件', () => {
  for (const value of [undefined, null, [], 'bad', 42, true]) {
    assert.deepEqual(sanitizeSettings(value), DEFAULT_SETTINGS);
  }
  const result = sanitizeSettings({ speed: 77, unknown: 'ignored' });
  assert.deepEqual(result, { ...DEFAULT_SETTINGS, speed: 77 });
  assert.notEqual(result, DEFAULT_SETTINGS);
  assert.equal('unknown' in result, false);
});

test('sanitizeSettings：上下界、精度與有效選項', () => {
  const limits = {
    speed: [10, 300],
    fontSize: [24, 120],
    lineHeight: [1.2, 2.4],
    contentWidth: [40, 100],
    guidePosition: [15, 60],
    dimOpacity: [0, 0.85]
  };
  for (const [key, [minimum, maximum]] of Object.entries(limits)) {
    assert.equal(sanitizeSettings({ [key]: -1000 })[key], minimum);
    assert.equal(sanitizeSettings({ [key]: 1000 })[key], maximum);
  }
  assert.equal(sanitizeSettings({ lineHeight: 1.678 }).lineHeight, 1.68);
  assert.equal(sanitizeSettings({ dimOpacity: 0.456 }).dimOpacity, 0.46);
  assert.equal(sanitizeSettings({ align: 'center' }).align, 'center');
  for (const theme of THEMES) {
    assert.equal(sanitizeSettings({ theme }).theme, theme);
  }
  for (const countdownSeconds of [0, 3, 5]) {
    assert.equal(sanitizeSettings({ countdownSeconds }).countdownSeconds, countdownSeconds);
  }
});

test('sanitizeSettings：拒絕錯誤型別、非有限數字與不合法列舉', () => {
  const numericKeys = [
    'speed', 'fontSize', 'lineHeight', 'contentWidth', 'guidePosition', 'dimOpacity'
  ];
  for (const key of numericKeys) {
    for (const value of [NaN, Infinity, -Infinity, '50', null, {}, [], true]) {
      assert.equal(sanitizeSettings({ [key]: value })[key], DEFAULT_SETTINGS[key]);
    }
  }
  assert.equal(sanitizeSettings({ theme: 'neon' }).theme, 'dark');
  assert.equal(sanitizeSettings({ align: 'right' }).align, 'left');
  for (const value of ['3', 1, 4, null, NaN, Infinity]) {
    assert.equal(sanitizeSettings({ countdownSeconds: value }).countdownSeconds, 3);
  }
  for (const key of ['mirrorX', 'mirrorY', 'showGuide', 'multiSpeakerMode', 'colorfulCues']) {
    assert.equal(sanitizeSettings({ [key]: true })[key], true);
    assert.equal(sanitizeSettings({ [key]: false })[key], false);
    for (const value of ['true', 'false', 1, 0, null, {}, []]) {
      assert.equal(sanitizeSettings({ [key]: value })[key], DEFAULT_SETTINGS[key]);
    }
  }
});

test('createScript：預設值、唯一 ID、字串轉換與 ISO 日期', () => {
  const first = createScript();
  assert.ok(first.id.length > 0);
  assert.equal(first.title, '未命名講稿');
  assert.equal(first.content, '');
  assert.equal(new Date(first.updatedAt).toISOString(), first.updatedAt);
  const ids = new Set(Array.from({ length: 100 }, () => createScript().id));
  assert.equal(ids.size, 100);

  assert.deepEqual(createScript({
    id: ' custom ',
    title: ' 標題 ',
    content: 123,
    updatedAt: '2026-02-01T00:00:00Z'
  }), {
    id: 'custom',
    title: '標題',
    content: '123',
    updatedAt: '2026-02-01T00:00:00.000Z'
  });
  assert.equal(createScript({ title: '  ', content: null }).title, '未命名講稿');
  assert.equal(createScript({ content: null }).content, '');
  assert.equal(createScript({ content: false }).content, 'false');
  assert.equal(createScript({ updatedAt: 0 }).updatedAt, '1970-01-01T00:00:00.000Z');
  assert.ok(Number.isFinite(Date.parse(createScript({ updatedAt: 'bad' }).updatedAt)));
});

test('normalizeScripts：過濾無效 ID、保留唯一值與複製預設資料', () => {
  const normalized = normalizeScripts([
    null, 'bad', [], {}, { id: '' }, { id: ' ' }, { id: 42 },
    { id: ' a ', title: '第一篇', content: 12 },
    { id: 'a', title: '重複', content: '忽略' },
    { id: 'b', title: '', content: null }
  ]);
  assert.equal(normalized.length, 2);
  assert.deepEqual(normalized.map(script => script.id), ['a', 'b']);
  assert.equal(normalized[0].content, '12');
  assert.equal(normalized[1].title, '未命名講稿');
  assert.equal(normalized[1].content, '');

  for (const input of [undefined, null, {}, [], [null, {}, { id: '' }]]) {
    const fallback = normalizeScripts(input);
    assert.deepEqual(fallback, DEFAULT_SCRIPTS);
    assert.notEqual(fallback, DEFAULT_SCRIPTS);
    assert.notEqual(fallback[0], DEFAULT_SCRIPTS[0]);
    fallback[0].title = '修改複本';
    assert.equal(DEFAULT_SCRIPTS[0].title, '提詞機快速上手');
  }
});

test('parseScriptContent：換行、章節、段落、空白與內嵌提示', () => {
  const parsed = parseScriptContent(
    ' # 開場 [停頓 2秒]\r\n你好【微笑】世界\r  \n# 結語\n謝謝'
  );
  assert.deepEqual(parsed.chapters, [
    { id: 'chapter-0', title: '開場 [停頓 2秒]', blockIndex: 0 },
    { id: 'chapter-1', title: '結語', blockIndex: 3 }
  ]);
  assert.deepEqual(parsed.blocks[0], {
    type: 'heading',
    id: 'chapter-0',
    text: '開場 [停頓 2秒]',
    speaker: null, speakerColorId: null, isSpeakerStart: false,
    tokens: [
      { type: 'text', value: '開場 ' },
      { type: 'cue', value: '[停頓 2秒]', colorId: 'sky' }
    ]
  });
  assert.deepEqual(parsed.blocks[1], {
    type: 'paragraph',
    id: 'line-1',
    text: '你好【微笑】世界',
    speaker: null, speakerColorId: null, isSpeakerStart: false,
    body: '你好【微笑】世界',
    bodyTokens: [
      { type: 'text', value: '你好' },
      { type: 'cue', value: '【微笑】', colorId: 'amber' },
      { type: 'text', value: '世界' }
    ],
    tokens: [
      { type: 'text', value: '你好' },
      { type: 'cue', value: '【微笑】', colorId: 'amber' },
      { type: 'text', value: '世界' }
    ]
  });
  assert.deepEqual(parsed.blocks[2], {
    type: 'spacer', id: 'spacer-2', text: '', tokens: [],
    speaker: null, speakerColorId: null, isSpeakerStart: false
  });
  assert.equal(parsed.blocks[4].id, 'line-4');
});

test('parseScriptContent：純文字安全、相鄰提示與不完整語法', () => {
  const source = '<script>alert(1)</script>';
  assert.deepEqual(parseScriptContent(source).blocks[0].tokens, [
    { type: 'text', value: source }
  ]);
  assert.deepEqual(parseScriptContent('[停頓]【微笑】').blocks[0].tokens, [
    { type: 'cue', value: '[停頓]', colorId: 'sky' },
    { type: 'cue', value: '【微笑】', colorId: 'amber' }
  ]);
  for (const value of ['[]【】', '[未結束', '#沒有空格', '## 第二層']) {
    const block = parseScriptContent(value).blocks[0];
    assert.equal(block.type, 'paragraph');
    assert.deepEqual(block.tokens, [{ type: 'text', value }]);
  }
  assert.equal(parseScriptContent('').blocks[0].type, 'spacer');
  assert.deepEqual(parseScriptContent(null).chapters, []);
  assert.equal(parseScriptContent('[跨行\n提示]').blocks.length, 2);
});

test('COLOR_PALETTE / COLOR_IDS：八色順序、標籤與深層凍結', () => {
  assert.deepEqual(COLOR_IDS, ['sky', 'amber', 'emerald', 'rose', 'violet', 'orange', 'cyan', 'pink']);
  assert.deepEqual(COLOR_PALETTE.map(({ label }) => label), ['天藍', '琥珀', '翠綠', '玫紅', '紫羅蘭', '亮橘', '青藍', '粉紅']);
  assert.deepEqual(COLOR_PALETTE.map(({ id }) => id), COLOR_IDS);
  assert.ok(Object.isFrozen(COLOR_IDS));
  assert.ok(Object.isFrozen(COLOR_PALETTE));
  assert.ok(COLOR_PALETTE.every(Object.isFrozen));
  assert.ok(Object.isFrozen(DEFAULT_SETTINGS.speakerColors));
});

test('sanitizeSettings：講者配色清理、32 筆上限與獨立普通物件', () => {
  const input = { ' 主持人 ': 'rose', Guest: 'cyan', '': 'sky', '   ': 'amber', ['長'.repeat(33)]: 'sky', bad: 'red', number: 1 };
  const result = sanitizeSettings({ speakerColors: input });
  assert.deepEqual(result.speakerColors, { 主持人: 'rose', Guest: 'cyan' });
  assert.equal(Object.getPrototypeOf(result.speakerColors), Object.prototype);
  result.speakerColors.Guest = 'pink';
  assert.equal(input.Guest, 'cyan');
  for (const value of [null, [], 'sky', 1, true, new Date(), new Map(), Object.create({ A: 'sky' })]) {
    assert.deepEqual(sanitizeSettings({ speakerColors: value }).speakerColors, {});
  }
  const first = sanitizeSettings();
  const second = sanitizeSettings();
  first.speakerColors.A = 'sky';
  assert.deepEqual(second.speakerColors, {});
  assert.deepEqual(DEFAULT_SETTINGS.speakerColors, {});
  assert.notEqual(first.speakerColors, second.speakerColors);
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`Speaker ${i}`, COLOR_IDS[i % 8]]));
  assert.equal(Object.keys(sanitizeSettings({ speakerColors: many }).speakerColors).length, 32);
  assert.deepEqual(Object.keys(sanitizeSettings({ speakerColors: many }).speakerColors), Object.keys(many).slice(0, 32));
  const special = sanitizeSettings({ speakerColors: JSON.parse('{"__proto__":"sky","constructor":"pink"}') }).speakerColors;
  assert.equal(Object.getPrototypeOf(special), Object.prototype);
  assert.equal(special.__proto__, 'sky');
  assert.equal(special.constructor, 'pink');
  assert.equal(sanitizeSettings({ speakerColors: { ['長'.repeat(32)]: 'sky' } }).speakerColors['長'.repeat(32)], 'sky');
});

test('sanitizeSettings：焦點講者修剪、長度與型別', () => {
  assert.equal(sanitizeSettings({ focusSpeaker: '  主持人  ' }).focusSpeaker, '主持人');
  assert.equal(sanitizeSettings({ focusSpeaker: '長'.repeat(40) }).focusSpeaker, '長'.repeat(32));
  for (const focusSpeaker of [undefined, null, 1, true, {}, []]) {
    assert.equal(sanitizeSettings({ focusSpeaker }).focusSpeaker, '');
  }
});

test('extractSpeakerLine：中英文、@、冒號、空白與空台詞', () => {
  for (const [line, speaker, body] of [
    ['主持人：大家好', '主持人', '大家好'],
    ['  @Guest: \tHello world  ', 'Guest', 'Hello world  '],
    [' @ Mary Jane ： 好', 'Mary Jane', '好'],
    ['旁白:', '旁白', ''],
    ['A: https://example.com', 'A', 'https://example.com'],
    ['名'.repeat(16) + ': body', '名'.repeat(16), 'body']
  ]) assert.deepEqual(extractSpeakerLine(line), { speaker, body });
});

test('extractSpeakerLine：排除時間、URL、括號、章節與非法名稱', () => {
  for (const line of [
    '12:30', ' 123：time', 'https://example.com', 'HTTP: url', 'ftp://host',
    'mailto:hello@example.com', 'Guest://host', '[A]: body', 'A]: body',
    '【A】：body', 'A】：body', '# A: body', '## A: body', ': body',
    '  : body', '名'.repeat(17) + ': body', 'A\nB: body', 'A\rB: body',
    'no speaker', null, undefined, 123
  ]) assert.equal(extractSpeakerLine(line), null, String(line));
});

test('parseScriptContent：講者延續、章節及空行重設與統計', () => {
  const source = '開場\n主持人：你好 [停頓]\n繼續說\n@Guest: Hello world\n\n無講者\nGuest: Again\n# 結語\n不繼承\n主持人：謝謝';
  const parsed = parseScriptContent(source);
  assert.deepEqual(parsed.blocks.map(({ speaker }) => speaker), [null, '主持人', '主持人', 'Guest', null, null, 'Guest', null, null, '主持人']);
  assert.deepEqual(parsed.blocks.map(({ isSpeakerStart }) => isSpeakerStart), [false, true, false, true, false, false, true, false, false, true]);
  assert.equal(parsed.blocks[1].text, '主持人：你好 [停頓]');
  assert.equal(parsed.blocks[1].body, '你好 [停頓]');
  assert.equal(parsed.blocks[1].tokens.map(({ value }) => value).join(''), parsed.blocks[1].text);
  assert.equal(parsed.blocks[1].bodyTokens.map(({ value }) => value).join(''), parsed.blocks[1].body);
  assert.equal(parsed.blocks[2].bodyTokens, parsed.blocks[2].tokens);
  assert.equal(parsed.blocks[0].bodyTokens, parsed.blocks[0].tokens);
  assert.deepEqual(parsed.speakers, [
    { name: '主持人', colorId: 'sky', lineCount: 3, wordCount: countWords('你好 [停頓]') + countWords('繼續說') + countWords('謝謝') },
    { name: 'Guest', colorId: 'amber', lineCount: 2, wordCount: 3 }
  ]);
  assert.equal(parsed.blocks[2].speakerColorId, 'sky');
  for (const index of [0, 4, 5, 7, 8]) assert.equal(parsed.blocks[index].speakerColorId, null);
});

test('parseScriptContent：顏色覆寫、無效選項與色盤循環', () => {
  const source = 'A: one\nB: two\nA: three';
  assert.deepEqual(parseScriptContent(source, { speakerColors: { A: 'pink', B: 'invalid' } }).speakers.map(s => s.colorId), ['pink', 'amber']);
  for (const options of [null, [], 42, 'bad', { speakerColors: null }, { speakerColors: [] }, { speakerColors: 'bad' }]) {
    assert.deepEqual(parseScriptContent(source, options).speakers.map(s => s.colorId), ['sky', 'amber']);
  }
  const nine = parseScriptContent(Array.from({ length: 9 }, (_, i) => `S${i}: body`).join('\n'));
  assert.deepEqual(nine.speakers.map(s => s.colorId), [...COLOR_IDS, 'sky']);
  assert.equal(parseScriptContent('constructor: body').speakers[0].colorId, 'sky');
  assert.equal(parseScriptContent('__proto__: body', { speakerColors: JSON.parse('{"__proto__":"pink"}') }).speakers[0].colorId, 'pink');
});

test('parseScriptContent：提示首次順序、重複次數與獨立色盤', () => {
  const source = '# Title [pause]\nA: [pause]【微笑】[重音]\nB: 【微笑】[停頓]【特寫】[點頭][揮手]【結束】';
  const parsed = parseScriptContent(source, { speakerColors: { A: 'pink' } });
  assert.deepEqual(parsed.cues.map(c => c.colorId), COLOR_IDS);
  assert.deepEqual(parsed.cues.map(c => c.count), [2, 2, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(parsed.cues, parseScriptContent(source).cues);
  for (const block of parsed.blocks) {
    for (const token of [...block.tokens, ...(block.bodyTokens || [])]) {
      if (token.type === 'cue') assert.equal(token.colorId, parsed.cues.find(c => c.value === token.value).colorId);
    }
  }
  assert.equal(parseScriptContent(source + '\n[第九種]').cues.at(-1).colorId, 'sky');
  const demo = parseScriptContent(DEFAULT_SCRIPTS.find(s => s.id === 'demo-multispeaker').content);
  assert.deepEqual(demo.speakers.map(s => s.name), ['主持人', '來賓', '旁白']);
  assert.ok(demo.cues.length >= 5);
});

test('version 1：舊設定與多人設定的儲存、載入、匯出及匯入往返', () => {
  const legacy = { ...sampleState(), settings: { speed: 80, mirrorX: true } };
  const modern = { ...sampleState(), settings: sanitizeSettings({
    multiSpeakerMode: true, colorfulCues: false, speakerColors: { 主持人: 'rose', Guest: 'cyan' }, focusSpeaker: 'Guest'
  }) };
  for (const original of [legacy, modern]) {
    const expected = { ...original, settings: sanitizeSettings(original.settings) };
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify(original));
    assert.deepEqual(loadState(storage), expected);
    assert.equal(saveState(storage, STORAGE_KEY, original), true);
    assert.deepEqual(loadState(storage), expected);
    assert.deepEqual(parseImportedWorkspaceJson(JSON.stringify(original)), expected);
    assert.deepEqual(parseImportedWorkspaceJson(exportWorkspaceJson(original)), expected);
  }
  assert.equal(sanitizeSettings(legacy.settings).multiSpeakerMode, false);
  assert.equal(sanitizeSettings(legacy.settings).colorfulCues, true);
});

test('countWords：中日韓逐字、英文數字詞與標點', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords(null), 0);
  assert.equal(countWords('，。！？ -- ... \n'), 0);
  assert.equal(countWords('你好，世界！'), 4);
  assert.equal(countWords('かなカナ한글漢字'), 8);
  assert.equal(countWords('你好 world 2026！'), 4);
  assert.equal(countWords("don't re-enter v1.2 it’s"), 4);
  assert.equal(countWords('abc中def'), 3);
  assert.equal(countWords('𠀀'), 1);
});

test('estimateReadingSeconds：空白、可重現性、速度與字級單調性', () => {
  assert.equal(estimateReadingSeconds(''), 0);
  assert.equal(estimateReadingSeconds('，！'), 0);
  const text = '字'.repeat(210);
  assert.equal(estimateReadingSeconds(text), 60);
  const estimate = estimateReadingSeconds(text, 65, 56);
  assert.ok(Number.isInteger(estimate) && estimate > 0);
  assert.equal(estimateReadingSeconds(text, 65, 56), estimate);
  assert.ok(estimateReadingSeconds(text, 200) <= estimateReadingSeconds(text, 20));
  assert.ok(estimateReadingSeconds(text, 65, 100) >= estimateReadingSeconds(text, 65, 24));
  assert.equal(estimateReadingSeconds(text, NaN, Infinity), 60);
  assert.ok(Number.isFinite(estimateReadingSeconds(text, 0, -1)));
});

test('advanceScrollPosition：保留次像素、夾限與到達終點', () => {
  const step = advanceScrollPosition({
    position: 0.1, maxScroll: 100, speedPxPerSec: 65, deltaMs: 16
  });
  assert.ok(Math.abs(step.position - 1.14) < 1e-12);
  assert.equal(step.reachedEnd, false);
  assert.deepEqual(advanceScrollPosition({
    position: 99, maxScroll: 100, speedPxPerSec: 65, deltaMs: 1000
  }), { position: 100, reachedEnd: true });
  assert.deepEqual(advanceScrollPosition({
    position: 150, maxScroll: 100, deltaMs: 0
  }), { position: 100, reachedEnd: true });
  assert.equal(advanceScrollPosition({
    position: -10, maxScroll: 100, deltaMs: 0
  }).position, 0);
  assert.deepEqual(advanceScrollPosition(), { position: 0, reachedEnd: true });
});

test('advanceScrollPosition：無效數字不產生 NaN 或倒退', () => {
  for (const deltaMs of [-1, 0, NaN, Infinity, '100']) {
    assert.deepEqual(advanceScrollPosition({
      position: 5, maxScroll: 100, deltaMs
    }), { position: 5, reachedEnd: false });
  }
  for (const speedPxPerSec of [-1, 0, NaN, Infinity, '65']) {
    assert.equal(advanceScrollPosition({
      position: 5, maxScroll: 100, deltaMs: 1000, speedPxPerSec
    }).position, 5);
  }
  for (const maxScroll of [-1, 0, NaN, Infinity, '100']) {
    assert.deepEqual(advanceScrollPosition({
      position: 5, maxScroll, deltaMs: 1000
    }), { position: 0, reachedEnd: true });
  }
  assert.equal(advanceScrollPosition({
    position: NaN, maxScroll: 100, deltaMs: 0
  }).position, 0);
  assert.equal(advanceScrollPosition({
    maxScroll: 100,
    speedPxPerSec: Number.MAX_VALUE,
    deltaMs: Number.MAX_VALUE
  }).position, 100);
});

test('computeProgress：比例、邊界與無效輸入', () => {
  assert.equal(computeProgress(), 0);
  assert.equal(computeProgress(25, 100), 0.25);
  assert.equal(computeProgress(-5, 100), 0);
  assert.equal(computeProgress(200, 100), 1);
  for (const maximum of [0, -1, NaN, Infinity, '100']) {
    assert.equal(computeProgress(25, maximum), 0);
  }
  for (const position of [NaN, Infinity, '25', null]) {
    assert.equal(computeProgress(position, 100), 0);
  }
});

test('loadState / saveState：往返、自訂鍵與設定清理', () => {
  const storage = memoryStorage();
  const state = sampleState();
  assert.equal(saveState(storage, undefined, state), true);
  assert.deepEqual(loadState(storage), state);
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).version, 1);

  assert.equal(saveState(storage, 'custom', {
    ...state,
    activeScriptId: 'missing',
    settings: { speed: 999 }
  }), true);
  const restored = loadState(storage, 'custom');
  assert.equal(restored.activeScriptId, 'first');
  assert.equal(restored.settings.speed, 300);
  assert.equal(restored.settings.fontSize, DEFAULT_SETTINGS.fontSize);
  assert.equal(state.settings.speed, 90);
});

test('loadState：缺少資料、損毀資料與例外均回復預設', () => {
  const expected = {
    version: 1,
    activeScriptId: DEFAULT_SCRIPTS[0].id,
    scripts: DEFAULT_SCRIPTS,
    settings: DEFAULT_SETTINGS
  };
  for (const storage of [
    undefined,
    null,
    {},
    memoryStorage(),
    { getItem() { throw new Error('拒絕存取'); } }
  ]) {
    assert.deepEqual(loadState(storage), expected);
  }

  for (const raw of ['{bad', '', 'null', '[]', '42', '{"version":2}', '{"scripts":[]}']) {
    assert.deepEqual(loadState({ getItem: () => raw }), expected);
  }
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({
    version: 1, activeScriptId: 'missing', scripts: [], settings: null
  }));
  assert.deepEqual(loadState(storage), expected);
});

test('saveState：儲存不可用或失敗時回傳 false', () => {
  for (const storage of [
    undefined, null, {},
    { setItem() { throw new Error('空間不足'); } }
  ]) {
    assert.equal(saveState(storage, STORAGE_KEY, sampleState()), false);
  }
});

test('exportWorkspaceJson / parseImportedWorkspaceJson：完整往返', () => {
  const state = sampleState();
  const raw = exportWorkspaceJson(state);
  const payload = JSON.parse(raw);
  assert.equal(payload.app, 'teleprompter-app');
  assert.equal(payload.version, 1);
  assert.ok(Number.isFinite(Date.parse(payload.exportedAt)));
  assert.ok(raw.includes('\n  "app":'));
  assert.deepEqual(parseImportedWorkspaceJson(raw), state);

  const restored = parseImportedWorkspaceJson(JSON.stringify({
    scripts: [
      { id: 'same', title: '甲', content: '一' },
      { id: 'same', title: '乙', content: '二' },
      { title: '', content: '' }
    ],
    activeScriptId: 'missing',
    settings: { speed: -5, mirrorX: 'true' }
  }));
  assert.equal(restored.scripts.length, 3);
  assert.equal(new Set(restored.scripts.map(script => script.id)).size, 3);
  assert.equal(restored.activeScriptId, restored.scripts[0].id);
  assert.equal(restored.scripts[2].title, '未命名講稿');
  assert.equal(restored.settings.speed, 10);
  assert.equal(restored.settings.mirrorX, false);
});

test('parseImportedWorkspaceJson：明確拒絕不合法備份', () => {
  for (const input of [undefined, null, 42, {}, '', '   ']) {
    assert.throws(() => parseImportedWorkspaceJson(input), /JSON 字串/);
  }
  assert.throws(() => parseImportedWorkspaceJson('{bad'), /JSON 格式錯誤/);
  for (const input of ['null', '[]', 'true', '"hello"', '123']) {
    assert.throws(() => parseImportedWorkspaceJson(input), /JSON 物件/);
  }
  for (const scripts of [undefined, null, [], {}, 'bad']) {
    assert.throws(
      () => parseImportedWorkspaceJson(JSON.stringify({ scripts })),
      /scripts/
    );
  }
  for (const entry of [
    null, [], 'bad', {}, { title: '標題' }, { content: '內文' },
    { title: 123, content: '' }, { title: '', content: 123 }
  ]) {
    assert.throws(
      () => parseImportedWorkspaceJson(JSON.stringify({ scripts: [entry] })),
      /第 1 筆講稿/
    );
  }
  for (const extra of [{ version: 2 }, { app: 'other-app' }]) {
    assert.throws(() => parseImportedWorkspaceJson(JSON.stringify({
      ...extra, scripts: [{ title: '標題', content: '內文' }]
    })), Error);
  }
});
