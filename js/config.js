export const styles = [{ id: 'base', label: '基礎款' }];
export const limits = { width: [50, 120, 10], height: [90, 240, 10], shelves: [1, 8, 1] };
export const frame = { depth: 40, base: 15, feet: 1.2, canopy: 9, post: 3.5, postDepth: 7 };
export const films = [
  { id: 'classic', key: 'concrete-classic', name: '經典清水模', map: 'film_concrete', tag: '熱門' },
  { id: 'matte-black', name: '霧面黑', color: '#242425', tag: '常用' },
  { id: 'matte-white', name: '霧面白', color: '#faf9f5', tag: '常用' },
  { id: 'marble-cloud-white', name: '雲白大理石', map: 'film_marble_white', tag: '常用' },
  { id: 'wood-oak', name: '原木橡木', map: 'film_oak' },
  { id: 'wood-walnut', name: '深胡桃木', map: 'film_walnut' },
  { id: 'custom', name: '其他波音軟片（客製指定）' }
];
export const choices = {
  glass: { standard: '一般強化玻璃', laminated: '加厚膠合強化玻璃' },
  support: { pins: '玻璃層板粒（止滑層板托粒）', steel: '白鐵承重柱＋吸盤卡扣' },
  back: { film: '同外觀波音軟片木板', mirror: '鏡面背板（鏡子）' },
  lock: { none: '不加裝門鎖', safety: '加裝安全門鎖' },
  temp: { 4500: '自然光', 6000: '冷白光' },
  room: { living: '客廳實景', bedroom: '房間書桌', minimal: '極簡白牆' },
  ref: { none: '無', figure_1_6: '1/6 公仔', statue_1_4: '1/4 GK 雕像' }
};
export const doors = width => width <= 70
  ? { single: '單開門（內嵌·右開）', overlay: '外蓋門（單開·右側 2 顆柱內鉸鏈）' }
  : { double: '對開門（內嵌）', sliding: '推拉門（下軌 H 鋼）', overlay: '外蓋門（雙開·4 顆柱內鉸鏈）' };

export const defaults = {
  style: 'base', width: 90, height: 180, shelves: 4, glass: 'standard', support: 'pins',
  door: 'double', back: 'film', lock: 'none', film: 'classic', custom: '', swatch: false,
  lights: true, strip: false, temp: '4500', room: 'living', ref: 'none', open: false, notes: ''
};

export function normalize(input) {
  const s = { ...defaults };
  for (const [key, fallback] of Object.entries(s)) {
    const value = input[key];
    if (value == null || value === '') continue;
    if (Object.hasOwn(limits, key)) {
      const [min, max, step] = limits[key];
      if (Number.isFinite(+value)) s[key] = Math.min(max, Math.max(min, Math.round(+value / step) * step));
    } else if (typeof fallback === 'boolean') s[key] = value === true || value === '1' || value === 'true';
    else if (key === 'notes' || key === 'custom') s[key] = String(value).slice(0, key === 'notes' ? 400 : 100);
    else if (key === 'film' && films.some(f => f.id === value)) s.film = value;
    else if (key === 'style' && styles.some(f => f.id === value)) s.style = value;
    else if (key === 'door' || (choices[key] && Object.hasOwn(choices[key], value))) s[key] = String(value);
  }
  const available = doors(s.width);
  if (!Object.hasOwn(available, s.door)) s.door = Object.keys(available)[0];
  if (s.door === 'overlay') s.lock = 'none';
  return s;
}

export function hashFor(route, state) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(state)) {
    if (value !== defaults[key]) query.set(key, typeof value === 'boolean' ? Number(value) : value);
  }
  return '#/' + route + (query.size ? '?' + query : '');
}

export function layout(s) {
  const bottom = frame.feet + frame.base;
  const top = s.height - frame.canopy;
  const thickness = s.glass === 'standard' ? 0.6 : 1;
  const clear = (top - bottom - thickness * s.shelves) / (s.shelves + 1);
  const count = s.width === 120 ? 4 : s.width >= 100 ? 3 : 2;
  const lamps = Array.from({ length: count }, (_, i) => (s.width - 30) * (i / (count - 1) - 0.5));
  return { bottom, top, clear, thickness, lamps, pitch: clear + thickness };
}

export const prices = {
  body: null, laminated: null, steel: 2000, mirror: null, safety: null,
  strip: 2500, shipping: null
};
export const money = value => 'NT$ ' + (value == null ? '??' : value.toLocaleString('en-US'));
export const extra = value => value === 0 ? '內含' : '+ ' + money(value);

export function quote(s, rates = prices) {
  const rows = [
    ['展示櫃主體', rates.body],
    [choices.glass[s.glass], s.glass === 'laminated' ? rates.laminated : 0],
    [choices.support[s.support], s.support === 'steel' ? rates.steel : 0],
    [choices.back[s.back], s.back === 'mirror' ? rates.mirror : 0]
  ];
  if (s.lock === 'safety' && s.door !== 'overlay') rows.push(['安全門鎖', rates.safety]);
  if (s.strip) rows.push(['45° LED 燈條（左右一組）', rates.strip]);
  rows.push(['地區與樓層搬運運費', rates.shipping]);
  const total = rows.every(([, price]) => Number.isFinite(price))
    ? rows.reduce((sum, [, price]) => sum + price, 0) : null;
  return {
    rows: rows.map(([label, price], i) => [label, i && i < rows.length - 1 ? extra(price) : money(price)]),
    total: money(total)
  };
}

export function specs(s) {
  const { clear, thickness, lamps } = layout(s);
  const rows = [
    ['櫃型', styles.find(f => f.id === s.style).label],
    ['尺寸', '寬 ' + s.width + ' cm × 高 ' + s.height + ' cm'],
    ['層板', s.shelves + ' 層，平均淨高約 ' + clear.toFixed(1) + ' cm'],
    ['玻璃', choices.glass[s.glass] + '（' + thickness.toFixed(1) + ' cm）'],
    ['支撐', choices.support[s.support]],
    ['門片', doors(s.width)[s.door]], ['背板', choices.back[s.back]], ['門鎖', choices.lock[s.lock]],
    ['外觀貼皮', films.find(f => f.id === s.film).name]
  ];
  if (s.film === 'custom') {
    rows.push(['色號／風格', s.custom.trim() || '待確認'], ['實體色卡', s.swatch ? '請提供色卡核對' : '未要求']);
  }
  rows.push(['頂部崁燈', lamps.length + ' 顆，' + s.temp + 'K ' + choices.temp[s.temp]],
    ['45° LED 燈條', s.strip ? '加裝一組' : '不加裝'], ['備註', s.notes.trim() || '無']);
  return rows;
}
