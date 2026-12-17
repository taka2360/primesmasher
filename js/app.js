import { SMALL_PRIMES, checkDivisibility, classify } from './math.js';
import { DRILL_PRIMES, generateDrillSet, generateJudgeSet, replaceQuestion } from './generator.js';
import {
  CLEAR_LIMIT, CLEAR_SCORE, DIGITS, LIMITS, createState, finishSet, isUnlocked,
  loadState, recordAnswer, rememberNumber, saveState,
} from './storage.js';

const NEXT_GUARD_MS = 300;
const READY_MS = 900;
const TABS = ['train', 'drill', 'tips', 'records'];
const VIEWS = [...TABS, 'play', 'result'];

const $ = (id) => document.getElementById(id);
const debugUnlock = new URLSearchParams(location.search).get('unlock') === '1';

// localStorage への参照自体が例外になる環境があるため、読み書きの時点まで触らない。
const storage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};
let state = loadState(storage);
let session = null;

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
  if (tab === 'train' || tab === 'drill') renderSetup();
  if (tab === 'records') renderRecords();
  show(tab);
}

/* ---------- 設定 ---------- */

function renderChoices(id, key, values, label, isDisabled = () => false) {
  $(id).replaceChildren(...values.map((value) => {
    const input = h('input', { type: 'radio', name: key, value });
    input.disabled = isDisabled(value);
    input.checked = state.settings[key] === value;
    input.addEventListener('change', () => {
      state.settings[key] = value;
      save();
    });
    return h('label', { class: 'choice' }, input, h('span', {}, label(value)));
  }));
}

function renderSetup() {
  const locked = (d) => !isUnlocked(state, d, debugUnlock);
  if (locked(state.settings.digits)) state.settings.digits = 4;
  if (locked(state.settings.drillDigits)) state.settings.drillDigits = 4;
  renderChoices('train-digits', 'digits', DIGITS, digitsLabel, locked);
  renderChoices('train-limit', 'limit', LIMITS, limitLabel);
  renderChoices('drill-prime', 'drillPrime', DRILL_PRIMES, String);
  renderChoices('drill-digits', 'drillDigits', [3, 4, 5], digitsLabel, locked);
  renderChoices('drill-limit', 'drillLimit', LIMITS, limitLabel);
  $('lock-hint').hidden = !locked(5);
}

/* ---------- 出題 ---------- */

function startSet(config, questions) {
  stopSession();
  session = {
    ...config, questions, index: 0, results: [], phase: 'ready',
    startedAt: 0, feedbackAt: 0, frame: 0, timeout: 0,
  };
  const drill = config.prime !== null;
  $('play-title').textContent = drill ? `${config.prime}で割れる?` : '19以下の素因数は?';
  $('answer-no').textContent = drill ? '割れない' : 'ない';
  $('answer-yes').textContent = drill ? '割れる' : 'ある';
  show('play');
  setPhase('ready');
  updateCount();
  showWord('用意');
  session.timeout = setTimeout(ask, READY_MS);
}

function startJudge() {
  const { digits, limit } = state.settings;
  startSet(
    { mode: 'judge', origin: 'judge', digits, limit, prime: null },
    generateJudgeSet({ digits, stats: state.yes, recent: state.recent[digits] }),
  );
}

