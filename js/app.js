import {
  choices, defaults, doors, extra, films, hashFor, layout, limits, normalize, prices, quote, specs
} from './config.js?v=2.3';
import { downloadCard, inquiryText } from './specCard.js?v=2.3';

const $ = id => document.getElementById(id);
const icons = {
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4"/>',
  menu: '<path d="M3 5h18M3 12h18M3 19h18"/>',
  light: '<path d="M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM9 20h6m-5 2h4M9 9l3 3 3-3m-3 3v5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  orbit: '<path d="M7 8C0 10 0 15 7 17s15 0 15-4c0-2-2-4-6-5m3-3-4 3 3 4"/><circle cx="10" cy="12" r="2"/>',
  tap: '<path d="M6 10a5 5 0 1 1 9-4m-7 8V6a2 2 0 0 1 4 0v5l5 1q4 1 3 5l-1 5H9l-6-8q0-3 3-2l2 2Z"/>',
  reset: '<path d="M4 4v6h6M4 10a8.5 8.5 0 1 1 .5 6"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  check: '<path d="m4 12 5 5L20 6"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;
for (const holder of document.querySelectorAll('[data-icon]')) {
  holder.outerHTML = icon(holder.dataset.icon);
}

let state = { ...defaults };
let route, stage, toastTimer, rulerTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600);
}

// Keep the controls mounted so dragging, typing and keyboard focus survive updates.
const dimensions = {};
const labels = { width: '總寬度', height: '總高度', shelves: '層板數' };
for (const [key, [min, max, step]] of Object.entries(limits)) {
  const label = labels[key], unit = key === 'shelves' ? '層' : 'cm';
  $('dimensions').insertAdjacentHTML('beforeend', `
    <div class="dim">
      <label for="${key}">${label}</label>
      <input type="range" id="${key}Range" aria-label="${label}" min="${min}" max="${max}" step="${step}">
      <div class="stepper">
        <button aria-label="減少${label}">${icon('minus')}</button>
        <input type="number" id="${key}" inputmode="numeric" step="${step}" aria-describedby="${key}Notice">
        <small>${unit}</small>
        <button aria-label="增加${label}">${icon('plus')}</button>
      </div>
    </div>
    <div class="notice" id="${key}Notice" role="status" hidden>此尺寸屬大型／特殊客製規格，歡迎前往<a href="#/inquiry">特殊客製詢問區</a>由專人為您評估報價。</div>`);
  const input = $(key), range = $(key + 'Range'), notice = $(key + 'Notice');
  const [minus, plus] = input.parentElement.querySelectorAll('button');
  function adjust(value) {
    notice.hidden = value >= min && value <= max;
    update({ [key]: value });
    if (key !== 'width') {
      clearTimeout(rulerTimer);
      $('ruler').classList.add('active');
      rulerTimer = setTimeout(() => $('ruler').classList.remove('active'), 2200);
    }
  }
  minus.onclick = () => adjust(state[key] - step);
  plus.onclick = () => adjust(state[key] + step);
  range.oninput = () => adjust(range.valueAsNumber);
  input.onchange = () => adjust(Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : state[key]);
  input.onkeydown = event => {
    if (event.key === 'Enter') input.blur();
    if (event.key === 'Escape') { input.value = state[key]; input.blur(); }
  };
  dimensions[key] = {
    notice,
    render(value) {
      input.value = range.value = value;
      range.style.setProperty('--pct', (value - min) * 100 / (max - min) + '%');
      range.setAttribute('aria-valuetext', value + ' ' + unit);
      minus.disabled = value <= min;
      plus.disabled = value >= max;
    }
  };
}
$('dimensions').insertAdjacentHTML('beforeend',
  '<div class="clearance">每層平均淨高約 <strong id="clearance"></strong> cm</div>');

