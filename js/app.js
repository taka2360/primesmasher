import { ADVANCED_PRIMES, BASIC_PRIMES, PRIMES, checkDivisibility, factorize } from './math.js';
import { MAX_FACTOR, canGenerate, generateSet, replaceQuestion } from './generator.js';
import {
  CLEAR_LIMIT, CLEAR_SCORE, LEVELS, LIMITS, OLD_DRILL_PRIMES, coversLevel, createState,
  finishSet, getBook, loadState, recordAnswer, rememberNumber, saveState,
} from './storage.js';

const NEXT_GUARD_MS = 300;
const READY_MS = 900;
const TABS = ['train', 'tips', 'records'];
const VIEWS = [...TABS, 'play', 'result'];
const ALL_PRIMES = [...BASIC_PRIMES, ...ADVANCED_PRIMES];
const LEVEL_TEXT = {
  basic: {
    name: '基本', range: '2〜19', preset: '19まで', presetPrimes: BASIC_PRIMES,
    title: '19以下の素因数はある?',
    note: '37, 53, 59 は、ほかの素数と同じ計算でついでにわかります。',
    clear: '19までを全部選び',
  },
  advanced: {
    // 一の位が1か9の素数は、同じ形の計算で見分けられるので最初の一歩に向く。
    name: '上級', range: '23〜97', preset: '一の位が1か9', presetPrimes: ADVANCED_PRIMES.filter((p) => [1, 9].includes(p % 10)),
    title: '23〜97の素因数はある?',
    note: '2〜19で割れる数は出ません。全部選ぶと、「ない」は必ず素数です。',
    clear: '23〜97を全部選び',
  },
};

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
  if (!primes.length) error = '素数を1つ以上選んでください。';
  else if (!canGenerate(digits, primes, LEVELS[state.level].skip)) error = `${digits}桁では出せる数が足りません。素数を増やすか、桁数を変えてください。`;
  $('train-error').textContent = error;
  $('start').disabled = error !== '';
}

const clearRule = (level) => `${LEVEL_TEXT[level].clear}、${CLEAR_LIMIT}秒設定で${CLEAR_SCORE}問以上正解するとクリアです。`;

function renderSetup() {
  renderLevels();
  renderLevelSettings();
}

function renderLevelSettings() {
  const { preset, note } = LEVEL_TEXT[state.level];
  $('preset-level').textContent = preset;
  $('train-note').textContent = note;
  $('train-clear').textContent = clearRule(state.level);
  renderPrimes();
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
    ...config, questions, index: 0, results: [], phase: 'ready',
    startedAt: 0, feedbackAt: 0, frame: 0, timeout: 0,
  };
  $('play-title').textContent = questionTitle(config.level, config.primes);
  show('play');
  setPhase('ready');
  updateCount();
  showWord('用意');
  session.timeout = setTimeout(ask, READY_MS);
}

function startNew() {
  const { level } = state;
  const { skip } = LEVELS[level];
  const { settings: { digits, limit, primes }, yes, recent } = currentBook();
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
  session = null;
}

function setPhase(phase) {
  session.phase = phase;
  $('view-play').dataset.phase = phase;
  const answering = phase === 'ready' || phase === 'question';
  $('answer-actions').hidden = !answering;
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
      digits: session.digits, answer: question.answer, group: question.group, correct, ms,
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
    questions[index] = replaceQuestion({
      question: questions[index], questions, digits, primes,
      skip: LEVELS[level].skip, recent: getBook(state, level).recent[digits],
    });
  }
  setPhase('paused');
  updateCount();
  showWord('一時停止中');
  $('next').textContent = '再開する';
}

/* ---------- 解説 ---------- */

function factorText(n) {
  const factors = factorize(n);
  return factors.length === 1 ? [`${n} `, h('small', {}, 'は素数')] : [`${n} = ${factors.join(' × ')}`];
}

function primesText(primes) {
  if (primes === ALL_PRIMES) return `2〜${MAX_FACTOR}の素数`;
  return primes.length === ADVANCED_PRIMES.length ? '23〜97の素数' : primes.join(', ');
}

function verdictText(n, primes) {
  const hits = primes.filter((p) => n % p === 0);
  if (hits.length) return `${hits.join(', ')} で割れます。`;
  return factorize(n).length === 1
    ? `${primesText(primes)} では割れません。`
    : `${primesText(primes)} では割れませんが、素数ではありません。`;
}

const STEP_TEXT = {
  multiple: (d) => `${d} は3の倍数なので無視。`,
  same: (d) => `${d} は同じ数字が3つなので無視。`,
  pair: (d) => `${d} はペアで消える。`,
  triple: (d) => `${d} は同じ仲間が3つなので消える。`,
};

