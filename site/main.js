// 产品演示：选中一个概念，聚光、索引和词条一起变。没有脚本时，链接直接打开演示页。
const zh = document.documentElement.lang.startsWith('zh'), still = matchMedia('(prefers-reduced-motion: reduce)');
const plate = document.querySelector('.plate'), sheet = plate.querySelector('.sheet'), focus = plate.querySelector('.focus');
const cursor = plate.querySelector('.cursor'), entries = plate.querySelector('.entries');
const all = [...entries.querySelectorAll('[data-entry]')];
const spot = entry => entry.dataset.spot.split(' ').map(Number); // 左、上、宽、高，都是占图的百分比

function select(key) {
  const entry = all.find(e => e.dataset.entry === key);
  for (const e of all) e.hidden = e !== entry;
  entries.scrollTop = 0;
  const [x, y, w, h] = spot(entry);
  Object.assign(focus.style, { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` });
  for (const a of plate.querySelectorAll('.index a')) {
    if (a.dataset.key === key) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
  aim();
}

// 图比框大：整张图上下平移，让选中处停在中间。窄屏时图也比框宽，横向用滚动，手指还能自己划
function aim() {
  const map = focus.parentElement, [x, y, w, h] = spot(all.find(e => !e.hidden)), height = map.offsetHeight;
  const down = Math.max(0, Math.min((y + h / 2) / 100 * height - sheet.clientHeight / 2, height - sheet.clientHeight));
  map.style.translate = `0 ${-down}px`;
  sheet.scrollTop = 0;
  if (sheet.scrollWidth > sheet.clientWidth) sheet.scrollTo({ left: (x + w / 2) / 100 * map.clientWidth - sheet.clientWidth / 2, behavior: still.matches ? 'auto' : 'smooth' });
}
addEventListener('resize', aim);
// 键盘走到画面外的框上时，画面跟过去
focus.parentElement.addEventListener('focusin', e => {
  const a = e.target.closest('a[aria-label]');
  if (a?.matches(':focus-visible')) select(a.getAttribute('aria-label'));
});

// 自动演示：光标移过去、点一下、词条换掉。用户一动手就停
const tour = [...all.keys()].map(i => all[(i + 1) % all.length].dataset.entry);
const play = plate.querySelector('.play');
let playing = !still.matches, seen = false, reading = false, step = 0, timers = [];
const later = (ms, run) => timers.push(setTimeout(run, ms));
function halt() {
  timers.forEach(clearTimeout);
  timers = [];
  cursor.classList.remove('on', 'press');
}
function next() {
  const key = tour[step++ % tour.length], [x, y, w, h] = spot(all.find(e => e.dataset.entry === key));
  const left = `${x + w / 2}%`, top = `${y + h / 2}%`;
  cursor.classList.add('on');
  Object.assign(cursor.style, { left, top });
  later(750, () => {
    cursor.classList.add('press');
    const ripple = Object.assign(document.createElement('span'), { className: 'ripple' });
    Object.assign(ripple.style, { left, top });
    ripple.addEventListener('animationend', () => ripple.remove());
    cursor.before(ripple);
    select(key);
    later(150, () => cursor.classList.remove('press'));
  });
  later(3400, next);
}
function sync() {
  halt();
  const run = playing && seen && !reading && !document.hidden;
  play.classList.toggle('on', playing);
  play.textContent = playing ? (zh ? '暂停演示' : 'Pause') : (zh ? '播放演示' : 'Play');
  entries.setAttribute('aria-live', playing ? 'off' : 'polite'); // 自动播放时不让读屏一直念
  if (run) later(900, next);
}
const stop = () => { if (playing) { playing = false; sync(); } };

play.hidden = still.matches;
play.addEventListener('click', () => { playing = !playing; sync(); });
document.addEventListener('visibilitychange', sync);
const screen = plate.querySelector('.screen'); // 鼠标停在上面多半是在读，先等着；移开再接着演
for (const [type, value] of [['pointerenter', true], ['pointerleave', false]]) screen.addEventListener(type, e => { if (e.pointerType === 'mouse') { reading = value; sync(); } });
new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }, { threshold: 0.35 }).observe(sheet);
for (const type of ['pointerdown', 'keydown', 'wheel']) plate.querySelector('.window').addEventListener(type, e => { if (!play.contains(e.target) && (type !== 'wheel' || entries.contains(e.target))) stop(); }, { passive: true });

plate.addEventListener('click', e => {
  const link = e.target.closest('[data-key]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  stop();
  const inEntry = link.closest('.entries');
  select(link.dataset.key);
  if (inEntry) plate.querySelector('.index [aria-current]').focus({ preventScroll: true }); // 点的链接随旧词条一起藏了，焦点别丢
});

select(all[0].dataset.entry);
requestAnimationFrame(() => requestAnimationFrame(() => focus.classList.add('ready'))); // 首次定位不要从角落飞过来

// 从 YAML 长成图：滚到第几行，图就画到第几行。往回滚会擦掉，状态只由滚动位置决定
const growing = document.querySelector('.grow'), roomy = matchMedia('(min-width: 981px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)');
const lines = [...growing.querySelectorAll('.line')], strokes = [...growing.querySelectorAll('[data-s]')];
let shown = -1, queued = false;
function draw() {
  queued = false;
  if (!roomy.matches) return;
  const step = Math.max(-1, Math.min(lines.length - 1, Math.floor((innerHeight * 0.45 - growing.getBoundingClientRect().top) / 38)));
  if (step === shown) return;
  shown = step;
  lines.forEach((l, i) => { l.classList.toggle('on', i <= step); l.classList.toggle('now', i === step && step < lines.length - 1); });
  for (const s of strokes) s.classList.toggle('on', s.dataset.s <= step && !(s.dataset.until <= step));
  for (const code of growing.querySelectorAll('code')) { // 窗口矮、代码放不下时，跟着当前行往上走
    const now = [...code.children].findLast(l => l.classList.contains('on')), pre = code.parentElement;
    const room = pre.clientHeight - 28, over = code.offsetHeight - room;
    code.style.translate = `0 ${-Math.max(0, Math.min(over, now ? now.offsetTop - code.offsetTop - room * 0.6 : 0))}px`;
  }
}
const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
function fit() {
  growing.classList.toggle('live', roomy.matches);
  shown = -2;
  for (const code of growing.querySelectorAll('code')) code.style.translate = '';
  draw();
}
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', fit);
roomy.addEventListener('change', fit);
fit();

// 各节滚到时出现一次
document.documentElement.classList.add('js');
const reveal = new IntersectionObserver(found => {
  for (const e of found) if (e.isIntersecting || e.boundingClientRect.top < 0) { e.target.classList.add('in'); reveal.unobserve(e.target); }
}, { rootMargin: '0px 0px -15% 0px' });
for (const s of document.querySelectorAll('[data-reveal]')) reveal.observe(s);
for (const card of document.querySelectorAll('.card')) card.addEventListener('pointermove', e => {
  const box = card.getBoundingClientRect();
  card.style.setProperty('--x', `${e.clientX - box.left}px`);
  card.style.setProperty('--y', `${e.clientY - box.top}px`);
});

document.addEventListener('touchstart', () => {}, { passive: true }); // iPhone 上的 Safari 要有这个监听，:active 才生效

const timer = new WeakMap();
document.addEventListener('click', async e => {
  const button = e.target.closest('[data-copy]');
  if (!button) return;
  const tip = button.previousElementSibling;
  let text = zh ? '已复制' : 'Copied';
  try { await navigator.clipboard.writeText(document.getElementById(button.dataset.copy).innerText.trim()); } catch { text = zh ? '复制失败' : 'Copy failed'; }
  clearTimeout(timer.get(button));
  tip.textContent = '';
  requestAnimationFrame(() => { tip.textContent = text; });
  timer.set(button, setTimeout(() => { tip.textContent = ''; }, 2000));
});
