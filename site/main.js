// 图版：选中一个概念，图、索引、坐标和词条一起变。没有脚本时，链接直接打开演示页。
const plate = document.querySelector('.plate');
function select(key) {
  let at;
  for (const e of plate.querySelectorAll('[data-entry]')) {
    e.hidden = e.dataset.entry !== key;
    if (!e.hidden) at = e.dataset.at;
  }
  for (const a of plate.querySelectorAll('svg a, .index a')) {
    if (a.dataset.key === key) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
  for (const s of plate.querySelectorAll('[data-col], [data-row]')) s.classList.toggle('on', at.includes(s.dataset.col ?? s.dataset.row));
}
plate.addEventListener('click', e => {
  const link = e.target.closest('[data-key]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const inEntry = link.closest('.entries');
  select(link.dataset.key);
  if (inEntry) plate.querySelector('.index [aria-current]').focus({ preventScroll: true }); // 点的链接随旧词条一起藏了，焦点别丢
});
select(plate.querySelector('[data-entry]:not([hidden])').dataset.entry);

const zh = document.documentElement.lang.startsWith('zh'), timers = new WeakMap();
document.addEventListener('click', async e => {
  const button = e.target.closest('[data-copy]');
  if (!button) return;
  const tip = button.previousElementSibling;
  let text = zh ? '已复制' : 'Copied';
  try { await navigator.clipboard.writeText(document.getElementById(button.dataset.copy).innerText.trim()); } catch { text = zh ? '复制失败' : 'Copy failed'; }
  clearTimeout(timers.get(button));
  tip.textContent = '';
  requestAnimationFrame(() => { tip.textContent = text; });
  timers.set(button, setTimeout(() => { tip.textContent = ''; }, 2000));
});
