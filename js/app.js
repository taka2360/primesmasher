import {
  ADVANCED_PRIMES, BASIC_PRIMES, FLOW, MEMORY_NUMBERS, PRIMES, checkDivisibility, factorize, getMethod, knownMax,
} from './math.js';
import {
  canGenerate, generateMemorySet, generateSet, getPools, replaceMemoryQuestion, replaceQuestion,
} from './generator.js';
import {
  CLEAR_LIMIT, CLEAR_SCORE, INPUTS, LEVELS, LIMITS, OLD_DIGITS, OLD_DRILL_PRIMES, coversLevel, createState,
  finishSet, getBook, loadState, recordAnswer, rememberNumber, saveState,
} from './storage.js';

const NEXT_GUARD_MS = 300;
const READY_MS = 900;
// これ以上指が動いたらスワイプ(ある)。動かずに離したらタップ(ない)。
const SWIPE_PX = 32;
const INPUT_TEXT = {
  buttons: { name: 'ボタン', note: '「ない」「ある」のボタンで答えます。PCでは ← が「ない」、→ が「ある」。' },
  gesture: { name: 'ジェスチャ', note: '数字の上で、素因数がなければタップ、あればどの方向でもスワイプ。PCではマウスでも同じように答えられます。' },
};
const TABS = ['train', 'tips', 'records'];
const VIEWS = [...TABS, 'play', 'result'];
const LEVEL_TEXT = {
  basic: {
    name: '基本', range: '2〜13', preset: '13まで', presetPrimes: BASIC_PRIMES,
    title: '13以下の素因数はある?',
    note: '37, 53, 59 は、ほかの素数と同じように下3桁で区切って調べられます。',
    clear: '13までを全部選び',
  },
  advanced: {
    // 17, 19 は倍数が多いので、まずここから覚える。
    name: '上級', range: '17〜97', preset: '17, 19', presetPrimes: [17, 19],
    title: '17〜97の素因数はある?',
    note: '2〜13で割れる数は出ません。「ない」は必ず素数です。「ある」は、見抜き方のページにある覚える数のうち4桁の数です。',
    clear: '17〜97を全部選び',
  },
  memory: {
    name: '暗記', range: `${MEMORY_NUMBERS.length}個`,
    title: '17〜97の素因数はある?',
    note: `4桁までで2〜13で割れない合成数は、17〜97だけでできた${MEMORY_NUMBERS.length}個だけです。「ある」はこの${MEMORY_NUMBERS.length}個から、「ない」は同じ桁の素数から出ます。間違えた数、まだ出ていない数ほど多く出ます。`,
    clear: '暗記で',
  },
};
const isMemory = (level) => level === 'memory';

const $ = (id) => document.getElementById(id);

// localStorage への参照自体が例外になる環境があるため、読み書きの時点まで触らない。
const storage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};
let state = loadState(storage);
let session = null;

const currentBook = () => getBook(state, state.level);

function save() {
  $('save-warning').hidden = saveState(storage, state);
}

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c !== null));
  return el;
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)}秒`;
const withUnit = (value, unit) => [String(value), h('small', {}, unit)];
const digitsLabel = (d) => withUnit(d, '桁');
const limitLabel = (limit) => (limit ? withUnit(limit, '秒') : h('small', {}, 'なし'));
const timeLabel = (ms) => withUnit((ms / 1000).toFixed(1), '秒');

/* ---------- 画面の切り替え ---------- */

function show(view) {
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  document.body.classList.toggle('playing', view === 'play');
  for (const a of $('tabs').children) {
    if (a.hash === `#${view}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

function route() {
  stopSession();
  const hash = location.hash.slice(1);
  const tab = TABS.includes(hash) ? hash : 'train';
  if (tab === 'train') renderSetup();
  if (tab === 'records') renderRecords();
  // 間違えた数の印を最新にする
  if (tab === 'tips') renderProducts();
  show(tab);
}

/* ---------- 設定 ---------- */

function choice(attrs, checked, label, onChange) {
  const input = h('input', attrs);
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'choice' }, input, h('span', {}, label));
}

function changeSetting(key, value) {
  currentBook().settings[key] = value;
  save();
  updateStart();
}

function renderRadios(id, key, values, label) {
  $(id).replaceChildren(...values.map((value) => choice(
    { type: 'radio', name: key, value }, currentBook().settings[key] === value, label(value),
    () => changeSetting(key, value),
  )));
}

function renderLevels() {
  $('train-level').replaceChildren(...Object.entries(LEVEL_TEXT).map(([level, { name, range }]) => choice(
    { type: 'radio', name: 'level', value: level }, state.level === level, [name, h('small', {}, range)],
    () => {
      state.level = level;
      save();
      renderLevelSettings();
    },
  )));
}

function renderPrimes() {
  const { primes } = LEVELS[state.level];
  const selected = () => currentBook().settings.primes;
  $('train-primes').replaceChildren(...primes.map((p) => choice(
    { type: 'checkbox', name: 'primes', value: p }, selected().includes(p), String(p),
    (on) => changeSetting('primes', primes.filter((q) => (q === p ? on : selected().includes(q)))),
  )));
}

function applyPreset(primes) {
  changeSetting('primes', [...primes]);
  renderPrimes();
}

