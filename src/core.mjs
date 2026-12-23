export const STORAGE_KEY = 'teleprompter-app-state-v1';

export const THEMES = Object.freeze(['dark', 'oled', 'light', 'chroma']);
export const PLAYBACK_MODES = Object.freeze(['turn', 'scroll']);

export const COLOR_PALETTE = Object.freeze([
  ['sky', '天藍'], ['amber', '琥珀'], ['emerald', '翠綠'], ['rose', '玫紅'],
  ['violet', '紫羅蘭'], ['orange', '亮橘'], ['cyan', '青藍'], ['pink', '粉紅']
].map(([id, label]) => Object.freeze({ id, label })));
export const COLOR_IDS = Object.freeze(COLOR_PALETTE.map(({ id }) => id));

export const EMU_WAR_SCRIPT_ID = 'script-great-emu-war';
export const EMU_WAR_SPEAKER_COLORS = Object.freeze({
  'S 說書人': 'emerald',
  'E 回答者': 'sky',
  'A 發問者A': 'orange',
  'B 發問者B': 'violet',
  'All 全體': 'rose'
});

export const DEFAULT_SETTINGS = Object.freeze({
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
  speakerColors: Object.freeze({}),
  focusSpeaker: ''
});

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeSpeakerColors(value) {
  if (!isRecord(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return {};
  }
  const entries = new Map();
  for (const [key, color] of Object.entries(value)) {
    const name = key.trim();
    if (!name || name.length > 32 || !COLOR_IDS.includes(color)) continue;
    if (entries.size >= 32 && !entries.has(name)) continue;
    entries.set(name, color);
  }
  return Object.fromEntries(entries);
}

function clampNumber(value, fallback, min, max, precision = null) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const result = Math.min(max, Math.max(min, value));
  return precision === null ? result : Number(result.toFixed(precision));
}

export function sanitizeSettings(input) {
  const value = isRecord(input) ? input : {};
  const defaults = DEFAULT_SETTINGS;
  return {
    playbackMode: PLAYBACK_MODES.includes(value.playbackMode) ? value.playbackMode : defaults.playbackMode,
    speed: clampNumber(value.speed, defaults.speed, 10, 300),
    fontSize: clampNumber(value.fontSize, defaults.fontSize, 24, 120),
    lineHeight: clampNumber(value.lineHeight, defaults.lineHeight, 1.2, 2.4, 2),
    contentWidth: clampNumber(value.contentWidth, defaults.contentWidth, 40, 100),
    guidePosition: clampNumber(value.guidePosition, defaults.guidePosition, 15, 60),
    align: ['left', 'center'].includes(value.align) ? value.align : defaults.align,
    theme: THEMES.includes(value.theme) ? value.theme : defaults.theme,
    mirrorX: typeof value.mirrorX === 'boolean' ? value.mirrorX : defaults.mirrorX,
    mirrorY: typeof value.mirrorY === 'boolean' ? value.mirrorY : defaults.mirrorY,
    countdownSeconds: [0, 3, 5].includes(value.countdownSeconds)
      ? value.countdownSeconds
      : defaults.countdownSeconds,
    showGuide: typeof value.showGuide === 'boolean'
      ? value.showGuide
      : defaults.showGuide,
    dimOpacity: clampNumber(value.dimOpacity, defaults.dimOpacity, 0, 0.85, 2),
    multiSpeakerMode: typeof value.multiSpeakerMode === 'boolean'
      ? value.multiSpeakerMode : defaults.multiSpeakerMode,
    colorfulCues: typeof value.colorfulCues === 'boolean'
      ? value.colorfulCues : defaults.colorfulCues,
    speakerColors: sanitizeSpeakerColors(value.speakerColors),
    focusSpeaker: typeof value.focusSpeaker === 'string'
      ? value.focusSpeaker.trim().slice(0, 32) : ''
  };
}

