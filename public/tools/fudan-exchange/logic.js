'use strict';
// 純計算，不碰畫面
const DAY = 864e5, W0 = Date.parse('2027-02-14T00:00+08:00');
const at = s => Date.parse((s.length === 10 ? s + 'T23:59' : s) + ':00+08:00');
const p2 = n => String(n).padStart(2, '0');
const local = ms => { const d = new Date(ms + 8 * 36e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay(), h: d.getUTCHours(), i: d.getUTCMinutes() }; };
const iso = ms => { const l = local(ms); return `${l.y}-${p2(l.m)}-${p2(l.d)}`; };
const dayNo = ms => Math.floor((ms + 8 * 36e5) / DAY);
const daysTo = (ms, now) => dayNo(ms) - dayNo(now);
const weekOf = ms => Math.floor((ms - W0) / (7 * DAY));            // 復旦校曆：週日起算，2/14 為第 0 週
const WD = '日一二三四五六';
const md = ms => { const l = local(ms); return `${l.m}/${l.d}`; };
const mdw = ms => { const l = local(ms); return `${l.m}/${l.d}（${WD[l.w]}）`; };

// 上課時段 [星期1-7, 起節, 訖節, 週次位元遮罩]
const clash = (a, b) => a.s.some(x => b.s.some(y => x[0] === y[0] && x[1] <= y[2] && y[1] <= x[2] && (x[3] & y[3])));
const mins = t => { const [h, m] = t.split(':'); return h * 60 + +m; };
function examClash(a, b) {
  if (!a.e || !b.e || a.e[0] !== 'E' || b.e[0] !== 'E' || a.e[1] !== b.e[1] || a.old || b.old) return false;
  const [as, ae] = a.e[2].split('-').map(mins), [bs, be] = b.e[2].split('-').map(mins);
  return as < be && bs < ae;
}
function weeksText(m) {
  const a = []; for (let i = 0; i < 31; i++) if (m & (1 << i)) a.push(i);
  if (!a.length) return '';
  if (a.length > 2 && a.every((x, i) => !i || x - a[i - 1] === 2)) return `${a[0]}–${a[a.length - 1]} 週（${a[0] % 2 ? '單' : '雙'}）`;
  const r = []; for (const x of a) { const l = r[r.length - 1]; l && x === l[1] + 1 ? l[1] = x : r.push([x, x]); }
  return r.map(([x, y]) => x === y ? x : `${x}–${y}`).join('、') + ' 週';
}
const timeText = s => `週${'一二三四五六日'[s[0] - 1]} ${s[1] === s[2] ? s[1] : s[1] + '–' + s[2]} 節`;
const spanText = s => PERIODS[s[1] - 1].split('-')[0] + '–' + PERIODS[s[2] - 1].split('-')[1];
// 同一天重疊的課分成並排的欄
function lanes(blocks) {
  const out = []; let group = [], end = 0;
  const flush = () => { const n = Math.max(0, ...group.map(b => b.lane + 1)); group.forEach(b => b.of = n); group = []; };
  for (const b of [...blocks].sort((x, y) => x.a - y.a || x.z - y.z)) {
    if (group.length && b.a > end) { flush(); end = 0; }
    let l = 0; while (group.some(g => g.lane === l && g.z >= b.a)) l++;
    b.lane = l; group.push(b); end = Math.max(end, b.z); out.push(b);
  }
  flush(); return out;
}
function decodeCourses(j) {
  const map = {}; for (let i = 0; i < j.t2s.length; i += 2) map[j.t2s[i]] = j.t2s[i + 1];
  const simp = s => [...s].map(c => map[c] || c).join('').toLowerCase();
  const list = j.rows.map(r => { const [id, n, cr, t, s, c, cap, e, et, d, k, f] = r; return { id, n, cr, t, s, c, cap, e: e || null, et, d: j.deps[d], k: j.kinds[k], grp: f & 1, old: f & 2, q: (id + n + t).toLowerCase() }; });
  return { list, by: new Map(list.map(c => [c.id, c])), simp, deps: j.deps, kinds: j.kinds };
}
if (typeof module !== 'undefined') module.exports = { at, weekOf, daysTo, clash, examClash, weeksText, lanes, decodeCourses };