const groups = [];
function options(id, key, items, costs = {}) {
  const group = $(id);
  groups.push({ group, key });
  for (const [value, label] of Object.entries(items)) {
    const button = document.createElement('button');
    button.dataset.value = value;
    button.textContent = key === 'temp' ? value + 'K ' + label : label;
    if (Object.hasOwn(costs, value)) {
      const price = document.createElement('small');
      price.textContent = extra(costs[value]);
      button.append(price);
    }
    group.append(button);
  }
  group.onclick = event => {
    const button = event.target.closest('button');
    if (button && !button.disabled) update({ [key]: button.dataset.value });
  };
}
options('rooms', 'room', choices.room);
options('references', 'ref', choices.ref);
options('temperature', 'temp', choices.temp);
options('tempPanel', 'temp', choices.temp);
options('door', 'door', { single: doors(limits.width[0]).single, ...doors(limits.width[1]) });
options('back', 'back', choices.back, { film: 0, mirror: prices.mirror });
options('lock', 'lock', choices.lock, { safety: prices.safety });
options('glass', 'glass', choices.glass, { standard: 0, laminated: prices.laminated });
options('support', 'support', choices.support, { pins: 0, steel: prices.steel });
options('films', 'film', Object.fromEntries(films.map(f => [f.id, f.name])));

for (const button of $('films').children) {
  const film = films.find(f => f.id === button.dataset.value);
  if (film.id === 'custom') {
    button.id = 'custom';
    button.setAttribute('aria-controls', 'customBox');
    continue;
  }
  button.className = 'swatch';
  const sample = document.createElement('span');
  sample.className = 'sample';
  sample.style.backgroundImage = `url("assets/pbr/${film.map ? film.map + '_albedo' : 'film_frosted_roughness'}.jpg")`;
  if (film.color) {
    sample.style.backgroundColor = film.color;
    sample.style.backgroundBlendMode = 'soft-light';
  }
  if (film.tag) {
    const badge = document.createElement('small');
    badge.textContent = film.tag;
    if (film.tag === '熱門') badge.className = 'hot';
    sample.append(badge);
  }
  sample.insertAdjacentHTML('beforeend', icon('check'));
  button.prepend(sample);
}

const fields = document.querySelectorAll('[data-field]');
let typingTimer;
for (const field of fields) {
  const key = field.dataset.field;
  if (field.type === 'checkbox') {
    field.onchange = () => update({ [key]: field.checked });
  } else {
    // Text does not alter the scene. Avoid redrawing and writing history on every keystroke.
    field.oninput = () => {
      state = normalize({ ...state, [key]: field.value });
      clearTimeout(typingTimer);
      typingTimer = setTimeout(syncLinks, 180);
    };
    field.onchange = syncLinks;
  }
}
for (const price of document.querySelectorAll('.price-strip')) price.textContent = extra(prices.strip);
$('lights').onclick = () => update({ lights: !state.lights });
$('upgrade').onclick = () => update({ glass: 'laminated', support: 'steel' });

function render() {
  const { clear, lamps } = layout(state);
  const available = doors(state.width);
  const overlay = state.door === 'overlay';
  const custom = state.film === 'custom';
  for (const [key, control] of Object.entries(dimensions)) control.render(state[key]);
  $('clearance').textContent = clear.toFixed(1);
  $('ruler').firstElementChild.textContent = '每層平均淨高約 ' + clear.toFixed(1) + ' cm';
  $('wide').hidden = state.width < 100 || (state.glass === 'laminated' && state.support === 'steel');
  $('tall').hidden = state.width > 60 || state.height < 210;
  $('single').hidden = !available.single;
  $('noLock').hidden = !overlay;
  $('lock').setAttribute('aria-disabled', overlay);
  $('customBox').hidden = !custom;
  $('custom').setAttribute('aria-expanded', custom);
  for (const { group, key } of groups) {
    for (const button of group.children) {
      const value = button.dataset.value;
      if (key === 'door') {
        button.hidden = !available[value];
        if (!button.hidden) button.textContent = available[value];
      }
      if (key === 'lock') button.disabled = overlay;
      button.setAttribute('aria-pressed', state[key] === value);
    }
  }
  for (const field of fields) {
    const value = state[field.dataset.field];
    if (field.type === 'checkbox') field.checked = value;
    else if (field.value !== value) field.value = value;
  }
  $('view').setAttribute('aria-pressed', state.open);
  $('lights').setAttribute('aria-pressed', state.lights);
  $('temp').textContent = state.temp + 'K';
  $('lampCount').textContent = '頂部崁燈 ' + lamps.length + ' 顆';
  $('lightSummary').textContent = lamps.length + ' 顆 · ' + state.temp + 'K' + (state.strip ? ' ＋ 燈條' : '');
  $('doorSummary').textContent = available[state.door].split('（')[0];
  $('filmSummary').textContent = custom ? '客製指定' : films.find(f => f.id === state.film).name;
  $('glassSummary').textContent = state.glass === 'standard' ? '一般強化' : '膠合強化';
  $('total').textContent = quote(state).total;
  if (route === 'inquiry') $('inquirySpecs').replaceChildren(table(specs(state)), priceTable());
  stage?.set(state);
}