function explainEliminate(check) {
  const removed = new Set(check.steps.flatMap((s) => s.removed));
  const tiles = check.digits.map((d, i) => h(removed.has(i) ? 's' : 'span', {}, String(d)));
  const left = check.divisible ? '全部消えた。' : `${check.remaining.join(', ')} が残った。`;
  return [
    h('div', { class: 'digits', 'aria-hidden': 'true' }, tiles),
    ...check.steps.map((s) => h('div', {}, STEP_TEXT[s.kind](s.digits.join(', ')))),
    h('div', {}, left),
  ];
}

function explainReduce(check) {
  const p = check.prime;
  const lines = check.steps.map(({ expr, value, scope }) => h(
    'div', {}, `${expr} = ${String(value).replace('-', '−')} `,
    h('small', {}, `(わかるのは ${scope.join(', ')} だけ)`),
  ));
  let final;
  if (check.final === 0) final = '0なので割り切れる。';
  else if (check.divisible) final = `${check.final} = ${p}×${check.final / p}`;
  else final = `${check.final} は${p}の倍数ではない。`;
  return [...lines, h('div', {}, final)];
}

function renderCheck(n, prime) {
  const check = checkDivisibility(n, prime);
  let body;
  if (check.kind === 'ones') body = [h('div', {}, `一の位が ${check.ones}。`)];
  else if (check.kind === 'eliminate') body = explainEliminate(check);
  else body = explainReduce(check);
  return h('div', check.divisible ? { class: 'hit' } : {},
    h('dt', {}, String(prime)),
    h('dd', {}, body, h('div', { class: 'conclusion' },
      check.divisible ? `${prime}で割れる` : `${prime}で割れない`)));
}

const renderChecks = (n, primes) => h('dl', { class: 'checks' }, primes.map((p) => renderCheck(n, p)));

function renderFeedback({ n }, correct, timedOut, ms) {
  const { primes } = session;
  const hit = primes.find((p) => n % p === 0);

  let label = '× 不正解';
  if (correct) label = '○ 正解';
  else if (timedOut) label = '× 時間切れ';
  $('feedback').replaceChildren(
    h('p', { class: correct ? 'verdict ok' : 'verdict ng' },
      h('span', {}, label, ms === null ? null : h('span', { class: 'time' }, timeLabel(ms)))),
    h('p', { class: 'factors' }, factorText(n)),
    h('p', {}, verdictText(n, primes)),
    renderChecks(n, hit ? [hit] : primes),
  );
}

/* ---------- 結果 ---------- */

function clearMessage({ level, retry, digits, limit, primes }, correct, clear) {
  if (retry) return null;
  if (clear) return `${LEVEL_TEXT[level].name}の${digits}桁をクリアしました。`;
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

function renderTip() {
  const input = $('tips-number');
  // 日本語キーボードの全角数字も受け付ける
  const text = input.value.normalize('NFKC').trim();
  const n = Number(text);
  const valid = /^\d+$/.test(text) && n >= 10 && n <= 99999;
  input.setAttribute('aria-invalid', String(!valid));
  $('tips-error').textContent = valid ? '' : '10から99999までの整数を入れてください。';
  $('tips-result').replaceChildren(...(valid ? [
    h('p', { class: 'factors' }, factorText(n)),
    h('p', {}, verdictText(n, ALL_PRIMES)),
    renderChecks(n, PRIMES),
    h('details', {}, h('summary', {}, '上級の素数も調べる'),
      renderChecks(n, ADVANCED_PRIMES.filter((p) => !PRIMES.includes(p)))),
  ] : []));
  return valid;
}

/** 23〜97どうしの積。4桁までなら、2〜19で割れない合成数はこれで全部。 */
function renderProducts() {
  $('products').replaceChildren(...ADVANCED_PRIMES.map((p) => h('div', {},
    h('dt', {}, String(p)),
    h('dd', {}, ADVANCED_PRIMES.filter((q) => q >= p).map((q) => h('span', {},
      String(p * q), h('small', {}, `×${q}`)))))));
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
  const { digits, primes } = LEVELS[level];
  if (!digits.some((d) => book.digits[d].n)) return [];
  const title = (text) => `${LEVEL_TEXT[level].name}: ${text}`;
  return [
    statsSection(title('桁数ごと'), '桁数', digits.map((d) => [book.cleared[d] ? `${d}桁(クリア)` : `${d}桁`, book.digits[d]])),
    statsSection(title('「ある」の問題'), '見抜く素数', primes.map((p) => [String(p), book.yes[p]])),
    statsSection(title('「ない」の問題'), '種類', [['素数', book.no.prime], ['合成数', book.no.rough]]),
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
  if (!renderTip()) $('tips-number').focus();
});
$('answer-no').addEventListener('click', () => answer(false));
$('answer-yes').addEventListener('click', () => answer(true));
$('next').addEventListener('click', next);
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

renderTip();
renderProducts();
route();