export const DEFAULT_SCRIPTS = [
  {
    id: 'demo-quickstart',
    title: '提詞機快速上手',
    content: `# 歡迎使用本地提詞機
【對鏡頭微笑】
你好，歡迎使用本地提詞機 App。
把想說的話寫下來，讓文字陪著你的節奏前進。
[停頓 2秒]
你不必急著把每個字念完，先找到自然的呼吸。

# 準備你的講稿
新增講稿，貼上內容，再替它取一個容易辨認的名稱。
用井字號加空格建立章節，例如「# 開場」。
方括號可以標記停頓，雙角括號可以提醒動作。
【放鬆肩膀，視線回到鏡頭】
提示語是表演提醒，不需要唸出來。

# 調整閱讀畫面
先調整字體大小、行距與內容寬度。
讓導讀線靠近鏡頭高度，視線就不必上下移動太多。
深色適合一般環境，OLED 適合黑底螢幕。
淺色適合明亮空間，綠幕主題方便搭配拍攝流程。
使用反射式提詞器時，可以開啟水平或垂直鏡像。

# 用快捷鍵掌握節奏
在閱讀畫面按空白鍵播放或暫停。
按向上或向下方向鍵調整速度，按 Home 回到開頭。
按 F 切換全螢幕，按 M 切換水平鏡像。
編輯文字時，先完成輸入，再回到閱讀畫面使用快捷鍵。
[停頓 2秒]
從較慢的速度開始，讓捲動配合你的語速。

# 開始錄製
先試讀一小段，確認字體與速度，再使用倒數開始。
【看向鏡頭，微笑】
講錯時先暫停，調整位置，再從完整的一句話重新開始。
講稿與設定會保存在目前瀏覽器；重要內容請另外匯出備份。
準備好了，就用自己的聲音開始吧。`,
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'demo-keynote',
    title: '新品發表開場示範',
    content: `# 開場與問候
【走到舞台中央，站穩後看向觀眾】
各位來賓、合作夥伴，以及線上收看的朋友，大家好。
謝謝你們今天來到現場，與我們一起迎接新的開始。
[停頓 2秒]
今天，我們想分享一個從日常需求出發的故事。

# 看見真正的問題
【看向左側觀眾】
我們曾經問自己：工具越來越多，為什麼準備工作卻沒有變少？
每一次重複整理，每一次切換畫面，都會讓專注稍微中斷。
我們希望把這些細碎的負擔放下，讓每個人更專心完成重要的事。
[停頓 2秒]
這就是我們設計這款產品的起點。

# 揭開新品
【轉身示意主畫面，等待投影片切換】
現在，請和我們一起認識今天的主角。
它以清楚的操作、流暢的流程，以及貼近使用者的細節為核心。
你可以從最簡單的一步開始，再依照自己的需要逐步調整。
【回到鏡頭，語氣放慢】
好的體驗，應該讓人有餘裕思考，而不是忙著記住操作。

# 現場示範
接下來，我們用一個真實情境，帶大家走過完整流程。
【示意工作人員準備示範畫面】
請留意每個步驟之間的銜接，以及資訊如何保持清楚。
[停頓 2秒]
我們現在就開始。

# 邀請與感謝
【向觀眾微微點頭】
謝謝每一位參與測試、提出回饋的朋友。
今天的發表只是起點，我們期待聽見更多不同的使用經驗。
稍後歡迎到體驗區親自試用，也歡迎把你的想法告訴我們。
謝謝大家。`,
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
];

DEFAULT_SCRIPTS.push({
  id: 'demo-multispeaker',
  title: '雙人訪談示範（多人模式）',
  content: `# 開場與介紹
主持人：歡迎來到今天的訪談。【對鏡頭微笑】
今天一起聊聊如何準備一場自然的對話。[停頓 2秒]
來賓：謝謝邀請！我會從熟悉自己的故事開始。
旁白：兩位講者準備分享實用方法。【切換特寫】

# 交流與結語
主持人：最重要的準備是什麼？[語氣加重]
來賓：先聆聽，再回應。讓每一句話都留有呼吸的空間。
主持人：謝謝今天的分享。[雙人點頭]
旁白：訪談結束，感謝收看。【對鏡頭微笑】`,
  updatedAt: '2026-01-01T00:00:00.000Z'
});

DEFAULT_SCRIPTS.push({
  id: EMU_WAR_SCRIPT_ID,
  title: 'The Great Emu War (1932)《澳洲鴯鶓戰爭》',
  content: `# Opening（開場）0:00 – 1:00
S 說書人：Hello everyone! Welcome to our show. Today, we will talk about a crazy true story.
[中譯] 大家好！歡迎來到我們的節目。今天我們要聊一個瘋狂的真實故事。【動作：笑著揮手，看鏡頭】

A 發問者A：Hi everyone! What is the story?
[中譯] 嗨大家！是什麼故事啊？【動作：往前傾，一臉好奇】

B 發問者B：Is it about a war?
[中譯] 是關於戰爭的嗎？

S 說書人：Yes! Let me ask you: who will win in a war? An army with guns, or... big birds?
[中譯] 對！我問你們：戰爭誰會贏？有槍的軍隊，還是……大鳥？【動作：雙手一攤，做選擇的動作】

A 發問者A：Of course the army! Birds only have feathers!
[中譯] 當然是軍隊啊！鳥只有羽毛耶！【動作：笑出來，覺得這問題很蠢】

E 回答者：Actually, in 1932, Australia fought a war against big birds... and the birds won!
[中譯] 其實，在 1932 年，澳洲跟大鳥打了一仗……而且鳥贏了！【動作：推一下眼鏡或一臉嚴肅地說】

B 發問者B：Wait, what?! How is that possible?
[中譯] 等等，什麼？！這怎麼可能？【動作：張大嘴巴、滿臉問號】

S 說書人：This is the story of The Great Emu War.
[中譯] 這就是「澳洲鴯鶓戰爭」的故事。

# Part 1: The Problem（問題發生了）1:00 – 3:00
S 說書人：Let's go back to 1932, in Australia. Many farmers were very poor. They only had wheat on their farms.
[中譯] 我們回到 1932 年的澳洲。很多農夫非常窮，農場裡只有小麥。

A 發問者A：Oh no, that's sad. Then what happened?
[中譯] 喔不，真慘。然後發生了什麼事？【動作：皺眉頭，表現出同情】

S 說書人：Then, 20,000 giant birds came! They were emus.
[中譯] 然後，兩萬隻巨鳥來了！牠們叫做鴯鶓。

B 發問者B：Wait, [E的名字], what is an emu?
[中譯] 等等，[E的名字]，什麼是鴯鶓？

E 回答者：An emu looks like a big ostrich. It is very tall—almost two meters! It can't fly, but it runs super fast.
[中譯] 鴯鶓長得像大鴕鳥。牠非常高，將近兩公尺！牠不會飛，但跑得超級快。【動作：把手舉高到頭頂上面比劃「兩公尺」】

A 發問者A：Two meters?! That's taller than me! What did they do?
[中譯] 兩公尺？！比我還高耶！牠們做了什麼？【動作：往後退一步，嚇一跳】

E 回答者：They ate all the wheat! And they broke the fences. The farmers had no food and no money.
[中譯] 牠們吃光了所有小麥！還撞壞了柵欄。農夫沒有食物，也沒有錢。

B 發問者B：So the farmers asked the government for help?
[中譯] 所以農夫向政府求救了嗎？

E 回答者：Yes! And the government sent the army!
[中譯] 對！而且政府派了「軍隊」去！

S 說書人：They sent three soldiers, two big machine guns, and 10,000 bullets!
[中譯] 他們派了三個士兵、兩把大型機關槍，還有一萬顆子彈！【動作：比出「3、2」的手勢，強調「一萬顆」】

A 發問者A：Ten thousand bullets for birds? Easy win!
[中譯] 用一萬顆子彈打鳥？穩贏的啊！【動作：自信地握拳】

# Part 2: The Funny War（超荒謬的戰爭）3:00 – 5:30
S 說書人：On November 2nd, the war started. The soldiers saw 50 emus and started shooting.
[中譯] 11 月 2 號，戰爭開始了。士兵看到 50 隻鴯鶓，就開始開槍。【動作：假裝拿槍瞄準】

B 發問者B：Did they hit them?
[中譯] 他們打中了嗎？

E 回答者：No! The emus were too smart! They split into small groups and ran in every direction.
[中譯] 沒有！鴯鶓太聰明了！牠們分成好幾個小隊，往四面八方跑。【動作：手指往不同方向亂指】

A 發問者A：Wait, did the birds have a plan?
[中譯] 等等，這些鳥是有計畫的嗎？【動作：瞪大眼睛】

E 回答者：Yes! One big bird always watched for danger, while the others ate wheat.
[中譯] 對！總是會有一隻大鳥幫忙把風（看有沒有危險），其他鳥就安心吃小麥。

S 說書人：Two days later, the soldiers tried again. This time, they saw 1,000 emus!
[中譯] 兩天後，士兵又試了一次。這次他們看到 1,000 隻鴯鶓！

A 發問者A：Finally! They can catch them now!
[中譯] 終於！這次一定抓得到牠們了！【動作：拍手，很興奮】

E 回答者：Well... they shot 12 birds... and then the gun broke!
[中譯] 嗯……他們打中了 12 隻鳥……然後槍就「壞掉」了！【動作：先比 12，然後尷尬地聳肩】

B 發問者B：Are you kidding me? The gun broke at that time?
[中譯] 你在開玩笑嗎？槍在那個時候壞掉？【動作：扶額頭，一臉崩潰】

E 回答者：Yes! All the other emus just ran away.
[中譯] 對！其他鴯鶓全部都跑光了。

S 說書人：So the soldiers had a new idea. They put a gun on the back of a truck!
[中譯] 所以士兵想到一個新點子。他們把槍架在卡車後面！

A 發問者A：Cool! Like an action movie! Did it work?
[中譯] 超酷！好像動作片！有用嗎？【動作：假裝開車方向盤】

E 回答者：Not at all! The ground was too bumpy. The truck shook up and down, so they couldn't shoot straight.
[中譯] 完全沒用！地面太顛簸了。卡車上下狂晃，所以他們根本瞄不準。【動作：身體假裝跟著卡車上下左右晃動】

B 發問者B：That sounds like a comedy movie.
[中譯] 聽起來根本像喜劇片。【動作：忍不住笑出來】

# Part 3: The Ending（結局與影響）5:30 – 7:00
S 說書人：After one week, the soldiers used 2,500 bullets. How many birds did they catch? Less than 200!
[中譯] 一個禮拜後，士兵用掉了 2,500 顆子彈。他們抓到幾隻鳥？不到 200 隻！

B 發問者B：Wow, that's so bad. What happened next?
[中譯] 哇，真的超慘。後來呢？

E 回答者：The government stopped the war, but then sent the soldiers back again. In total, they used almost 10,000 bullets and caught fewer than 1,000 birds.
[中譯] 政府原本停止了戰爭，但後來又把士兵派回去。總共用了將近一萬顆子彈，只抓到不到一千隻鳥。

A 發問者A：That means 10 bullets for just ONE bird! So embarrassing!
[中譯] 那等於 10 顆子彈才打中一隻鳥！太丟臉了吧！【動作：摀住臉假裝覺得很丟臉】

E 回答者：Yes! Newspapers laughed at the army every day. People joked that the birds won the war!
[中譯] 對！報紙每天都在嘲笑軍隊。大家還開玩笑說「鳥贏得了戰爭」！

B 發問者B：So how did Australia fix the problem in the end?
[中譯] 那最後澳洲是怎麼解決這個問題的？

E 回答者：They stopped using the army. Instead, they paid money to farmers to catch the birds, and they built stronger fences. That worked!
[中譯] 他們不再用軍隊了。相反的，他們給農夫錢叫他們自己抓鳥，並且蓋了「更堅固的柵欄」。這樣就成功了！

# Conclusion（結尾心得）7:00 – 8:00
S 說書人：So, Australia really lost a war to birds! What did we learn from this story?
[中譯] 所以，澳洲真的輸給了鳥！我們從這個故事學到了什麼？

A 發問者A：I learned: never fight a giant bird! They are too fast and too smart.
[中譯] 我學到了：千萬不要跟巨鳥打架！牠們太快又太聰明了。【動作：搖搖手指】

B 發問者B：I learned: big guns don't solve every problem. Sometimes a good fence is better!
[中譯] 我學到了：大槍不能解決所有問題。有時候好柵欄更有用！

E 回答者：And I learned: history is not always boring. Sometimes it is really funny!
[中譯] 而我學到了：歷史不總是無聊的，有時候真的很好笑！

S 說書人：Thank you for watching our video! See you next time!
[中譯] 謝謝大家觀看我們的影片！下次見！

All 全體：Bye!
[中譯] 掰掰！【動作：大家一起笑著揮手】

# 附錄：故事大綱與角色設定（參考用）
[故事背景] 1932 年的澳洲，許多農夫生活非常貧困，只能靠種植小麥維生。兩萬隻體型高大（將近兩公尺）、不會飛但跑得非常快的巨鳥「鴯鶓（Emu）」闖進農場，吃光小麥並撞壞柵欄。
[衝突爆發] 農夫向政府求救，澳洲政府派出軍隊（三名士兵、兩把大型機關槍、一萬顆子彈）對付這群鳥，被稱為「澳洲鴯鶓戰爭」。
[荒謬過程] 鴯鶓非常聰明，會分頭逃跑並派大鳥把風。士兵第二次埋伏時機關槍卡彈，架在卡車後追逐又因地面太顛簸瞄不準。
[最終結局] 軍隊打掉將近一萬顆子彈卻只抓到不到一千隻鳥。最後政府放棄派軍隊，改發獎金請農夫自己抓鳥並蓋更堅固的柵欄才解決問題。
[角色設定] S 說書人（主持人，帶節奏、串場與總結）｜ E 回答者（歷史專家，回答重點與冷知識）｜ A 發問者A（直率驚訝、帶動氣氛）｜ B 發問者B（理性追問為什麼與後來呢）｜ All 全體（共同結尾）`,
  updatedAt: '2026-12-23T13:52:00.000Z'
});

let scriptSequence = 0;

function generateScriptId() {
  scriptSequence += 1;
  return `script-${Date.now().toString(36)}-${scriptSequence.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

function normalizeDate(value) {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    value instanceof Date
  ) {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return new Date().toISOString();
}

export function createScript({ id, title, content, updatedAt } = {}) {
  return {
    id: typeof id === 'string' && id.trim() ? id.trim() : generateScriptId(),
    title: typeof title === 'string' && title.trim() ? title.trim() : '未命名講稿',
    content: content == null ? '' : String(content),
    updatedAt: normalizeDate(updatedAt)
  };
}

export function normalizeScripts(list) {
  const result = [];
  const seen = new Set();

  if (Array.isArray(list)) {
    for (const entry of list) {
      if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id.trim()) {
        continue;
      }
      const id = entry.id.trim();
      if (seen.has(id)) continue;
      seen.add(id);
      result.push(createScript({ ...entry, id }));
    }
  }

  return result.length ? result : DEFAULT_SCRIPTS.map(script => ({ ...script }));
}

function tokenizeInline(text, cueColorMap) {
  const tokens = [];
  const cuePattern = /\[[^\]\n]+\]|【[^】\n]+】/gu;
  let offset = 0;

  for (const match of text.matchAll(cuePattern)) {
    if (match.index > offset) {
      tokens.push({ type: 'text', value: text.slice(offset, match.index) });
    }
    const value = match[0];
    if (!cueColorMap.has(value)) {
      cueColorMap.set(value, COLOR_IDS[cueColorMap.size % COLOR_IDS.length]);
    }
    tokens.push({ type: 'cue', value, colorId: cueColorMap.get(value) });
    offset = match.index + match[0].length;
  }

  if (offset < text.length) {
    tokens.push({ type: 'text', value: text.slice(offset) });
  }
  return tokens;
}

export function extractSpeakerLine(line) {
  if (typeof line !== 'string') return null;
  const match = /^[^\S\r\n]*@?([^:：\[\]【】#\r\n]{1,16})[：:](?!\/\/)([^\r\n]*)$/u.exec(line);
  if (!match) return null;
  const speaker = match[1].trim();
  if (!speaker || /^\d+$/.test(speaker) || /^(https?|ftp|mailto)$/i.test(speaker)) return null;
  return { speaker, body: match[2].replace(/^[^\S\r\n]+/u, '') };
}

export function parseScriptContent(text, options = {}) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  const chapters = [];
  const speakerColors = sanitizeSpeakerColors(isRecord(options) ? options.speakerColors : null);
  const speakerMap = new Map();
  const cueColorMap = new Map();
  const cueMap = new Map();
  let currentSpeaker = null;
  const neutral = { speaker: null, speakerColorId: null, isSpeakerStart: false };

  lines.forEach((line, index) => {
    if (!line.trim()) {
      currentSpeaker = null;
      blocks.push({ type: 'spacer', id: `spacer-${index}`, text: '', tokens: [], ...neutral });
      return;
    }

    const heading = /^\s*#\s+(.+)$/.exec(line);
    if (heading) {
      const title = heading[1].trim();
      const id = `chapter-${chapters.length}`;
      chapters.push({ id, title, blockIndex: blocks.length });
      currentSpeaker = null;
      blocks.push({ type: 'heading', id, text: title, tokens: tokenizeInline(title, cueColorMap), ...neutral });
      return;
    }

    const tokens = tokenizeInline(line, cueColorMap);
    const extracted = extractSpeakerLine(line);
    if (extracted) currentSpeaker = extracted.speaker;
    const body = extracted ? extracted.body : line;
    const bodyTokens = extracted ? tokenizeInline(body, cueColorMap) : tokens;
    let speaker = null;
    if (currentSpeaker) {
      if (!speakerMap.has(currentSpeaker)) {
        speakerMap.set(currentSpeaker, {
          name: currentSpeaker,
          colorId: Object.hasOwn(speakerColors, currentSpeaker)
            ? speakerColors[currentSpeaker] : COLOR_IDS[speakerMap.size % COLOR_IDS.length],
          lineCount: 0,
          wordCount: 0
        });
      }
      speaker = speakerMap.get(currentSpeaker);
      speaker.lineCount += 1;
      speaker.wordCount += countWords(body);
    }
    blocks.push({
      type: 'paragraph',
      id: `line-${index}`,
      text: line,
      tokens,
      speaker: currentSpeaker,
      speakerColorId: speaker?.colorId ?? null,
      isSpeakerStart: Boolean(extracted),
      body,
      bodyTokens
    });
  });

  // Count full-line tokens only: bodyTokens may contain the same cues.
  for (const block of blocks) {
    for (const token of block.tokens) {
      if (token.type !== 'cue') continue;
      if (!cueMap.has(token.value)) cueMap.set(token.value, { value: token.value, colorId: token.colorId, count: 0 });
      cueMap.get(token.value).count += 1;
    }
  }
  return { blocks, chapters, speakers: [...speakerMap.values()], cues: [...cueMap.values()] };
}

export function countWords(text) {
  const source = String(text ?? '');
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
  const cjkCount = (source.match(cjk) ?? []).length;
  const remaining = source.replace(cjk, ' ');
  const words = remaining.match(/[A-Za-z0-9]+(?:['’.-][A-Za-z0-9]+)*/g) ?? [];
  return cjkCount + words.length;
}

/**
 * 以每分鐘 210 個字詞單位為基準估算。
 * 時間 = 字詞數 × 60 / 210 × (65 / 速度) × (字級 / 56)。
 * 速度限制於 10..300、字級限制於 24..120；結果向上取整。
 * 速度越快，估計時間越短；字體越大，估計閱讀距離與時間越長。
 * 這是規劃用估計，未計入視窗寬度、實際換行或提示中的停頓秒數。
 */
export function estimateReadingSeconds(
  text,
  speedPxPerSec = DEFAULT_SETTINGS.speed,
  fontSize = DEFAULT_SETTINGS.fontSize
) {
  const words = countWords(text);
  if (!words) return 0;
  const speed = clampNumber(speedPxPerSec, DEFAULT_SETTINGS.speed, 10, 300);
  const size = clampNumber(fontSize, DEFAULT_SETTINGS.fontSize, 24, 120);
  return Math.max(1, Math.ceil(
    (words * 60 / 210) * (DEFAULT_SETTINGS.speed / speed) *
    (size / DEFAULT_SETTINGS.fontSize)
  ));
}

function nonNegativeFinite(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

export function advanceScrollPosition({
  position = 0,
  maxScroll = 0,
  speedPxPerSec = DEFAULT_SETTINGS.speed,
  deltaMs = 0
} = {}) {
  const maximum = nonNegativeFinite(maxScroll);
  const current = Math.min(maximum, nonNegativeFinite(position));
  const speed = nonNegativeFinite(speedPxPerSec);
  const elapsed = nonNegativeFinite(deltaMs);
  const next = Math.min(maximum, current + speed * (elapsed / 1000));
  return { position: next, reachedEnd: next >= maximum };
}

export function computeProgress(position = 0, maxScroll = 0) {
  const maximum = nonNegativeFinite(maxScroll);
  if (!maximum) return 0;
  return Math.min(1, nonNegativeFinite(position) / maximum);
}

function normalizeState(state) {
  const value = isRecord(state) ? state : {};
  const scripts = normalizeScripts(value.scripts);
  return {
    version: 1,
    activeScriptId: scripts.some(script => script.id === value.activeScriptId)
      ? value.activeScriptId
      : scripts[0].id,
    scripts,
    settings: sanitizeSettings(value.settings)
  };
}

export function loadState(storage, key = STORAGE_KEY) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return normalizeState();
    const raw = storage.getItem(key);
    if (typeof raw !== 'string' || !raw.trim()) return normalizeState();
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1) return normalizeState();
    return normalizeState(parsed);
  } catch {
    return normalizeState();
  }
}

export function saveState(storage, key = STORAGE_KEY, state) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(key, JSON.stringify(normalizeState(state)));
    return true;
  } catch {
    return false;
  }
}

export function exportWorkspaceJson(state) {
  return JSON.stringify({
    app: 'teleprompter-app',
    version: 1,
    exportedAt: new Date().toISOString(),
    ...normalizeState(state)
  }, null, 2);
}

export function parseImportedWorkspaceJson(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('備份內容必須是非空白的 JSON 字串。');
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error('備份 JSON 格式錯誤，無法解析。');
  }

  if (!isRecord(payload)) {
    throw new Error('備份內容必須是 JSON 物件。');
  }
  if (!Array.isArray(payload.scripts) || payload.scripts.length === 0) {
    throw new Error('備份必須包含非空的 scripts 講稿陣列。');
  }
  if (payload.version !== undefined && payload.version !== 1) {
    throw new Error('不支援此備份版本；目前僅支援 version 1。');
  }
  if (payload.app !== undefined && payload.app !== 'teleprompter-app') {
    throw new Error('此備份不屬於 teleprompter-app。');
  }

  const seen = new Set();
  const scripts = payload.scripts.map((entry, index) => {
    if (
      !isRecord(entry) ||
      typeof entry.title !== 'string' ||
      typeof entry.content !== 'string'
    ) {
      throw new Error(`第 ${index + 1} 筆講稿必須是包含字串 title 與 content 的物件。`);
    }

    const script = createScript(entry);
    // 缺少 ID 時產生新 ID；重複 ID 重新指派，避免匯入時遺失講稿。
    while (seen.has(script.id)) script.id = generateScriptId();
    seen.add(script.id);
    return script;
  });

  return normalizeState({ ...payload, scripts });
}

// Preserve parser boundaries: a new explicit speaker label always starts a turn.
export function groupBlocksIntoTurns(blocks = []) {
  const items = [];
  const turns = [];
  let current = null;
  for (const [blockIndex, block] of blocks.entries()) {
    if (block.type !== 'paragraph') {
      current = null;
      items.push({ kind: block.type, id: block.id, blockIndex, block,
        ...(block.type === 'heading' ? { firstTurnIndex: -1 } : {}) });
      continue;
    }
    if (!current || block.isSpeakerStart || current.speaker !== block.speaker) {
      current = { kind: 'turn', id: `turn-${turns.length}`, turnIndex: turns.length,
        speaker: block.speaker, speakerColorId: block.speakerColorId, blocks: [],
        startBlockIndex: blockIndex, endBlockIndex: blockIndex };
      turns.push(current);
      items.push(current);
    }
    current.blocks.push(block);
    current.endBlockIndex = blockIndex;
  }
  let nextTurnIndex = -1;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].kind === 'turn') nextTurnIndex = items[i].turnIndex;
    else if (items[i].kind === 'heading') items[i].firstTurnIndex = nextTurnIndex;
  }
  return { items, turns };
}

export function estimateTurnDurationSeconds(turn, speedPxPerSec = DEFAULT_SETTINGS.speed) {
  const lines = (turn?.blocks ?? []).map(block => String(block.body ?? block.text ?? '').trim());
  const spoken = lines.filter(line => !/^(?:\[中譯\]|【中譯】)/u.test(line));
  let text = (spoken.length ? spoken : lines).join('\n');
  let pauseSeconds = 0;
  for (const match of text.matchAll(/[\[【]\s*停頓\s*(\d+(?:\.\d+)?)\s*秒?\s*[\]】]/gu)) {
    pauseSeconds = Math.min(30, pauseSeconds + Number(match[1]));
  }
  text = text.replace(/【[^】\n]+】|\[(?:停頓|中譯)[^\]\n]*\]/gu, ' ').replace(/[\[\]]/g, ' ');
  const cjkCount = (text.match(/\p{Script=Han}/gu) ?? []).length;
  const latinCount = (text.match(/[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g) ?? []).length;
  const baseSeconds = Math.max(1.6, cjkCount / 3.5 + latinCount / 2.25 + 0.65 + pauseSeconds);
  const paceRatio = DEFAULT_SETTINGS.speed / clampNumber(speedPxPerSec, DEFAULT_SETTINGS.speed, 10, 300);
  return Math.max(0.7, Number((baseSeconds * paceRatio).toFixed(2)));
}

export function advanceTurnProgress({ turnIndex = 0, turnProgress = 0, turnCount = 0,
  turnDurationSec = 2, deltaMs = 0 } = {}) {
  const count = Math.floor(nonNegativeFinite(turnCount));
  if (!count) return { turnIndex: 0, turnProgress: 0, advanced: false, reachedEnd: false };
  const index = Math.min(count - 1, Math.floor(nonNegativeFinite(turnIndex)));
  const duration = nonNegativeFinite(turnDurationSec) || 2;
  const progress = Math.min(1, nonNegativeFinite(turnProgress)) + nonNegativeFinite(deltaMs) / 1000 / duration;
  if (progress >= 1) {
    return index < count - 1
      ? { turnIndex: index + 1, turnProgress: 0, advanced: true, reachedEnd: false }
      : { turnIndex: count - 1, turnProgress: 1, advanced: false, reachedEnd: true };
  }
  return { turnIndex: index, turnProgress: progress, advanced: false, reachedEnd: false };
}