function table(rows) {
  const list = document.createElement('dl');
  for (const [label, value] of rows) {
    const term = document.createElement('dt'), detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    list.append(term, detail);
  }
  return list;
}
function priceTable() {
  const { rows, total } = quote(state);
  return table([...rows, ['預估總計', total]]);
}
function showModal(title, ...content) {
  $('modalTitle').textContent = title;
  $('modalBody').replaceChildren(...content);
  $('modal').showModal();
}
$('quote').onclick = () => {
  const inquiry = document.createElement('a'), legal = document.createElement('a');
  inquiry.href = hashFor('inquiry', state);
  inquiry.className = 'primary';
  inquiry.textContent = '前往特殊客製詢問區';
  legal.href = hashFor('legal', state);
  legal.textContent = '查看購買須知';
  showModal('報價明細', priceTable(), '實際價格以正式報價為準。', legal, inquiry);
};
$('close').onclick = () => $('modal').close();
$('modal').onclick = event => {
  if (event.target !== $('modal')) return;
  const { left, top, right, bottom } = $('modal').getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    $('modal').close();
  }
};
async function copyText(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message);
  } catch {
    const box = document.createElement('textarea');
    box.readOnly = true;
    box.rows = 7;
    box.value = text;
    showModal('請手動複製', box);
    box.select();
  }
}
$('share').onclick = () => {
  const link = new URL(hashFor('configurator', state), location.href);
  copyText(link.href, '已複製配置連結');
};
$('copy').onclick = () => copyText(inquiryText(state, $('special').value), '已複製完整詢價單');

// Photo data and the inquiry draft stay local and are never serialized into the hash.
const upload = $('upload'), download = $('download');
upload.disabled = true;
let photoRequest = 0, loadingPhoto = false, exporting = false;
function syncDownload() {
  download.disabled = !stage || loadingPhoto || exporting;
}
async function setPhoto(file) {
  const request = ++photoRequest;
  if (!file) upload.value = '';
  $('clearPhoto').hidden = !file;
  if (!stage) return;
  loadingPhoto = true;
  syncDownload();
  try {
    await stage.photo(file);
  } catch {
    if (request !== photoRequest) return;
    toast('無法讀取色卡照片，請重新選擇圖片。');
    if (file) await setPhoto(null);
  } finally {
    if (request === photoRequest) {
      loadingPhoto = false;
      syncDownload();
    }
  }
}
upload.onchange = () => setPhoto(upload.files[0] || null);
$('clearPhoto').onclick = () => setPhoto(null);
download.onclick = async () => {
  exporting = true;
  syncDownload();
  try {
    await downloadCard(state, stage);
  } catch {
    toast('圖卡製作失敗，請稍後再試。');
  } finally {
    exporting = false;
    syncDownload();
  }
};

function menu(open) {
  $('nav').classList.toggle('visible', open);
  $('menu').setAttribute('aria-expanded', open);
}
function lightBox(open) {
  $('lightBox').hidden = !open;
  $('lightOptions').setAttribute('aria-expanded', open);
}
$('menu').onclick = () => menu(!$('nav').classList.contains('visible'));
$('lightOptions').onclick = () => lightBox($('lightBox').hidden);
$('collapse').onclick = () => {
  const compact = $('stage').classList.toggle('compact');
  $('collapse').setAttribute('aria-expanded', !compact);
  $('collapse').setAttribute('aria-label', compact ? '展開預覽' : '收合預覽');
};