function updateStart() {
  const { digits, primes } = currentBook().settings;
  let error = '';
  if (isMemory(state.level)) error = '';
  else if (!primes.length) error = '素数を1つ以上選んでください。';
  else if (!canGenerate(digits, primes, LEVELS[state.level].skip)) error = `${digits}桁では出せる数が足りません。素数を増やすか、桁数を変えてください。`;
  $('train-error').textContent = error;
  $('start').disabled = error !== '';
}

const clearRule = (level) => `${LEVEL_TEXT[level].clear}、${CLEAR_LIMIT}秒設定で${CLEAR_SCORE}問以上正解するとクリアです。`;

function renderSetup() {
  renderLevels();
  renderInputs();
  renderLevelSettings();
}

/** 答え方はレベルに関係なく、全体で1つ。 */
function renderInputs() {
  $('train-input').replaceChildren(...INPUTS.map((input) => choice(
    { type: 'radio', name: 'input', value: input }, state.input === input, INPUT_TEXT[input].name,
    () => {
      state.input = input;
      save();
      $('train-input-note').textContent = INPUT_TEXT[input].note;
    },
  )));
  $('train-input-note').textContent = INPUT_TEXT[state.input].note;
}

function renderLevelSettings() {
  const { preset = '', note } = LEVEL_TEXT[state.level];
  // 暗記は出す数が決まっているので、素数を選ばない
  $('primes-field').hidden = isMemory(state.level);
  $('preset-level').textContent = preset;
  $('train-note').textContent = note;
  $('train-clear').textContent = clearRule(state.level);
  renderPrimes();
  $('digits-field').hidden = LEVELS[state.level].digits.length === 1;
  renderRadios('train-digits', 'digits', LEVELS[state.level].digits, digitsLabel);
  renderRadios('train-limit', 'limit', LIMITS, limitLabel);
  updateStart();
}

/* ---------- 出題 ---------- */

/** 出題中の見出し。選んだ素数が少なければ並べて示す。 */
function questionTitle(level, primes) {
  if (primes.length === LEVELS[level].clear.length && coversLevel(level, primes)) return LEVEL_TEXT[level].title;
  if (primes.length <= 4) return `素因数 ${primes.join(', ')} はある?`;
  return `選んだ${primes.length}個の素因数はある?`;
}

function startSet(config, questions) {
  stopSession();
  session = {
    ...config, input: state.input, questions, index: 0, results: [], phase: 'ready',
    startedAt: 0, feedbackAt: 0, frame: 0, timeout: 0,
  };
  $('play-title').textContent = questionTitle(config.level, config.primes);
  $('view-play').dataset.input = session.input;
  show('play');
  setPhase('ready');
  updateCount();
  showWord('用意');
  session.timeout = setTimeout(ask, READY_MS);
}

function startNew() {
  const { level } = state;
  const { skip } = LEVELS[level];
  const { settings: { digits, limit, primes }, yes, recent, memo } = currentBook();
  if (isMemory(level)) {
    startSet(
      { retry: false, level, digits, limit, primes: [...LEVELS[level].clear] },
      generateMemorySet({ stats: memo, recent: recent[digits] }),
    );
    return;
  }
  if (!canGenerate(digits, primes, skip)) return;
  startSet(
    { retry: false, level, digits, limit, primes: [...primes] },
    generateSet({ digits, primes, skip, stats: yes, recent: recent[digits] }),
  );
}

function stopTimers() {
  cancelAnimationFrame(session.frame);
  clearTimeout(session.timeout);
}

function stopSession() {
  if (session) stopTimers();
  if ($('play-tips').open) $('play-tips').close();
  session = null;
}

function setPhase(phase) {
  session.phase = phase;
  $('view-play').dataset.phase = phase;
  const answering = phase === 'ready' || phase === 'question';
  const gesture = session.input === 'gesture';
  $('answer-actions').hidden = !answering || gesture;
  if (phase !== 'question') swipe = null;
  $('next-actions').hidden = answering;
  $('answer-no').disabled = phase !== 'question';
  $('answer-yes').disabled = phase !== 'question';
  if (phase !== 'feedback') $('feedback').replaceChildren();
}

function updateCount() {
  $('play-count').textContent = `${session.index + 1} / ${session.questions.length}`;
  $('stage').toggleAttribute('data-off', !session.limit);
  setLevel(1);
}

/** 残り時間(1〜0)を、数字の背面の水位として表示する。 */
function setLevel(left) {
  $('fill').style.clipPath = `inset(${(1 - Math.max(0, left)) * 100}% 0 0 0)`;
}

function showWord(text) {
  $('stage').dataset.word = '';
  $('number').textContent = text;
}

function ask() {
  const current = session;
  stopTimers();
  setPhase('ready');
  updateCount();
  const { n } = current.questions[current.index];
  delete $('stage').dataset.word;
  $('number').textContent = n;
  $('fill').textContent = n;
  window.scrollTo(0, 0);
  $('number').focus({ preventScroll: true });
  if (!current.retry) {
    rememberNumber(getBook(state, current.level), current.digits, n);
    save();
  }
  current.frame = requestAnimationFrame(() => {
    current.startedAt = performance.now();
    setPhase('question');
    if (current.limit) {
      current.timeout = setTimeout(() => answer(null), current.limit * 1000);
      current.frame = requestAnimationFrame(tick);
    }
  });
}