function startDrill() {
  const { drillDigits: digits, drillLimit: limit, drillPrime: prime } = state.settings;
  startSet(
    { mode: 'drill', origin: 'drill', digits, limit, prime },
    generateDrillSet({ digits, prime, recent: state.recent[digits] }),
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
  if (current.mode !== 'retry') {
    rememberNumber(state, current.digits, n);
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
  const { mode, digits, prime } = session;
  session.results.push({ ...question, correct, ms });
  recordAnswer(state, { mode, digits, prime, n: question.n, correct, ms });
  save();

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
  if (session.phase === 'question' && session.mode !== 'retry') {
    const { index, questions, digits, prime } = session;
    questions[index] = replaceQuestion({
      question: questions[index], questions, digits, prime, recent: state.recent[digits],
    });
  }
  setPhase('paused');
  updateCount();
  showWord('一時停止中');
  $('next').textContent = '再開する';
}

/* ---------- 解説 ---------- */

function factorText(n) {
  const { factors, isPrime } = classify(n);
  return isPrime ? [`${n} `, h('small', {}, 'は素数')] : [`${n} = ${factors.join(' × ')}`];
}

function verdictText(n) {
  const c = classify(n);
  if (c.hasSmall) {
    const small = [...new Set(c.factors)].filter((p) => p <= 19);
    return `19以下の素因数は ${small.join(', ')} です。`;
  }
  return c.isPrime ? '19以下の素因数はありません。' : '19以下の素因数はありませんが、素数ではありません。';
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
  const c = classify(n);
  let primes = SMALL_PRIMES;
  if (session.prime !== null) primes = [session.prime];
  else if (c.hasSmall) primes = [c.smallest];

  let label = '× 不正解';
  if (correct) label = '○ 正解';
  else if (timedOut) label = '× 時間切れ';
  $('feedback').replaceChildren(
    h('p', { class: correct ? 'verdict ok' : 'verdict ng' },
      h('span', {}, label, ms === null ? null : h('span', { class: 'time' }, timeLabel(ms)))),
    h('p', { class: 'factors' }, factorText(n)),
    h('p', {}, verdictText(n)),
    renderChecks(n, primes),
  );
}

/* ---------- 結果 ---------- */

function clearMessage({ mode, digits, limit }, correct, outcome) {
  if (mode !== 'judge') return null;
  if (outcome.unlockedFive) return '4桁をクリアしました。5桁が使えるようになりました。';
  if (outcome.clear) return `${digits}桁をクリアしました。`;
  if (limit === CLEAR_LIMIT) return `クリアまで、あと${CLEAR_SCORE - correct}問です。`;
  return `${CLEAR_LIMIT}秒設定で${CLEAR_SCORE}問以上正解するとクリアです。`;
}

function showResult() {
  const { results, mode, digits, limit } = session;
  const total = results.length;
  const correct = results.filter((r) => r.correct).length;
  const misses = results.filter((r) => !r.correct);
  const times = results.filter((r) => r.ms !== null).map((r) => r.ms);
  const outcome = finishSet(state, { mode, digits, limit, total, correct });
  save();
  session.phase = 'done';
  session.misses = misses;

  const message = clearMessage(session, correct, outcome);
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
  const { origin, digits, limit, prime, misses } = session;
  startSet(
    { mode: 'retry', origin, digits, limit, prime },
    misses.map((r) => ({ n: r.n, answer: r.answer })),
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
    h('p', {}, verdictText(n)),
    renderChecks(n, SMALL_PRIMES),
  ] : []));
  return valid;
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
    box.replaceChildren(h('p', {}, 'すべての記録と5桁の解放を消します。元に戻せません。'), confirm, cancel);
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

function renderRecords() {
  const judged = DIGITS.some((d) => state.digits[d].n);
  const drilled = DRILL_PRIMES.some((p) => state.drill[p].n);
  if (!judged && !drilled) {
    $('records-body').replaceChildren(
      h('p', { class: 'empty' }, 'まだ記録がありません。1問答えると、ここに正解率と平均時間が出ます。'),
      h('p', {}, h('a', { href: '#train' }, '判定の練習をはじめる')),
    );
    return;
  }
  $('records-body').replaceChildren(
    h('p', { class: 'hint' }, '平均時間に時間切れは含みません。間違い直しは記録しません。'),
    statsSection('桁数ごと', '桁数', DIGITS.map((d) => [state.cleared[d] ? `${d}桁(クリア)` : `${d}桁`, state.digits[d]])),
    statsSection('「ある」の問題', '最小の素因数', SMALL_PRIMES.map((p) => [String(p), state.yes[p]])),
    statsSection('「ない」の問題', '種類', [['素数', state.no.prime], ['23以上の合成数', state.no.rough]]),
    statsSection('素数別の練習', '素数', DRILL_PRIMES.map((p) => [String(p), state.drill[p]])),
    renderReset(),
  );
}

/* ---------- イベント ---------- */

$('train-form').addEventListener('submit', (e) => {
  e.preventDefault();
  startJudge();
});
$('drill-form').addEventListener('submit', (e) => {
  e.preventDefault();
  startDrill();
});
$('tips-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!renderTip()) $('tips-number').focus();
});
$('answer-no').addEventListener('click', () => answer(false));
$('answer-yes').addEventListener('click', () => answer(true));
$('next').addEventListener('click', next);
$('quit').addEventListener('click', route);
$('back').addEventListener('click', route);
$('again').addEventListener('click', () => (session.origin === 'drill' ? startDrill() : startJudge()));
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
route();