const tips = {
  craft: '基礎款採用 9 cm 鏤空上座，圍框內側和燈具底板保留原木紋。從上方可看到散熱鰭片、彈簧扣和配線，平視時由圍框遮住。',
  glass: '一般強化玻璃適合日常公仔和模型。\n加厚膠合強化玻璃承重較高，破裂時碎片會黏在中間膠膜上，減少掉落傷及下方收藏品的風險。',
  support: '玻璃層板粒（止滑層板托粒）以金屬托粒搭配止滑矽膠套固定層板。\n白鐵承重柱＋吸盤卡扣用嵌入立柱的金屬柱支撐玻璃，適合較重的收藏品。'
};
const tooltip = $('tooltip');
let tipOwner;
function hideTip() {
  tipOwner?.removeAttribute('aria-describedby');
  tipOwner = null;
  tooltip.hidden = true;
}
function showTip(button) {
  hideTip();
  tipOwner = button;
  button.setAttribute('aria-describedby', 'tooltip');
  tooltip.textContent = tips[button.dataset.tip];
  tooltip.hidden = false;
  const rect = button.getBoundingClientRect();
  const left = Math.min(rect.left - tooltip.offsetWidth / 2, innerWidth - tooltip.offsetWidth - 10);
  const above = rect.top - tooltip.offsetHeight - 10;
  tooltip.style.left = Math.max(10, left) + 'px';
  tooltip.style.top = (above >= 10 ? above : rect.bottom + 10) + 'px';
}
for (const button of document.querySelectorAll('[data-tip]')) {
  button.onclick = () => showTip(button);
  button.onfocus = () => showTip(button);
  button.onblur = hideTip;
  button.onpointerenter = event => { if (event.pointerType === 'mouse') showTip(button); };
  button.onpointerleave = event => { if (event.pointerType === 'mouse') hideTip(); };
}
window.addEventListener('scroll', hideTip, true);
window.addEventListener('resize', hideTip);
document.addEventListener('click', event => {
  if (!event.target.closest('#menu')) menu(false);
  if (!event.target.closest('.lightbar')) lightBox(false);
  if (!event.target.closest('[data-tip]')) hideTip();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  hideTip();
  if (!$('lightBox').hidden) { lightBox(false); $('lightOptions').focus(); }
  if ($('nav').classList.contains('visible')) { menu(false); $('menu').focus(); }
});

const pages = [...document.querySelectorAll('main')];
const links = [...document.querySelectorAll('a[href^="#/"]')];
for (const link of links) link.dataset.route = link.hash.slice(2);
function syncLinks() {
  clearTimeout(typingTimer);
  const hashes = new Map(pages.map(page => [page.id, hashFor(page.id, state)]));
  for (const link of links) link.hash = hashes.get(link.dataset.route);
  const hash = hashes.get(route);
  if (location.hash !== hash) history.replaceState(null, '', hash);
}
function update(patch) {
  state = normalize({ ...state, ...patch });
  render();
  syncLinks();
}
function clearNotices() {
  for (const control of Object.values(dimensions)) control.notice.hidden = true;
  $('ruler').classList.remove('active');
}
$('reset').onclick = () => {
  clearNotices();
  setPhoto(null);
  update(defaults);
  toast('已重設展示櫃配置');
};
function navigate() {
  const [path, query] = location.hash.split('?');
  const page = pages.find(p => '#/' + p.id === path) || $('configurator');
  route = page.id;
  state = normalize(Object.fromEntries(new URLSearchParams(query)));
  $('modal').close();
  menu(false);
  lightBox(false);
  hideTip();
  clearNotices();
  for (const main of pages) main.hidden = main !== page;
  for (const link of $('nav').children) {
    if (link.dataset.route === route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.title = page.querySelector('h1').textContent + '｜良和展示櫃';
  window.scrollTo(0, 0);
  render();
  syncLinks();
  if (route === 'configurator') startStage();
}

// Delay loading Three.js on direct visits to text pages. Keep configuration usable offline.
let started = false;
async function startStage() {
  if (started) return;
  started = true;
  try {
    const { createStage } = await import('./cabinet3d.js?v=2.3');
    stage = await createStage($('view'), state, () => update({ open: !state.open }));
    stage.set(state); // Apply edits made while the GLB assets were loading.
    $('status').hidden = true;
    upload.disabled = false;
    syncDownload();
  } catch (error) {
    console.error('3D 預覽載入失敗', error);
    stage = null;
    $('status').textContent = '無法載入 3D 預覽。請確認網路與 WebGL 支援，或繼續配置並複製詢價單。';
    $('view').tabIndex = -1;
    $('view').setAttribute('aria-disabled', 'true');
    document.querySelector('.guide').hidden = true;
    syncDownload();
  }
}
window.addEventListener('hashchange', navigate);
navigate();