function tick() {
  if (session?.phase !== 'question') return;
  const left = 1 - (performance.now() - session.startedAt) / (session.limit * 1000);
  setLevel(left);
  session.frame = requestAnimationFrame(tick);
}

/** choice は true(ある)/ false(ない)/ null(時間切れ) */
function answer(choice) {
  if (session?.phase !== 'question') return;
  const elapsed = performance.now() - session.startedAt;
  stopTimers();
  const timedOut = choice === null || (session.limit > 0 && elapsed > session.limit * 1000);
  const question = session.questions[session.index];
  const correct = !timedOut && choice === question.answer;
  const ms = timedOut ? null : elapsed;
  session.results.push({ ...question, correct, ms });
  if (!session.retry) {
    recordAnswer(getBook(state, session.level), {
      n: question.n, digits: session.digits, answer: question.answer, group: question.group, correct, ms,
    });
    save();
  }

  session.feedbackAt = performance.now();
  setPhase('feedback');
  renderFeedback(question, correct, timedOut, ms);
  $('next').textContent = session.index + 1 < session.questions.length ? '次へ' : '結果を見る';
  $('next').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function next() {
  if (session?.phase === 'paused') {
    ask();
    return;
  }
  if (session?.phase !== 'feedback' || performance.now() - session.feedbackAt < NEXT_GUARD_MS) return;
  session.index += 1;
  if (session.index < session.questions.length) ask();
  else showResult();
}

/** 画面を離れたら、見えていた問題は無効にして別の数に差し替える。 */
function pause() {
  if (session?.phase !== 'question' && session?.phase !== 'ready') return;
  stopTimers();
  if (session.phase === 'question' && !session.retry) {
    const { level, index, questions, digits, primes } = session;
    const { recent } = getBook(state, level);
    if (isMemory(level)) questions[index] = replaceMemoryQuestion({ question: questions[index], questions, recent: recent[digits] });
    else questions[index] = replaceQuestion({
      question: questions[index], questions, digits, primes,
      skip: LEVELS[level].skip, recent: recent[digits],
    });
  }
  setPhase('paused');
  updateCount();
  showWord('一時停止中');
  $('next').textContent = '再開する';
}

/* ---------- ジェスチャ ---------- */

/** 押した位置。最初の1本の指だけを見る。 */
let swipe = null;

function onPointerDown(e) {
  if (session?.input !== 'gesture' || session.phase !== 'question' || swipe) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
  $('stage').setPointerCapture?.(e.pointerId);
}

function onPointerMove(e) {
  if (swipe?.id !== e.pointerId) return;
  // 指を離すのを待たず、動いた時点で「ある」と答える
  if (Math.hypot(e.clientX - swipe.x, e.clientY - swipe.y) < SWIPE_PX) return;
  swipe = null;
  answer(true);
}

function onPointerUp(e) {
  if (swipe?.id !== e.pointerId) return;
  swipe = null;
  answer(false);
}

function onPointerCancel(e) {
  if (swipe?.id === e.pointerId) swipe = null;
}

/* ---------- 練習中の見抜き方 ---------- */

/** 選んだ素数の見抜き方を、見る順番に並べる。開いている間は一時停止する。 */
function openTips() {
  if (!session) return;
  const replaced = session.phase === 'question' && !session.retry;
  pause();
  if (session.level !== 'basic') {
    const where = isMemory(session.level) ? 'この中' : '選んだ素数の行';
    $('play-tips-note').textContent = `覚える${MEMORY_NUMBERS.length}個。${where}にあれば「ある」、なければ「ない」。${replaced ? '見ていた問題は、別の数に差し替わります。' : ''}`;
    $('play-tips-body').replaceChildren(memoryList());
    $('play-tips').showModal();
    $('play-tips').scrollTop = 0;
    return;
  }
  const order = FLOW.flat();
  const primes = [...session.primes].sort((a, b) => {
    const [i, j] = [order.indexOf(a), order.indexOf(b)];
    return (i < 0 ? Infinity : i) - (j < 0 ? Infinity : j) || a - b;
  });
  $('play-tips-note').textContent = `上から順に調べ、割れたらすぐ「ある」。${replaced ? '見ていた問題は、別の数に差し替わります。' : ''}`;
  $('play-tips-body').replaceChildren(...primes.map((p) => h('section', {},
    h('h3', {}, String(p)),
    h('dl', { class: 'method' }, methodRows(p).map(([when, what]) => h('div', {},
      h('dt', {}, when), h('dd', {}, what)))))));
  $('play-tips').showModal();
  $('play-tips').scrollTop = 0;
}

/* ---------- 解説 ---------- */

function factorText(n) {
  const factors = factorize(n);
  return factors.length === 1 ? [`${n} `, h('small', {}, 'は素数')] : [`${n} = ${factors.join(' × ')}`];
}

function primesText(primes) {
  return primes.length === ADVANCED_PRIMES.length ? '17〜97の素数' : primes.join(', ');
}

function verdictText(n, primes) {
  const hits = primes.filter((p) => n % p === 0);
  if (hits.length) return `${hits.join(', ')} で割れます。`;
  return `${primesText(primes)} では割れません。`;
}

const STEP_TEXT = {
  multiple: (d) => `${d} は3の倍数なので無視。`,
  same: (d) => `${d} は同じ数字が3つなので無視。`,
  pair: (d) => `${d} はペアで消える。`,
  triple: (d) => `${d} は同じ仲間が3つなので消える。`,
};

const minus = (value) => String(value).replace('-', '−');
const verdictMark = (ok) => h('span', { class: 'mark' }, ok ? '割れる' : '割れない');

/** 縮めていく式を1行に並べる。共通の引き算は別に見せるので skipped で省く。 */
function reduceLine(check, skipped, label) {
  const { prime, final, divisible } = check;
  const parts = check.steps.slice(skipped).map(({ expr, value }) => `${expr} = ${minus(value)}`);
  if (divisible && final) parts.push(`${final} = ${prime}×${final / prime}`);
  else if (!parts.length) parts.push(String(final));
  return h('div', { class: divisible ? 'line hit' : 'line' },
    label ? h('b', {}, String(prime)) : null,
    h('span', {}, parts.map((part) => h('span', { class: 'part-eq' }, part))),
    verdictMark(divisible));
}

function trailLines(checks) {
  const [first] = checks;
  if (first.kind === 'ones') {
    const hit = checks.find((c) => c.divisible);
    return [h('div', { class: hit ? 'line hit' : 'line' }, h('span', {}, `一の位は ${first.ones}`), verdictMark(hit))];
  }
  if (first.kind === 'eliminate') {
    const gone = new Set(first.steps.flatMap((s) => s.removed));
    return [
      h('div', { class: 'digits', 'aria-hidden': 'true' },
        first.digits.map((d, i) => h(gone.has(i) ? 's' : 'span', {}, String(d)))),
      h('div', { class: first.divisible ? 'line hit' : 'line' },
        h('span', {}, first.divisible ? '全部消えた' : `${first.remaining.join(', ')} が残る`), verdictMark(first.divisible)),
    ];
  }
  const many = checks.length > 1;
  const shared = many && first.steps[0]?.size === 3 ? first.steps[0] : null;
  return [
    shared && h('div', { class: 'line' }, h('span', {}, `${shared.expr} = ${minus(shared.value)}`)),
    ...checks.map((c) => reduceLine(c, shared ? 1 : 0, many)),
  ].filter(Boolean);
}

/** 覚えた数の一覧にあるかを見る1行。primes のどれかで割れれば「ある」。 */
function memoryLine(n, primes) {
  const known = MEMORY_NUMBERS.includes(n);
  const hit = known && primes.some((p) => n % p === 0);
  return h('div', { class: hit ? 'line hit' : 'line' },
    h('span', {}, known ? `${n} = ${factorize(n).join('×')}` : `${n} は覚えた数にない`),
    verdictMark(hit));
}

/** 見る順番どおりに調べ、割れる素数が見つかったところで止める。 */
function renderTrail(n, primes) {
  const flow = FLOW.map((group) => group.filter((p) => primes.includes(p))).filter((group) => group.length);
  const rest = primes.filter((p) => !FLOW.flat().includes(p)).map((p) => [p]);
  const rows = [];
  for (const group of [...flow, ...rest]) {
    const hit = group.findIndex((p) => n % p === 0);
    // 一の位は2と5を同時に見る。ほかは割れた時点で残りを調べない。
    const looked = hit < 0 || group[0] === 2 ? group : group.slice(0, hit + 1);
    rows.push(h('div', hit < 0 ? {} : { class: 'hit' },
      h('dt', {}, group.join(', ')),
      h('dd', {}, trailLines(looked.map((p) => checkDivisibility(n, p))))));
    if (hit >= 0) break;
  }
  return h('dl', { class: 'trail' }, rows);
}

function renderFeedback({ n }, correct, timedOut, ms) {
  const { level, primes } = session;
  const hit = primes.find((p) => n % p === 0);

  let label = '× 不正解';
  if (correct) label = '○ 正解';
  else if (timedOut) label = '× 時間切れ';
  $('feedback').replaceChildren(...[
    h('p', { class: correct ? 'verdict ok' : 'verdict ng' },
      h('span', {}, label, ms === null ? null : h('span', { class: 'time' }, timeLabel(ms)))),
    h('p', { class: 'factors' }, factorText(n)),
    h('p', {}, verdictText(n, primes)),
    // 上級と暗記は覚えた数かを見る。上級は、割れる素数の計算も添える
    level === 'basic' ? renderTrail(n, primes) : h('dl', { class: 'trail' },
      h('div', hit ? { class: 'hit' } : {}, h('dt', {}, '暗記'), h('dd', {}, memoryLine(n, primes)))),
    level === 'advanced' && hit ? h('details', {}, h('summary', {}, `${hit} の計算で確かめる`), renderTrail(n, [hit])) : null,
  ].filter(Boolean));
}

/* ---------- 結果 ---------- */

function clearMessage({ level, retry, digits, limit, primes }, correct, clear) {
  if (retry) return null;
  if (clear) return isMemory(level) ? '暗記をクリアしました。' : `${LEVEL_TEXT[level].name}の${digits}桁をクリアしました。`;
  if (limit === CLEAR_LIMIT && coversLevel(level, primes)) return `クリアまで、あと${CLEAR_SCORE - correct}問です。`;
  return clearRule(level);
}

function showResult() {
  const { results } = session;
  const total = results.length;
  const correct = results.filter((r) => r.correct).length;
  const misses = results.filter((r) => !r.correct);
  const times = results.filter((r) => r.ms !== null).map((r) => r.ms);
  const clear = finishSet(state, { ...session, total, correct });
  save();
  session.phase = 'done';
  session.misses = misses;

  const message = clearMessage(session, correct, clear);
  const average = times.length ? timeLabel(times.reduce((a, b) => a + b, 0) / times.length) : h('small', {}, 'なし');
  $('result-title').textContent = misses.length ? '結果' : '全問正解';
  $('result-body').replaceChildren(...[
    h('dl', { class: 'summary' },
      h('div', {}, h('dt', {}, '正解'), h('dd', {}, String(correct), h('small', {}, ` / ${total}`))),
      h('div', {}, h('dt', {}, '平均回答時間'), h('dd', {}, average))),
    message && h('p', {}, message),
    misses.length && h('section', { class: 'missed' },
      h('h2', {}, '間違えた数'),
      h('ul', { class: 'misses' }, misses.map((r) => h('li', {},
        h('div', {}, factorText(r.n)), r.ms === null ? h('span', {}, '時間切れ') : null)))),
  ].filter(Boolean));
  $('retry').hidden = !misses.length;
  show('result');
  $('result-title').focus({ preventScroll: true });
}

function retryMisses() {
  const { level, digits, limit, primes, misses } = session;
  startSet(
    { retry: true, level, digits, limit, primes },
    misses.map(({ n, answer: expected, group }) => ({ n, answer: expected, group })),
  );
}

/* ---------- 見抜き方 ---------- */

const signed = (times, name) => {
  const amount = Math.abs(times) === 1 ? name : `${name}×${Math.abs(times)}`;
  return times > 0 ? `${amount} を足す` : `${amount} を引く`;
};

/** 素数 p の見抜き方を「見る桁数・すること」の組で返す。 */
function methodRows(p) {
  if (p === 2) return [['一の位', '0, 2, 4, 6, 8 なら割れる。']];
  if (p === 5) return [['一の位', '0, 5 なら割れる。']];
  if (p === 3) {
    return [
      ['無視する', '0, 3, 6, 9 は最初から見ない。'],
      ['2つで消す', '1, 4, 7 のどれかと、2, 5, 8 のどれかをペアにして消す。'],
      ['3つで消す', '同じ数字が3つあれば消す。1, 4, 7 の仲間だけ、2, 5, 8 の仲間だけで3つでもよい。'],
      ['判定', '全部消えたら割れる。1つでも残ったら割れない。'],
    ];
  }
  const { cut, rest } = getMethod(p);
  const multiples = Array.from({ length: Math.floor(knownMax(p) / p) }, (_, i) => p * (i + 1));
  const hundreds = `下2桁${rest.times > 0 ? 'に' : 'から'} ${signed(rest.times, '百の位')}。`;
  return [
    cut && ['4桁', `下3桁${cut.times > 0 ? 'に' : 'から'} ${signed(cut.times, '千の位')}。`],
    !cut && rest.size === 2 && ['4桁', hundreds.replace('百の位', '上2桁')],
    [cut || rest.size === 2 ? '3桁' : '3桁と4桁', rest.size === 1
      ? `一の位を切り離し、残り${rest.times > 0 ? 'に' : 'から'} ${signed(rest.times, '一の位')}。`
      : hundreds],
    [knownMax(p) > 99 ? `${knownMax(p)}まで` : '2桁', `${multiples.join(', ')} なら割れる。`],
  ].filter(Boolean);
}

/** 区切った2つの数。かけ算する側をオレンジにして、式の中と色をそろえる。 */
function renderStep({ from, size, times, high, low, value, scope }, prime) {
  const isOnes = size === 1;
  const lowName = { 1: '一の位', 2: '下2桁', 3: '下3桁' }[size];
  const highName = { 1: '残り', 2: from < 1000 ? '百の位' : '上2桁', 3: '千の位' }[size];
  const [base, part] = isOnes ? [high, low] : [low, high];
  const others = scope.filter((p) => p !== prime && PRIMES.includes(p) === PRIMES.includes(prime));
  return h('li', {},
    h('div', { class: 'split' },
      h('span', isOnes ? {} : { class: 'part' }, h('b', {}, String(high)), h('small', {}, highName)),
      h('span', isOnes ? { class: 'part' } : {}, h('b', {}, String(low).padStart(size, '0')), h('small', {}, lowName))),
    h('p', { class: 'equation' }, `${base} ${times > 0 ? '+' : '−'} `,
      h('span', { class: 'part' }, String(part)),
      Math.abs(times) === 1 ? null : [h('span', { class: 'times' }, '×'), String(Math.abs(times))],
      ' = ', h('b', {}, minus(value))),
    value < 0 ? h('p', { class: 'hint' }, `マイナスは外して、${-value} で考えます。`) : null,
    others.length ? h('p', { class: 'hint' }, `この ${Math.abs(value)} は、${others.join(', ')} を調べるときにも使えます。`) : null);
}

/** 「縮めても割れるかどうかは変わらない」理由を、その数の計算で示す。 */
function reasonFor({ from, size, times, high, low, value }, p) {
  if (size > 1) {
    const multiple = 10 ** size - times;
    return `${from} − ${multiple}×${high} = ${minus(value)}。${multiple} は ${p}×${multiple / p} なので、引いても${p}で割れるかどうかは変わりません。`;
  }
  const multiple = Math.abs(10 * times - 1);
  return `${from} ${times > 0 ? '+' : '−'} ${multiple}×${low} = ${minus(value * 10)}。${multiple} は ${p}×${multiple / p} なので、${p}で割れるかどうかは変わりません。一の位が0になるので、10で割って ${minus(value)} にします。`;
}

function reasons(check) {
  const p = check.prime;
  if (check.kind === 'ones') return [`10は${p}で割り切れるので、十の位から上は関係ありません。`];
  if (check.kind === 'eliminate') {
    return [
      '3で割った余りは、各位の数字を足した数の余りと同じです。',
      '0, 3, 6, 9 は余りが0、1, 4, 7 は余りが1、2, 5, 8 は余りが2です。余りの合計が3になる組は、消しても結果が変わりません。',
    ];
  }
  return check.steps.length ? check.steps.map((s) => reasonFor(s, p)) : ['2桁なので、縮める必要はありません。'];
}

/** 3の消去法を、1手ごとの桁の状態で見せる。 */
function renderElimination(check) {
  const gone = new Set();
  return check.steps.map((step) => {
    step.removed.forEach((i) => gone.add(i));
    return h('li', {},
      h('div', { class: 'digits', 'aria-hidden': 'true' },
        check.digits.map((d, i) => h(gone.has(i) ? 's' : 'span', {}, String(d)))),
      h('p', {}, STEP_TEXT[step.kind](step.digits.join(', '))));
  });
}

function finalText(check) {
  const p = check.prime;
  if (check.kind === 'ones') return `一の位は ${check.ones}。`;
  if (check.kind === 'eliminate') return check.divisible ? '全部消えた。' : `${check.remaining.join(', ')} が残った。`;
  if (check.final === 0) return '0になった。';
  return check.divisible ? `${check.final} = ${p}×${check.final / p}。` : `${check.final} は${p}の倍数ではない。`;
}

const tip = { prime: 7, n: 0, divisible: false };

/** 4桁の例を、割れる数と割れない数を交互に出す。 */
function nextExample() {
  const skip = PRIMES.includes(tip.prime) ? [] : BASIC_PRIMES;
  const { yes, prime, rough } = getPools(4, [tip.prime], skip);
  tip.divisible = !tip.divisible;
  const pool = (tip.divisible ? yes[tip.prime] : [...prime, ...rough]).filter((n) => n !== tip.n);
  tip.n = pool[Math.floor(Math.random() * pool.length)];
}

function renderLesson() {
  const { prime, n } = tip;
  const check = checkDivisibility(n, prime);
  $('lesson-title').textContent = `${prime} の見抜き方`;
  $('lesson-method').replaceChildren(...methodRows(prime).map(([when, what]) => h('div', {},
    h('dt', {}, when), h('dd', {}, what))));
  const steps = check.kind === 'eliminate' ? renderElimination(check) : (check.steps ?? []).map((s) => renderStep(s, prime));
  $('lesson-example').textContent = `例: ${n}`;
  $('lesson-result').replaceChildren(...[
    steps.length ? h('ol', { class: 'steps' }, steps) : null,
    h('p', { class: check.divisible ? 'answer hit' : 'answer' }, finalText(check),
      h('strong', {}, `${n} は${prime}で${check.divisible ? '割れる' : '割れない'}`)),
    h('p', { class: 'hint' }, factorText(n)),
    h('details', {}, h('summary', {}, 'なぜこれでわかる?'), reasons(check).map((text) => h('p', {}, text))),
  ].filter(Boolean));
}

function renderTipPrimes() {
  const groups = { 'tips-basic': PRIMES, 'tips-advanced': ADVANCED_PRIMES.filter((p) => !PRIMES.includes(p)) };
  for (const [id, primes] of Object.entries(groups)) {
    $(id).replaceChildren(...primes.map((p) => choice(
      { type: 'radio', name: 'tips-prime', value: p }, tip.prime === p, String(p),
      () => {
        tip.prime = p;
        tip.divisible = false;
        nextExample();
        renderLesson();
      },
    )));
  }
}

/** 入れた数を、2〜13の順番どおりに調べ、割れなければ覚えた数かを見せる。 */
function renderTry() {
  const input = $('tips-number');
  // 日本語キーボードの全角数字も受け付ける
  const text = input.value.normalize('NFKC').trim();
  const n = Number(text);
  const valid = /^\d+$/.test(text) && n >= 10 && n <= 9999;
  input.setAttribute('aria-invalid', String(!valid));
  $('tips-error').textContent = valid ? '' : '10から9999までの整数を入れてください。';
  if (!valid) {
    input.focus();
    return;
  }
  input.value = n;
  const hit = BASIC_PRIMES.some((p) => n % p === 0);
  const known = MEMORY_NUMBERS.includes(n);
  let answer = '答えは「ない」';
  if (hit) answer = '答えは「ある」';
  else if (known) answer = '基本では「ない」、上級では「ある」';
  $('tips-result').replaceChildren(...[
    renderTrail(n, BASIC_PRIMES),
    // 2〜13で割れなければ、上級は覚えた数かを見る
    hit ? null : h('dl', { class: 'trail' }, h('div', known ? { class: 'hit' } : {},
      h('dt', {}, '上級'), h('dd', {}, memoryLine(n, ADVANCED_PRIMES)))),
    h('p', { class: hit || known ? 'answer hit' : 'answer' }, h('strong', {}, answer), factorText(n)),
  ].filter(Boolean));
}

function randomTry() {
  const pools = getPools(4, BASIC_PRIMES);
  // 2, 3, 5 ですぐ終わる数は避け、順番を最後のほうまでたどれる数を出す
  const groups = [...[7, 11, 13].map((p) => pools.yes[p]), pools.prime, pools.rough];
  const pool = groups[Math.floor(Math.random() * groups.length)];
  $('tips-number').value = pool[Math.floor(Math.random() * pool.length)];
  renderTry();
}

/* ---------- 覚える数の一覧 ---------- */

const SUPERSCRIPT = { 2: '²', 3: '³' };

/** 同じ素因数はまとめる。4913 → 17³、5491 → 17²×19 */
function factorLabel(n) {
  const counts = new Map();
  for (const p of factorize(n)) counts.set(p, (counts.get(p) ?? 0) + 1);
  return [...counts].map(([p, k]) => `${p}${SUPERSCRIPT[k] ?? ''}`).join('×');
}

/**
 * 平方数の少し手前なら、その形を返す。p×q = m² − d²(m はまん中、d は半分の差)。
 * d が3以下なら、近くの平方数から思い出せる。2021 = 43×47 → 45²−4
 */
function nearSquare(n) {
  const factors = factorize(n);
  if (factors.length !== 2 || factors[0] === factors[1]) return null;
  const d = (factors[1] - factors[0]) / 2;
  return d <= 3 ? `${(factors[0] + factors[1]) / 2}²−${d * d}` : null;
}

/** 数の順は、ゲームで見る形に合わせて桁と千の位で分ける。素因数ごとは、最小の素因数で分ける。 */
function memoryGroups(order) {
  if (order === 'factor') {
    return ADVANCED_PRIMES.map((p) => [`${p}×…`, MEMORY_NUMBERS.filter((n) => factorize(n)[0] === p)]);
  }
  const bands = ['3桁', ...Array.from({ length: 9 }, (_, i) => `${i + 1}000台`)];
  return bands.map((title, i) => [title, MEMORY_NUMBERS.filter((n) => (n < 1000 ? 0 : Math.floor(n / 1000)) === i)]);
}

let memoryOrder = 'number';

/** 覚える数の一覧。暗記で間違えたことがある数には印を付ける。 */
function memoryList() {
  const box = h('div', { class: 'memory-list' });
  const draw = () => {
    const { memo } = getBook(state, 'memory');
    const weak = (n) => memo[n].n > memo[n].ok;
    const button = (order, label) => h('button', {
      type: 'button', 'aria-pressed': String(memoryOrder === order),
      onclick: () => {
        memoryOrder = order;
        draw();
      },
    }, label);
    box.replaceChildren(
      h('div', { class: 'switch', role: 'group', 'aria-label': '並べ方' },
        button('number', '数の順'), button('factor', '素因数ごと')),
      h('p', { class: 'legend' },
        h('span', { class: 'power' }, '17³'), ' 同じ数の積　',
        h('span', { class: 'near' }, '45²−4'), ' 平方数の少し手前　',
        h('span', { class: 'weak-mark' }, '赤'), ' 暗記で間違えた数'),
      ...memoryGroups(memoryOrder).map(([title, numbers]) => h('section', {},
        h('h3', { class: 'group' }, title, h('small', {}, `${numbers.length}個`)),
        h('ul', {}, numbers.map((n) => {
          const label = factorLabel(n);
          const hint = nearSquare(n);
          const classes = [/[²³]/.test(label) && 'power', weak(n) && 'weak'].filter(Boolean).join(' ');
          return h('li', classes ? { class: classes } : {},
            h('b', {}, String(n)),
            h('small', {}, label),
            hint ? h('span', { class: 'near' }, hint) : null);
        })))),
    );
  };
  draw();
  return box;
}

function renderProducts() {
  $('products').replaceChildren(memoryList());
}

/* ---------- 記録 ---------- */

function statsSection(title, head, rows) {
  return h('section', {}, h('h2', {}, title), h('table', { class: 'stats' },
    h('thead', {}, h('tr', {}, [head, '正解率', '正解', '平均時間'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, rows.map(([label, t]) => h('tr', {},
      h('th', { scope: 'row' }, label),
      h('td', {}, t.n ? `${Math.round((t.ok / t.n) * 100)}%` : '未回答'),
      h('td', {}, t.n ? `${t.ok} / ${t.n}` : ''),
      h('td', {}, t.timed ? seconds(t.ms / t.timed) : ''))))));
}

function renderReset() {
  const box = h('div', { class: 'reset' });
  const open = h('button', { type: 'button', class: 'btn-text' }, '記録を消す');
  const confirm = h('button', { type: 'button', class: 'btn' }, '記録を消す');
  const cancel = h('button', { type: 'button', class: 'btn' }, 'やめる');
  open.addEventListener('click', () => {
    box.replaceChildren(h('p', {}, 'すべての記録を消します。元に戻せません。'), confirm, cancel);
    cancel.focus();
  });
  cancel.addEventListener('click', () => {
    box.replaceChildren(open);
    open.focus();
  });
  confirm.addEventListener('click', () => {
    state = createState();
    save();
    renderRecords();
  });
  box.append(open);
  return box;
}

function levelSections(level) {
  const book = getBook(state, level);
  const { primes } = LEVELS[level];
  const digits = [...LEVELS[level].digits, OLD_DIGITS].filter((d) => d !== OLD_DIGITS || book.digits[d].n);
  if (!digits.some((d) => book.digits[d].n)) return [];
  const title = (text) => `${LEVEL_TEXT[level].name}: ${text}`;
  if (isMemory(level)) return memorySections(book, title);
  return [
    statsSection(title('桁数ごと'), '桁数', digits.map((d) => [book.cleared[d] ? `${d}桁(クリア)` : `${d}桁`, book.digits[d]])),
    statsSection(title('「ある」の問題'), '見抜く素数', [
      ...primes.map((p) => [String(p), book.yes[p]]),
      // 17, 19 は以前は基本だった
      ...(LEVELS[level].old ?? []).filter((p) => book.yes[p].n).map((p) => [`${p}(以前の出題)`, book.yes[p]]),
    ]),
    statsSection(title('「ない」の問題'), '種類', [
      ['素数', book.no.prime],
      // 以前は、選んでいない素数どうしの積も「ない」に出していた
      ...(book.no.rough.n ? [['合成数(以前の出題)', book.no.rough]] : []),
    ]),
  ];
}

/** 暗記は全体の成績と、覚えた数・苦手な数を出す。 */
function memorySections(book, title) {
  const all = book.cleared[4] ? `${MEMORY_NUMBERS.length}個(クリア)` : `${MEMORY_NUMBERS.length}個`;
  // number は数そのもの、n は出た回数
  const memo = MEMORY_NUMBERS.map((number) => ({ number, ...book.memo[number] }));
  const known = memo.filter((t) => t.ok > 0).length;
  const missRate = (t) => (t.n - t.ok) / t.n;
  const weak = memo.filter((t) => t.n > t.ok)
    .sort((x, y) => missRate(y) - missRate(x) || y.n - x.n || x.number - y.number)
    .slice(0, 10);
  return [
    statsSection(title('全体'), '範囲', [[all, book.digits[4]], ['「ない」(素数)', book.no.prime]]),
    h('section', {},
      h('h2', {}, title('覚えた数')),
      h('p', {}, `正解したことがある数: ${known} / ${MEMORY_NUMBERS.length}`),
      weak.length ? h('h3', {}, 'よく間違える数') : null,
      weak.length ? h('ul', { class: 'misses' }, weak.map((t) => h('li', {},
        h('div', {}, factorText(t.number)), h('span', {}, `正解 ${t.ok} / ${t.n}`)))) : null),
  ];
}

function renderRecords() {
  const sections = Object.keys(LEVELS).flatMap(levelSections);
  const oldDrills = OLD_DRILL_PRIMES.filter((p) => state.drill[p].n);
  if (!sections.length && !oldDrills.length) {
    $('records-body').replaceChildren(
      h('p', { class: 'empty' }, 'まだ記録がありません。1問答えると、ここに正解率と平均時間が出ます。'),
      h('p', {}, h('a', { href: '#train' }, '練習をはじめる')),
    );
    return;
  }
  $('records-body').replaceChildren(...[
    h('p', { class: 'hint' }, '平均時間に時間切れは含みません。間違い直しは記録しません。'),
    ...sections,
    oldDrills.length ? statsSection('以前の素数別練習', '素数', oldDrills.map((p) => [String(p), state.drill[p]])) : null,
    renderReset(),
  ].filter(Boolean));
}

/* ---------- イベント ---------- */

$('train-form').addEventListener('submit', (e) => {
  e.preventDefault();
  startNew();
});
$('preset-level').addEventListener('click', () => applyPreset(LEVEL_TEXT[state.level].presetPrimes));
$('preset-all').addEventListener('click', () => applyPreset(LEVELS[state.level].primes));
$('preset-none').addEventListener('click', () => applyPreset([]));
$('tips-form').addEventListener('submit', (e) => {
  e.preventDefault();
  renderTry();
});
$('tips-random').addEventListener('click', randomTry);
$('tips-example').addEventListener('click', () => {
  nextExample();
  renderLesson();
});
$('answer-no').addEventListener('click', () => answer(false));
$('answer-yes').addEventListener('click', () => answer(true));
$('next').addEventListener('click', next);
$('stage').addEventListener('pointerdown', onPointerDown);
$('stage').addEventListener('pointermove', onPointerMove);
$('stage').addEventListener('pointerup', onPointerUp);
$('stage').addEventListener('pointercancel', onPointerCancel);
$('stage').addEventListener('lostpointercapture', onPointerCancel);
// 長押しのメニューや、スワイプでのスクロールを出さない
$('stage').addEventListener('contextmenu', (e) => {
  if (session?.input === 'gesture') e.preventDefault();
});
$('open-tips').addEventListener('click', openTips);
$('close-tips').addEventListener('click', () => $('play-tips').close());
$('quit').addEventListener('click', route);
$('back').addEventListener('click', route);
$('again').addEventListener('click', startNew);
$('retry').addEventListener('click', retryMisses);
document.addEventListener('keydown', (e) => {
  if (e.repeat || session?.phase !== 'question') return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  answer(e.key === 'ArrowRight');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
window.addEventListener('hashchange', route);

renderTipPrimes();
nextExample();
renderLesson();
renderTry();
renderProducts();
route();
