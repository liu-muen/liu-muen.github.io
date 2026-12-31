'use strict';
const KEY = 'fudan-exchange-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 測試用：網址加 ?now=2027-03-03T09:00 可假裝成那個時間
const fake = new URLSearchParams(location.search).get('now');
const now = () => fake && !isNaN(at(fake)) ? at(fake) : Date.now();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const blank = () => ({ done: {}, custom: [], picks: {}, exp: [], rate: 5, rateOn: '', budget: 0, priv: [], pack: [], ev: [], plan: [], fly: '', dep: '', diary: [], meet: '', diaryUrl: '' });
const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
const arr = x => Array.isArray(x) ? x.filter(i => i && typeof i === 'object') : [];
const DMAX = 20000; // 一篇日記的字數上限
const web = v => { try { const u = new URL(String(v ?? '').trim()); return u.protocol === 'https:' ? u.href.slice(0, 500) : ''; } catch { return ''; } };
// 匯入的檔案不能信任，逐欄檢查型別
function clean(j) {
  j = obj(j); const s = blank(), str = (v, n = 500) => String(v ?? '').slice(0, n), date = v => /^\d{4}-\d\d-\d\d$/.test(v) ? v : '';
  for (const k in obj(j.done)) if (j.done[k]) s.done[k] = 1;
  s.custom = arr(j.custom).map(c => ({ id: str(c.id, 40) || uid(), t: str(c.t), due: date(c.due), n: str(c.n), g: GROUPS[c.g] ? +c.g : 0 }));
  for (const k in obj(j.picks)) { const p = obj(j.picks[k]); s.picks[k] = { st: p.st === 'want' ? 'want' : 'pick', room: str(p.room, 60), note: str(p.note) }; }
  s.exp = arr(j.exp).filter(e => +e.a > 0 && +e.cny > 0 && date(e.d)).map(e => ({ id: str(e.id, 40) || uid(), a: +e.a, cur: e.cur === 'TWD' ? 'TWD' : 'CNY', cny: +e.cny, twd: +e.twd || +e.cny * 5, cat: CATS.includes(e.cat) ? e.cat : '其他', pay: PAYS.includes(e.pay) ? e.pay : PAYS[0], note: str(e.note), d: e.d }));
  if (+j.rate > 0) s.rate = +j.rate; s.rateOn = date(j.rateOn); s.budget = Math.max(0, +j.budget || 0);
  s.pack = arr(j.pack).map(p => ({ id: str(p.id, 40) || uid(), t: str(p.t, 80), c: PACK[p.c] ? +p.c : 0 }));
  s.priv = arr(j.priv).map(p => ({ k: str(p.k, 60), v: str(p.v) }));
  const when = v => /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? v : '';
  s.ev = arr(j.ev).filter(e => when(e.d)).map(e => ({ d: e.d, end: when(e.end), t: str(e.t, 80), s: str(e.s), k: ['go', 'due', 'course', 'day', 'exam'].includes(e.k) ? e.k : 'go' }));
  s.plan = (Array.isArray(j.plan) ? j.plan : []).map(x => str(x, 20)); s.fly = when(j.fly); s.dep = str(j.dep, 40);
  s.diary = arr(j.diary).filter(e => +e.ts > 0 && str(e.x, DMAX).trim()).map(e => ({ id: str(e.id, 40) || uid(), ts: +e.ts, x: str(e.x, DMAX), ok: e.ok ? 1 : 0 }));
  s.meet = date(j.meet); s.diaryUrl = web(j.diaryUrl);
  return s;
}
let S; try { S = clean(JSON.parse(localStorage.getItem(KEY))); } catch { S = blank(); }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch { toast('存不進去，手機空間可能滿了'); return false; } }

let C = null, courseErr = false, offline = false;
const standalone = navigator.standalone || matchMedia('(display-mode:standalone)').matches;
const U = { tab: 'today', sub: 'week', list: 'todo', week: null, q: '', dep: '', kind: '', day: '', free: false, plan: false, more: 40, month: null, showPast: false, wq: '' };

const I = {
  today: '<path d="M6 4v16M6 5h11l-2.5 3.5L17 12H6"/>', todo: '<path d="M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M12 6.5h8M12 13.5h8M12 20h8M4.5 20h3"/>',
  course: '<rect x="3.5" y="4.5" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M9 9.5v11M15 9.5v11"/>', money: '<circle cx="12" cy="12" r="9"/><path d="M8.5 7l3.5 5 3.5-5M12 12v5.5M9 13h6"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15.5c.6-1.800 4.400-1.800 5 0M9.500 11.500a1.600 1.600 0 100-3.200 1.600 1.600 0 000 3.200M15 10h3M15 14h3"/>'
};
const TABS = [['today', '今天'], ['todo', '待辦'], ['course', '課表'], ['money', '記帳'], ['card', '隨身']];
const CHECK = '<i><svg viewBox="0 0 16 16"><path d="M3 8.500l3.300 3.300L13 5"/></svg></i>';

/* ---------- 共用 ---------- */
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2200); }
const chip = (act, v, label, on) => `<button type="button" class="chip" data-act="${act}" data-v="${esc(v)}" aria-pressed="${!!on}">${esc(label)}</button>`;
const opts = (list, cur, first) => (first ? `<option value="">${first}</option>` : '') + list.map(x => `<option${x === cur ? ' selected' : ''}>${esc(x)}</option>`).join('');
function sheet(html, big) { const d = $('#sheet'); d.className = big ? 'big' : ''; d.innerHTML = `<div class="in">${html}</div>`; if (!d.open) d.showModal(); d.scrollTop = 0; }
const closeSheet = () => $('#sheet').open && $('#sheet').close();
const inDays = n => n === 0 ? '今天' : n === 1 ? '明天' : n > 0 ? `${n} 天後` : `${-n} 天前`;
const yuan = n => '¥' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const nt = n => 'NT$' + Math.round(n).toLocaleString('en-US');
const picked = st => C ? Object.keys(S.picks).filter(k => !st || S.picks[k].st === st).map(k => C.by.get(k)).filter(Boolean) : [];

const priv = k => S.priv.find(p => p.k === k)?.v;
function flightCard() {
  const f = FLIGHT, hm = s => s.slice(11), extra = ['訂位代號', '座位'].filter(priv);
  return `<div class="card flight"><div class="row"><b class="grow">${f.by} ${f.no}</b><span class="sub">${mdw(at(f.dep))}</span></div>
  <div class="leg"><div><b>${f.from[0]}</b><span>${hm(f.dep)}</span><p class="sub">${f.from[1]}<br>${f.from[2]}</p></div><div class="via"><i></i><p class="sub">${f.dur}</p></div><div><b>${f.to[0]}</b><span>${hm(f.arr)}</span><p class="sub">${f.to[1]}<br>${f.to[2]}</p></div></div>
  <p class="sub">${f.bag}${extra.map(k => `　${k} ${esc(priv(k))}`).join('')}<br>建議 13:00 前到桃園機場。行李規定出發前再跟國航確認一次。</p></div>`;
}

/* ---------- 今天 ---------- */
function events() {
  const ex = picked('pick').filter(c => c.e && !c.old).map(c => ({ d: `2027-${c.e[1]}T${(c.e[2] || '23:59').slice(0, 5)}`, t: `${c.n} ${c.e[0] === 'E' ? '考試' : '期末繳交'}`, s: `${c.et}，${c.e[2]}`, k: 'exam', zh: 1 }));
  return [...EVENTS, ...S.ev.filter(e => !EVENTS.some(x => x.d === e.d && x.t === e.t)), ...ex].map(e => ({ ...e, ms: at(e.d), to: at(e.end || e.d) })).sort((a, b) => a.ms - b.ms);
}
const allTodos = () => [...TODOS, ...S.custom.filter(c => !TODOS.some(t => t.id === c.id)).map(c => ({ ...c, mine: 1 }))];
function todoRow(t) {
  const n = t.due ? daysTo(at(t.due), now()) : null, dn = S.done[t.id];
  const tag = dn || n === null ? '' : n < 0 ? `<span class="tag late">過期 ${-n} 天</span>` : `<span class="tag ${n <= 7 ? 'soon' : ''}">${n <= 7 ? inDays(n) : md(at(t.due)) + ' 前'}</span>`;
  return `<li class="todo ${dn ? 'done' : ''}"><button class="box" role="checkbox" aria-checked="${!!dn}" aria-label="${esc(t.t)}" data-act="done" data-v="${esc(t.id)}">${CHECK}</button>
  <div class="grow"${t.mine ? ` data-act="editTodo" data-v="${esc(t.id)}"` : ''}><b>${esc(t.t)}</b>${t.n ? `<p class="note">${esc(t.n)}</p>` : ''}</div>${tag}</li>`;
}
function classesOn(ms) {
  const w = weekOf(ms), day = local(ms).w || 7;
  return picked('pick').flatMap(c => c.s.filter(s => s[0] === day && s[3] & (1 << w)).map(s => ({ c, s }))).sort((a, b) => a.s[1] - b.s[1]);
}
function vToday() {
  const n = now(), ev = events(), next = ev.find(e => e.ms > n), fly = at(S.fly || FLIGHT.dep), end = at('2027-06-26T12:00'), w = weekOf(n);
  const left = n < fly ? daysTo(fly, n) : daysTo(end, n);
  const big = n < fly ? ['距離飛上海', left, '天'] : n < at('2027-02-22T00:00') ? ['距離開學', daysTo(at('2027-02-22T00:00'), n), '天'] : n <= end ? [`第 ${w} 週，離退宿還有`, left, '天'] : ['交換結束', '', '辛苦了'];
  $('#top').innerHTML = `<div class="board"><div><p>${big[0]}</p><h1 class="num">${big[1]}<small>${big[2]}</small></h1></div>${next ? `<div class="next">下一站 ${mdw(next.ms)}<b>${esc(next.t)}</b></div>` : ''}</div>`;
  const cls = classesOn(n);
  const hot = allTodos().filter(t => !S.done[t.id] && t.due && daysTo(at(t.due), n) <= 14).sort((a, b) => at(a.due) - at(b.due));
  const soon = allTodos().filter(t => !S.done[t.id] && t.due).sort((a, b) => at(a.due) - at(b.due)).slice(0, Math.max(3, hot.length));
  const past = ev.filter(e => e.to < n), rest = ev.filter(e => e.to >= n), show = U.showPast ? ev : rest;
  let h = '';
  if (w >= 1 && w <= 18) h += `<h2 class="sec">今天的課</h2><div class="card">${cls.length ? cls.map(({ c, s }) => `<button class="course" style="width:100%" data-act="open" data-v="${esc(c.id)}"><span class="grow"><span class="n" lang="zh-Hans">${esc(c.n)}</span><span class="m">${spanText(s)}　${esc(S.picks[c.id].room || CAMPUS[c.c[0]] + '校區')}</span></span></button>`).join('') : '<p class="sub">今天沒有排課。</p>'}</div>`;
  if (soon.length) h += `<h2 class="sec">${hot.length ? '該處理的事' : '接下來的事'}</h2><div class="card"><ul>${soon.map(todoRow).join('')}</ul></div>`;
  if (n < at(FLIGHT.arr)) h += `<h2 class="sec">去程航班<button class="link" data-act="packing">行李清單</button></h2>${flightCard()}`;
  h += meetCard();
  h += `<h2 class="sec">全程路線${past.length ? `<button class="link" data-act="past">${U.showPast ? '收起過去' : `看過去 ${past.length} 站`}</button>` : ''}</h2><div class="card metro"><ul>` +
    show.map(e => { const p = e.to < n, on = !p && e.ms <= n, d = daysTo(e.ms, n); return `<li class="stop k-${e.k} ${p ? 'past' : on ? 'now' : ''}"><div class="when"><span>${mdw(e.ms)}</span><span class="in">${on ? '進行中' : inDays(d)}</span></div><b${e.zh ? ' lang="zh-Hans"' : ''}>${esc(e.t)}</b><p class="sub">${esc(e.s)}</p></li>`; }).join('') + '</ul></div>';
  return h + '<p class="sub">清明、勞動節、端午的放假日以學校通知為準。</p>';
}

/* ---------- 日記草稿：只存在手機，連得上時再複製過去 ---------- */
const hm = ms => { const l = local(ms); return `${p2(l.h)}:${p2(l.i)}`; };
const openLink = c => S.diaryUrl ? `<a class="btn ${c}" href="${esc(S.diaryUrl)}" target="_blank" rel="noopener noreferrer">開啟日記</a>` : '';
function meetText() {
  if (!S.meet) return '<b>下次見面</b><p class="sub">還沒設定日期</p>';
  const d = daysTo(at(S.meet), now());
  return `<b>${d > 0 ? `再 ${d} 天見面` : d === 0 ? '今天見面' : '見面日已經過了'}</b><p class="sub">${mdw(at(S.meet))}</p>`;
}
const meetCard = () => { const n = S.diary.filter(e => !e.ok).length; return `<h2 class="sec">見面與日記<button class="link" data-act="diary">全部日記</button></h2><div class="card"><div class="row"><div class="grow">${meetText()}</div><button class="link" data-act="meet">${S.meet ? '改日期' : '設定'}</button></div><div class="row" style="margin-top:12px"><button class="btn grow" data-act="write">寫日記</button>${openLink('alt grow')}</div>${n ? `<p class="sub" style="margin-top:10px">${n} 篇還沒貼過去</p>` : ''}</div>`; };
function vDiary() {
  const l = [...S.diary].sort((a, b) => a.ok - b.ok || b.ts - a.ts), n = l.filter(e => !e.ok).length;
  $('#top').innerHTML = `<div class="row"><button data-act="tab" data-v="today" aria-label="回到今天" style="min-width:44px;min-height:44px;font-size:28px;line-height:1">‹</button><h1 class="grow">日記</h1><span style="color:var(--on-sign-2)">${n ? `${n} 篇待貼` : ''}</span></div>`;
  const row = e => `<li class="todo"><button class="box" role="checkbox" aria-checked="${!!e.ok}" aria-label="已貼到日記" data-act="moved" data-v="${esc(e.id)}"><i${e.ok ? ' style="background:var(--ok);border-color:var(--ok)"' : ''}><svg viewBox="0 0 16 16"${e.ok ? ' style="display:block"' : ''}><path d="M3 8.500l3.300 3.300L13 5"/></svg></i></button><button class="grow" data-act="write" data-v="${esc(e.id)}"><span class="sub">${mdw(e.ts)} ${hm(e.ts)}</span><span class="dtext">${esc(e.x)}</span></button><button class="link" style="align-self:flex-start;margin-top:-9px" data-act="copyDiary" data-v="${esc(e.id)}">複製</button></li>`;
  const sec = (t, ok) => { const r = l.filter(e => !!e.ok === ok); return r.length ? `<h2 class="sec">${t}<span class="sub">${r.length} 篇</span></h2><div class="card"><ul>${r.map(row).join('')}</ul></div>` : ''; };
  return `<div class="card"><div class="row"><div class="grow">${meetText()}</div><button class="link" data-act="meet">設定</button></div></div>
  <div class="row"><button class="btn grow" data-act="write">寫日記</button>${openLink('alt grow')}</div>
  ${l.length ? sec('還沒貼過去', false) + sec('已貼過去', true) : '<div class="card empty" style="margin-top:12px">還沒有日記。沒有網路也能寫，寫的時候會自動存。</div>'}
  <p class="sub" style="margin-top:12px">日記只存在這支手機，對方看不到。連得上時按「複製」，貼到日記發布，再打勾。照片請到時從相簿加。</p>`;
}
function diaryForm(id) {
  const e = S.diary.find(x => x.id === id);
  sheet(`<h2>${e ? `${mdw(e.ts)} ${hm(e.ts)}` : '寫日記'}</h2><form data-form="diary"><textarea id="dx" data-id="${esc(e ? e.id : uid())}" maxlength="${DMAX}" aria-label="日記內容" placeholder="今天過得怎樣？" style="min-height:38dvh">${esc(e ? e.x : '')}</textarea><p id="dnote" class="sub" style="margin:8px 0 14px">寫的時候會自動存在這支手機。</p><div class="row"><button type="button" class="btn grow" data-act="close">完成</button>${e ? `<button type="button" class="btn bad" data-act="askDiary" data-v="${esc(e.id)}">刪除</button>` : ''}</div></form>`);
  if (!e) $('#dx').focus();
}
const meetForm = () => sheet(`<h2>見面與日記</h2><form data-form="meet"><label class="f">下次見面的日期<input name="meet" type="date" value="${esc(S.meet)}"></label><label class="f">日記的連結（https 開頭）<input name="url" type="url" inputmode="url" pattern="https://.+" title="要用 https:// 開頭" maxlength="500" value="${esc(S.diaryUrl)}"></label><p class="sub" style="margin-bottom:14px">日期和連結只存在這支手機。</p><div class="row"><button class="btn grow">儲存</button><button type="button" class="btn alt" data-act="close">取消</button></div></form>`);
async function copyDiary(id) {
  const e = S.diary.find(x => x.id === id); if (!e) return;
  const t = dayNo(e.ts) === dayNo(now()) ? e.x : `${mdw(e.ts)}寫的\n${e.x}`; // 對方看到的是貼上那天，所以補上原本的日期
  try { await navigator.clipboard.writeText(t); toast('已複製，貼好後記得打勾'); } catch { toast('不能複製，請點開日記長按選取'); }
}

/* ---------- 待辦 ---------- */
const packAll = () => PACK.map((g, c) => [...g[2].map(([id, t, n]) => ({ id: 'p-' + id, t, n })), ...S.pack.filter(p => p.c === c).map(p => ({ ...p, own: 1 }))]);
const segList = () => `<div class="seg"><button data-act="list" data-v="todo" aria-pressed="${U.list === 'todo'}">待辦</button><button data-act="list" data-v="pack" aria-pressed="${U.list === 'pack'}">行李</button></div>`;
function vPack() {
  const g = packAll(), all = g.flat(), d = all.filter(x => S.done[x.id]).length;
  $('#top').innerHTML = `<div class="row"><h1 class="grow">行李</h1><span style="color:var(--on-sign-2)">已裝 ${d}／${all.length}</span></div>${segList()}`;
  const tips = l => `<div class="card">${l.map(([a, b]) => `<p style="margin-bottom:8px"><b>${a}</b><br><span class="sub">${b}</span></p>`).join('')}</div>`;
  return `<h2 class="sec">行李限制</h2>${tips(NOPACK.slice(0, 4))}<button class="btn alt" style="width:100%;margin-bottom:12px" data-act="newPack">新增物品</button>${g.map((l, i) => `<h2 class="sec">${PACK[i][0]}<span class="sub">${l.filter(x => S.done[x.id]).length}／${l.length}</span></h2><p class="sub" style="margin:-6px 0 10px">${PACK[i][1]}</p><div class="card"><ul>${l.map(x => `<li class="todo ${S.done[x.id] ? 'done' : ''}"><button class="box" role="checkbox" aria-checked="${!!S.done[x.id]}" aria-label="${esc(x.t)}" data-act="done" data-v="${esc(x.id)}">${CHECK}</button><div class="grow"><b>${esc(x.t)}</b>${x.n ? `<p class="note">${esc(x.n)}</p>` : ''}</div>${x.own ? `<button class="tag" data-act="delPack" data-v="${esc(x.id)}">刪除</button>` : ''}</li>`).join('')}</ul></div>`).join('')}
  <h2 class="sec">打包前先看</h2>${tips(NOPACK.slice(4))}`;
}
const packForm = () => sheet(`<h2>新增物品</h2><form data-form="pack"><label class="f">物品<input name="t" required maxlength="80"></label><label class="f">分類<select name="c">${PACK.map((g, i) => `<option value="${i}">${g[0]}</option>`).join('')}</select></label><div class="row"><button class="btn grow">儲存</button><button type="button" class="btn alt" data-act="close">取消</button></div></form>`);
function vTodo() {
  if (U.list === 'pack') return vPack();
  const all = allTodos(), d = all.filter(t => S.done[t.id]).length;
  $('#top').innerHTML = `<div class="row"><h1 class="grow">待辦</h1><span style="color:var(--on-sign-2)">完成 ${d}／${all.length}</span></div>${segList()}`;
  const key = t => (S.done[t.id] ? 1e15 : 0) + (t.due ? at(t.due) : 9e14);
  return `<button class="btn alt" style="width:100%;margin-bottom:4px" data-act="newTodo">新增待辦</button>` + GROUPS.map((g, i) => { const l = all.filter(t => t.g === i).sort((a, b) => key(a) - key(b)); return l.length ? `<h2 class="sec">${g}<span class="sub">${l.filter(t => S.done[t.id]).length}／${l.length}</span></h2><div class="card"><ul>${l.map(todoRow).join('')}</ul></div>` : ''; }).join('');
}
function todoForm(t = {}) {
  sheet(`<h2>${t.id ? '編輯待辦' : '新增待辦'}</h2><form data-form="todo" data-id="${esc(t.id || '')}"><label class="f">要做什麼<input name="t" required maxlength="80" value="${esc(t.t || '')}"></label>
  <label class="f">期限（可不填）<input name="due" type="date" value="${esc(t.due || '')}"></label><label class="f">分類<select name="g">${GROUPS.map((g, i) => `<option value="${i}"${i === (t.g ?? 0) ? ' selected' : ''}>${g}</option>`).join('')}</select></label>
  <label class="f">備註<textarea name="n" maxlength="300">${esc(t.n || '')}</textarea></label><div class="row"><button class="btn grow">儲存</button>${t.id ? `<button type="button" class="btn bad" data-act="delTodo" data-v="${esc(t.id)}">刪除</button>` : ''}<button type="button" class="btn alt" data-act="close">取消</button></div></form>`);
}

/* ---------- 課表 ---------- */
function vCourse() {
  const mine = picked('pick'), cr = mine.reduce((a, c) => a + c.cr, 0);
  $('#top').innerHTML = `<div class="row"><h1 class="grow">課表</h1><span style="color:var(--on-sign-2)">${mine.length} 門　${cr} 學分</span></div><div class="seg"><button data-act="sub" data-v="week" aria-pressed="${U.sub === 'week'}">我的課表</button><button data-act="sub" data-v="find" aria-pressed="${U.sub === 'find'}">找課</button></div>`;
  if (courseErr) return `<div class="card empty">課程資料沒有載入。<br><button class="btn" data-act="reload">重新載入</button></div>`;
  if (!C) return '<div class="card empty">載入課程資料中</div>';
  return U.sub === 'week' ? vWeek() : vFind();
}
const hue = id => { const k = Object.keys(S.picks).sort().indexOf(id); return `var(--c${((k % 8) + 8) % 8})`; };
function problems() {
  const l = picked('pick'), o = [];
  l.forEach((a, i) => l.slice(i + 1).forEach(b => { if (clash(a, b)) o.push(`「${a.n}」和「${b.n}」上課撞時間`); else if (examClash(a, b)) o.push(`「${a.n}」和「${b.n}」考試撞時間`); }));
  const cr = l.reduce((a, c) => a + c.cr, 0); if (cr > 32) o.push(`已選 ${cr} 學分，超過每學期 32 學分上限`);
  if (l.filter(c => c.k === '體育').length > 1) o.push('體育課每學期只能選一門');
  return o;
}
function vWeek() {
  const all = picked();
  if (!all.length) return `<div class="card empty">還沒有選課。先從 3,700 多門課裡挑，再看會不會撞課。<br><button class="btn" data-act="sub" data-v="find">去找課</button></div>`;
  if (U.week === null) U.week = Math.min(18, Math.max(1, weekOf(now())));
  const w = U.week, sun = W0 + w * 7 * DAY;
  const blocks = all.flatMap(c => c.s.filter(s => s[3] & (1 << w)).map(s => ({ c, day: s[0], a: s[1], z: s[2] })));
  const days = [1, 2, 3, 4, 5, 6, 7].filter(d => d <= 5 || all.some(c => c.s.some(s => s[0] === d))), today = dayNo(now());
  const maxP = blocks.some(b => b.z > 10) || all.some(c => c.s.some(s => s[2] > 10)) ? 13 : 10;
  let g = '<div class="h" style="grid-area:1/1"></div>';
  days.forEach((d, i) => { const ms = sun + (d % 7) * DAY; g += `<div class="h ${dayNo(ms) === today ? 't' : ''}" style="grid-area:1/${i + 2}">${'一二三四五六日'[d - 1]}<br>${md(ms)}</div>`; });
  for (let p = 1; p <= maxP; p++) { const nn = p === 6 || p === 11 ? 'nn' : ''; g += `<div class="p ${nn}" style="grid-area:${p + 1}/1"><b>${p}</b>${PERIODS[p - 1].slice(0, 5)}</div>`; days.forEach((_, i) => g += `<div class="bg ${nn}" style="grid-area:${p + 1}/${i + 2}"></div>`); }
  days.forEach((d, i) => lanes(blocks.filter(b => b.day === d)).forEach(b => {
    const pk = S.picks[b.c.id], x = pk.st === 'pick' && blocks.some(o => o !== b && o.day === d && S.picks[o.c.id].st === 'pick' && o.c !== b.c && o.a <= b.z && b.a <= o.z);
    g += `<button class="blk ${pk.st === 'want' ? 'want' : ''} ${x ? 'x' : ''}" data-act="open" data-v="${esc(b.c.id)}" style="grid-area:${b.a + 1}/${i + 2}/${b.z + 2};background:${hue(b.c.id)};width:calc(${100 / b.of}% - 4px);margin-left:calc(${100 / b.of * b.lane}% + 2px)" lang="zh-Hans">${esc(b.c.n)}<span>${esc(pk.room || (b.c.c !== 'H' ? CAMPUS[b.c.c[0]] || '' : ''))}</span></button>`;
  }));
  const pr = problems(), none = all.filter(c => !c.s.length);
  return (pr.length ? `<div class="warn">${pr.map(esc).join('<br>')}</div>` : '') +
    `<div class="row" style="margin-bottom:12px"><button class="step" data-act="week" data-v="-1" aria-label="上一週" ${w <= 1 ? 'disabled' : ''}>‹</button><div class="grow" style="text-align:center"><b>第 ${w} 週</b><div class="sub">${md(sun)}–${md(sun + 6 * DAY)}${w >= 17 ? '　停課考試週' : ''}</div></div><button class="step" data-act="week" data-v="1" aria-label="下一週" ${w >= 18 ? 'disabled' : ''}>›</button></div>
    <div class="grid" style="grid-template-columns:40px repeat(${days.length},minmax(0,1fr));grid-template-rows:auto repeat(${maxP},50px)">${g}</div>
    ${blocks.length ? '' : '<p class="sub" style="padding:12px 0">這一週沒有課。</p>'}<p class="sub" style="margin-top:10px">虛線是候選，紅框是撞課。</p>
    ${none.length ? `<p class="sub">時間另行安排：<span lang="zh-Hans">${none.map(c => esc(c.n)).join('、')}</span></p>` : ''}
    ${['pick', 'want'].map(st => { const l = picked(st); return l.length ? `<h2 class="sec">${st === 'pick' ? '已選' : '候選'}</h2><div class="card">${l.map(cRow).join('')}</div>` : ''; }).join('')}`;
}
function clashWith(c) { return picked('pick').filter(o => o !== c && clash(c, o)); }
function cRow(c) {
  const p = S.picks[c.id], x = clashWith(c);
  return `<div class="course"><button class="grow" data-act="open" data-v="${esc(c.id)}"><span class="n" lang="zh-Hans">${esc(c.n)}</span>
  <span class="m">${c.s.length ? c.s.slice(0, 3).map(timeText).join('、') + (c.s.length > 3 ? ' 等' : '') : '時間另行安排'}　${c.cr} 學分${c.c && c.c !== 'H' ? '　' + [...c.c].map(k => CAMPUS[k]).join('、') : ''}</span>
  <span class="m" lang="zh-Hans">${esc(c.t.length > 22 ? c.t.slice(0, 20) + '…' : c.t)}　${esc(c.d)}</span>${x.length ? `<span class="w">撞「<span lang="zh-Hans">${esc(x[0].n)}</span>」${x.length > 1 ? `等 ${x.length} 門` : ''}</span>` : ''}</button>
  <button class="add ${p?.st === 'pick' ? 'on' : ''}" data-act="pick" data-v="${esc(c.id)}" aria-label="${p?.st === 'pick' ? '移出課表' : '加入課表'}">${p?.st === 'pick' ? '✓' : '+'}</button></div>`;
}
function results() {
  const q = C.simp(U.q.trim()).split(/\s+/).filter(Boolean), mine = picked('pick');
  return C.list.filter(c => q.every(k => c.q.includes(k)) && (!U.dep || c.d === U.dep) && (!U.kind || c.k === U.kind) && (!U.day || c.s.some(s => s[0] == U.day)) && (!U.plan || S.plan.includes(c.id.split('.')[0])) && (!U.free || (c.s.length && !mine.some(o => o !== c && clash(c, o)))));
}
function listHtml() {
  const r = results();
  return `<p class="sub" style="margin:14px 0 8px">${r.length.toLocaleString()} 個班</p>` + (r.length ? `<div class="card">${r.slice(0, U.more).map(cRow).join('')}</div>${r.length > U.more ? `<button class="btn alt" style="width:100%" data-act="more">再顯示 40 個</button>` : ''}` : `<div class="card empty">找不到符合的課。<br><button class="btn alt" data-act="clearFind">清除條件</button></div>`);
}
function vFind() {
  return `<input id="q" type="search" placeholder="課名、老師或課號，繁體簡體都可以" value="${esc(U.q)}" aria-label="搜尋課程" autocomplete="off" enterkeyhint="search">
  <div class="chips" style="margin:10px 0">${S.plan.length ? chip('plan', '', '學習計劃相關', U.plan) : ''}${chip('free', '', '不撞課', U.free)}${S.dep ? chip('mydep', '', '我的院系', U.dep === S.dep) : ''}</div>
  <div class="row"><select id="dep" class="grow" aria-label="院系" lang="zh-Hans">${opts(C.deps, U.dep, '全部院系')}</select><select id="kind" class="grow" aria-label="類別">${opts(C.kinds, U.kind, '全部類別')}</select><select id="day" style="width:92px" aria-label="星期"><option value="">星期</option>${[1, 2, 3, 4, 5, 6, 7].map(d => `<option value="${d}"${U.day == d ? ' selected' : ''}>週${'一二三四五六日'[d - 1]}</option>`).join('')}</select></div>
  <div id="list">${listHtml()}</div>`;
}
function openCourse(id) {
  const c = C.by.get(id); if (!c) return; const p = S.picks[id], x = clashWith(c);
  const ex = !c.e ? '課程表未列' : `${c.e[0] === 'E' ? '考試' : '繳交截止'} ${+c.e[1].slice(0, 2)}/${+c.e[1].slice(3)} ${c.e[2]}${c.old ? '（課程表年份寫成 2026，請再確認）' : ''}`;
  const rows = [['課號', c.id.split('#')[0]], ['老師', c.t || '未列', 1], ['學分', c.cr], ['時間', c.s.length ? c.s.map(s => `${timeText(s)}（${spanText(s)}）<br><span class="sub">${weeksText(s[3])}</span>`).join('<br>') : '以具體安排為準', 0, 1], ['校區', [...c.c].map(k => CAMPUS[k]).join('、') || '未列'], ['名額', c.cap || '未列'], ['期末', `${ex}<br><span lang="zh-Hans">${esc(c.et)}</span>`, 0, 1], ['院系', c.d || '未列', 1]];
  sheet(`<h2 lang="zh-Hans">${esc(c.n)}</h2>${x.length ? `<div class="warn">和已選的「${x.map(o => esc(o.n)).join('」「')}」撞時間</div>` : ''}${c.grp ? '<div class="info">這門課分組上課，實際只要上自己那一組的時段。</div>' : ''}${c.k === '專業課' || c.k === '學科基礎' ? '<div class="info">專業課可能只收本系。2/22 13:00 第三輪起，有餘量的才對外開放。</div>' : ''}
  <table>${rows.map(([k, v, zh, raw]) => `<tr><td style="width:4em">${k}</td><td${zh ? ' lang="zh-Hans"' : ''}>${raw ? v : esc(v)}</td></tr>`).join('')}</table>
  ${p ? `<form data-form="pick" data-id="${esc(id)}" style="margin-top:14px"><label class="f">教室（課程表只寫校區，開學後自己填）<input name="room" maxlength="60" placeholder="例如 HGX305" value="${esc(p.room || '')}"></label><label class="f">筆記<textarea name="note" maxlength="500">${esc(p.note || '')}</textarea></label><button class="btn" style="width:100%">儲存教室和筆記</button></form>` : ''}
  <div class="row wrap" style="margin-top:14px"><button class="btn ${p ? 'alt' : ''} grow" data-act="set" data-v="${esc(id)}" data-st="${p?.st === 'pick' ? '' : 'pick'}">${p?.st === 'pick' ? '移出課表' : '加入課表'}</button><button class="btn alt grow" data-act="set" data-v="${esc(id)}" data-st="${p?.st === 'want' ? '' : 'want'}">${p?.st === 'want' ? '移出候選' : p ? '改成候選' : '放進候選'}</button><button class="btn alt" data-act="close">關閉</button></div>`);
}
function setPick(id, st) { if (st) S.picks[id] = { room: '', note: '', ...S.picks[id], st }; else delete S.picks[id]; save(); }

/* ---------- 記帳 ---------- */
const ym = ms => iso(ms).slice(0, 7);
const shiftM = (m, n) => { const [y, k] = m.split('-').map(Number), t = y * 12 + k - 1 + n; return `${Math.floor(t / 12)}-${p2(t % 12 + 1)}`; };
function vMoney() {
  U.month ??= ym(now()); const l = S.exp.filter(e => e.d.startsWith(U.month)).sort((a, b) => b.d.localeCompare(a.d) || b.id.localeCompare(a.id));
  const cny = l.reduce((a, e) => a + e.cny, 0), twd = l.reduce((a, e) => a + e.twd, 0), [y, m] = U.month.split('-');
  $('#top').innerHTML = `<div class="row"><h1 class="grow">記帳</h1><button data-act="rate" style="color:var(--on-sign-2);min-height:44px">1 元 = NT$${S.rate}　<u>設定</u></button></div>`;
  const by = CATS.map(c => [c, l.filter(e => e.cat === c).reduce((a, e) => a + e.cny, 0)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const days = [...new Set(l.map(e => e.d))];
  return `<button class="btn" style="width:100%;margin-bottom:12px" data-act="newExp">記一筆</button>
  <div class="card"><div class="row"><button class="step" data-act="mon" data-v="-1" aria-label="上個月">‹</button><div class="grow" style="text-align:center"><b>${y} 年 ${+m} 月</b></div><button class="step" data-act="mon" data-v="1" aria-label="下個月">›</button></div>
  <div class="sum">${yuan(cny)}</div><p class="sub">約 ${nt(twd)}</p>
  ${S.budget ? `<div class="meter ${cny > S.budget ? 'over' : ''}"><i style="width:${Math.min(100, cny / S.budget * 100)}%"></i></div><p class="sub">${cny > S.budget ? `超過預算 ${yuan(cny - S.budget)}` : `本月預算還剩 ${yuan(S.budget - cny)}`}</p>` : ''}
  ${by.length ? `<div style="margin-top:14px">${by.map(([c, v]) => `<div class="bar"><span>${c}</span><i style="width:${v / by[0][1] * 100}%"></i><span>${yuan(v)}</span></div>`).join('')}</div>` : ''}</div>
  <div class="card conv"><label class="f" style="margin:0">人民幣<input id="cvC" type="number" inputmode="decimal" min="0" placeholder="100"></label><span>=</span><label class="f" style="margin:0">新台幣<input id="cvT" type="number" inputmode="decimal" min="0" placeholder="${Math.round(100 * S.rate)}"></label></div>
  ${days.length ? days.map(d => `<h2 class="sec">${mdw(at(d))}<span class="sub">${yuan(l.filter(e => e.d === d).reduce((a, e) => a + e.cny, 0))}</span></h2><div class="card" style="padding-block:4px">${l.filter(e => e.d === d).map((e, i) => `<button class="exp" ${i ? '' : 'style="border:0"'} data-act="editExp" data-v="${esc(e.id)}"><span class="grow">${esc(e.note || e.cat)}<br><span class="sub">${e.cat}　${e.pay}</span></span><span style="text-align:right">${e.cur === 'CNY' ? yuan(e.a) : nt(e.a)}<br><span class="sub">${e.cur === 'CNY' ? nt(e.twd) : yuan(Math.round(e.cny * 100) / 100)}</span></span></button>`).join('')}</div>`).join('') + '<button class="btn alt" style="width:100%" data-act="csv">匯出全部明細（CSV）</button>' : '<p class="empty">這個月還沒有記帳。</p>'}`;
}
function expForm(e = {}) {
  sheet(`<h2>${e.id ? '編輯' : '記一筆'}</h2><form data-form="exp" data-id="${esc(e.id || '')}"><div class="row" style="align-items:flex-end;margin-bottom:12px"><label class="f grow" style="margin:0">金額<input class="amt" name="a" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${e.a ?? ''}"></label><label class="f" style="margin:0;width:112px">幣別<select name="cur" style="min-height:60px"><option value="CNY">人民幣</option><option value="TWD"${e.cur === 'TWD' ? ' selected' : ''}>新台幣</option></select></label></div>
  <fieldset style="border:0;padding:0;margin:0 0 14px"><legend class="sub" style="margin-bottom:6px">分類</legend><div class="chips">${CATS.map(c => chip('cat', c, c, c === (e.cat || CATS[0]))).join('')}</div></fieldset><input type="hidden" name="cat" value="${e.cat || CATS[0]}">
  <label class="f">備註<input name="note" maxlength="60" value="${esc(e.note || '')}"></label><div class="row"><label class="f grow">日期<input name="d" type="date" required value="${e.d || iso(now())}"></label><label class="f grow">付款<select name="pay">${opts(PAYS, e.pay || S.exp.at(-1)?.pay)}</select></label></div>
  <div class="row"><button class="btn grow">儲存</button>${e.id ? `<button type="button" class="btn bad" data-act="delExp" data-v="${esc(e.id)}">刪除</button>` : ''}<button type="button" class="btn alt" data-act="close">取消</button></div></form>`);
}
const rateForm = () => sheet(`<h2>匯率與預算</h2><form data-form="rate"><label class="f">1 元人民幣等於多少新台幣<input name="rate" type="number" inputmode="decimal" step="0.0001" min="0.1" max="50" required value="${S.rate}"></label><p class="sub" style="margin-bottom:14px">${S.rateOn ? `上次更新 ${mdw(at(S.rateOn))}。` : '預設 5.0 是 2026 年 12 月臺銀現鈔賣出價的約略值。'}改匯率不會動到已經記的帳。</p><label class="f">每月預算（人民幣，不設就留空）<input name="budget" type="number" inputmode="decimal" min="0" value="${S.budget || ''}"></label><div class="row"><button class="btn grow">儲存</button><button type="button" class="btn alt" data-act="close">取消</button></div></form>`);

/* ---------- 隨身 ---------- */
const wordRows = () => { const q = U.wq.trim(), l = WORDS.filter(w => !q || w.join().includes(q)); return l.length ? l.map(w => `<tr><td>${esc(w[0])}</td><td lang="zh-Hans">${esc(w[1])}</td></tr>`).join('') : '<tr><td colspan="2">沒有這個詞</td></tr>'; };
function vCard() {
  $('#top').innerHTML = '<h1>隨身</h1>';
  return `<h2 class="sec">去程航班</h2>${flightCard()}<h2 class="sec">地址</h2><div class="card">${PLACES.map((p, i) => `<div class="place"><div class="grow"><b>${p.t}</b><p class="sub" lang="zh-Hans">${p.lines[1]}</p></div><button class="btn alt" data-act="copy" data-v="${i}">複製</button><button class="btn" data-act="show" data-v="${i}">給司機看</button></div>`).join('')}</div>
  <h2 class="sec">浦東機場到北區宿舍</h2><div class="card"><ol class="route" style="margin:0;padding:0;list-style:none"><li>浦東機場搭 <span class="ln l2">2</span> 號線到<span lang="zh-Hans">龙阳路</span></li><li>轉 <span class="ln l18">18</span> 號線到<span lang="zh-Hans">上海财经大学</span>或<span lang="zh-Hans">复旦大学</span>站</li><li>步行或短程叫車到武東路 57 號北門</li></ol><p class="sub" style="margin-top:8px">傍晚後抵達要留意末班車。出發當天用高德確認時間與出口。</p></div>
  <h2 class="sec">常用 App</h2><div class="card"><table>${APPS.map(([a, b]) => `<tr><td style="width:6em">${a}</td><td lang="zh-Hans">${b}</td></tr>`).join('')}</table></div>
  <h2 class="sec">宿舍生活</h2><div class="card">${DORM.map(([a, b]) => `<p style="margin-bottom:8px"><b>${a}</b><br><span class="sub">${b}</span></p>`).join('')}<p class="sub">整理自上屆交換生分享，實際以現場為準。</p></div>
  <h2 class="sec">電話</h2><div class="card" style="padding-block:4px">${PHONES.map(p => `<a class="tel" href="tel:${(p.c || p.p).replace(/-/g, '')}"><span>${p.t}</span><b>${p.p}</b></a>`).join('')}</div>
  <h2 class="sec">我的私人資料<button class="link" data-act="editPriv" data-v="-1">新增</button></h2><div class="card" style="padding-block:4px">${S.priv.length ? S.priv.map((p, i) => `<button class="exp" ${i ? '' : 'style="border:0"'} data-act="editPriv" data-v="${i}"><span class="grow sub">${esc(p.k)}</span><b>${esc(p.v)}</b></button>`).join('') : '<p class="sub" style="padding:12px 0">訂位代號、保單號碼、聯絡人可以放這裡，只存在這支手機。</p>'}</div>
  <h2 class="sec">台灣說法、大陸說法</h2><div class="card"><input id="wq" type="search" placeholder="找一個詞" aria-label="搜尋用語" value="${esc(U.wq)}" style="margin-bottom:8px"><table id="words">${wordRows()}</table></div>
  <h2 class="sec">上課節次</h2><div class="card"><table>${PERIODS.map((p, i) => `<tr><td>第 ${i + 1} 節</td><td>${p.replace('-', '–')}</td></tr>`).join('')}</table></div>
  <h2 class="sec">離線與備份</h2><div class="card"><p style="margin-bottom:10px"><b>${offline ? '離線可用' : '還不能離線使用'}</b><br><span class="sub">${offline ? '沒有網路也打得開。' : '連著網路開啟一次，等這裡變成「離線可用」。'}${standalone ? '' : '還沒加到主畫面：在 Safari 按分享，選「加入主畫面」。'}</span></p><p class="sub" style="margin-bottom:12px">資料只存在這支手機，刪掉 App 就沒了。換手機前先匯出。備份檔裡有私人資料，不要傳給別人。</p><div class="row wrap"><button class="btn grow" data-act="backup">匯出備份</button><label class="btn alt grow" style="cursor:pointer">匯入檔案<input id="imp" type="file" accept=".json,application/json" style="position:absolute;opacity:0;width:1px;height:1px;min-height:0"></label></div></div>`;
}
const privForm = i => { const p = S.priv[i] || {}; sheet(`<h2>私人資料</h2><form data-form="priv" data-id="${i}"><label class="f">名稱<input name="k" required maxlength="60" placeholder="例如 訂位代號" value="${esc(p.k || '')}"></label><label class="f">內容<input name="v" required maxlength="200" value="${esc(p.v || '')}"></label><div class="row"><button class="btn grow">儲存</button>${i >= 0 ? `<button type="button" class="btn bad" data-act="delPriv" data-v="${i}">刪除</button>` : ''}<button type="button" class="btn alt" data-act="close">取消</button></div></form>`); };
async function give(name, type, text) {
  const f = new File([text], name, { type });
  if (navigator.canShare?.({ files: [f] }) && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast('分享失敗，再試一次'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
let pending = null;
async function importFile(f) {
  let j; try { j = JSON.parse(await f.text()); } catch { return toast('這個檔案讀不懂'); }
  if (j?.app !== 'fudan-exchange') return toast('這不是復旦交換的檔案');
  if (j.data) { pending = clean(j.data); return sheet(`<h2>用備份取代目前資料？</h2><p>備份裡有 ${Object.keys(pending.picks).length} 門課、${pending.exp.length} 筆帳、${pending.priv.length} 筆私人資料、${pending.diary.length} 篇日記。現在手機裡的內容會被換掉。</p><div class="row" style="margin-top:16px"><button class="btn grow" data-act="restore">取代</button><button class="btn alt grow" data-act="close">取消</button></div>`); }
  const c = clean(j), add = c.priv; add.forEach(p => { const o = S.priv.find(x => x.k === p.k); o ? o.v = p.v : S.priv.push(p); });
  c.custom.forEach(t => { S.custom = S.custom.filter(x => x.id !== t.id); S.custom.push(t); });
  for (const k of ['ev', 'plan', 'fly', 'dep', 'meet', 'diaryUrl']) if (c[k].length) S[k] = c[k];
  save(); render(); toast('私人資料已匯入');
}

/* ---------- 動作 ---------- */
const V = { today: vToday, todo: vTodo, course: vCourse, money: vMoney, card: vCard, diary: vDiary };
function render(top) {
  $('#view').innerHTML = V[U.tab]();
  $('#tabs').innerHTML = TABS.map(([k, t]) => `<button data-act="tab" data-v="${k}" ${k === (U.tab === 'diary' ? 'today' : U.tab) ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>${t}</button>`).join('');
  if (top) scrollTo(0, 0);
}
const refind = () => { U.more = 40; render(); };
const A = {
  tab: v => { U.tab = v; render(1); }, close: closeSheet, past: () => { U.showPast = !U.showPast; render(); },
  done: v => { S.done[v] ? delete S.done[v] : S.done[v] = 1; save(); render(); },
  newTodo: () => todoForm(), editTodo: v => todoForm(S.custom.find(c => c.id === v)), delTodo: v => { S.custom = S.custom.filter(c => c.id !== v); delete S.done[v]; save(); closeSheet(); render(); toast('已刪除'); },
  list: v => { U.list = v; render(1); }, packing: () => { U.tab = 'todo'; U.list = 'pack'; render(1); }, newPack: packForm, delPack: v => { S.pack = S.pack.filter(p => p.id !== v); delete S.done[v]; save(); render(); toast('已刪除'); },
  sub: v => { U.sub = v; render(1); }, week: v => { U.week = Math.min(18, Math.max(1, U.week + +v)); render(); }, open: openCourse, reload: loadCourses,
  pick: v => { const on = S.picks[v]?.st === 'pick'; if (on && (S.picks[v].room || S.picks[v].note)) return openCourse(v); setPick(v, on ? '' : 'pick'); render(); toast(on ? '已移出課表' : '已加入課表'); },
  set: (v, el) => { setPick(v, el.dataset.st); closeSheet(); render(); toast({ pick: '已加入課表', want: '已放進候選' }[el.dataset.st] || '已移除'); },
  plan: () => { U.plan = !U.plan; refind(); }, free: () => { U.free = !U.free; refind(); }, mydep: () => { U.dep = U.dep === S.dep ? '' : S.dep; refind(); },
  more: () => { U.more += 40; $('#list').innerHTML = listHtml(); }, clearFind: () => { Object.assign(U, { q: '', dep: '', kind: '', day: '', free: false, plan: false }); refind(); },
  newExp: () => expForm(), editExp: v => expForm(S.exp.find(e => e.id === v)), delExp: v => { S.exp = S.exp.filter(e => e.id !== v); save(); closeSheet(); render(); toast('已刪除'); },
  cat: (v, el) => { el.closest('form').elements.cat.value = v; el.parentNode.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === el)); },
  mon: v => { U.month = shiftM(U.month, +v); render(); }, rate: rateForm,
  csv: () => { const q = s => { s = String(s); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; }; give(`復旦記帳-${iso(now())}.csv`, 'text/csv', '\ufeff日期,分類,備註,付款,幣別,金額,人民幣,新台幣\n' + [...S.exp].sort((a, b) => a.d.localeCompare(b.d)).map(e => [e.d, e.cat, e.note, e.pay, e.cur, e.a, e.cny.toFixed(2), Math.round(e.twd)].map(q).join(',')).join('\n')); },
  show: v => sheet(`<div lang="zh-Hans"><p>请送我到：</p>${PLACES[v].lines.map(l => `<p>${l}</p>`).join('')}</div><button class="btn" data-act="close">關閉</button>`, 1),
  copy: async v => { try { await navigator.clipboard.writeText(PLACES[v].lines.slice(0, 2).join(' ')); toast('已複製地址'); } catch { toast('不能複製，請長按選取'); } },
  diary: () => { U.tab = 'diary'; render(1); }, write: v => { if (U.tab !== 'diary') { U.tab = 'diary'; render(1); } diaryForm(v); }, meet: meetForm, copyDiary,
  moved: v => { const e = S.diary.find(x => x.id === v); if (e) e.ok = e.ok ? 0 : 1; save(); render(); },
  askDiary: v => sheet(`<h2>刪除這篇日記？</h2><p>刪掉就救不回來。</p><div class="row" style="margin-top:16px"><button class="btn bad grow" data-act="delDiary" data-v="${esc(v)}">刪除</button><button class="btn alt grow" data-act="close">取消</button></div>`),
  delDiary: v => { S.diary = S.diary.filter(e => e.id !== v); save(); closeSheet(); render(); toast('已刪除'); },
  editPriv: v => privForm(+v), delPriv: v => { S.priv.splice(+v, 1); save(); closeSheet(); render(); toast('已刪除'); },
  backup: () => give(`復旦交換備份-${iso(now())}.json`, 'application/json', JSON.stringify({ app: 'fudan-exchange', data: S })),
  restore: () => { if (pending) { S = pending; pending = null; save(); } closeSheet(); render(1); toast('已還原'); }
};
document.addEventListener('click', e => {
  if (e.target === $('#sheet')) return closeSheet();
  const el = e.target.closest('[data-act]'); if (el) A[el.dataset.act]?.(el.dataset.v, el);
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)), id = f.dataset.id;
  if (f.dataset.form === 'todo') { const t = { id: id || uid(), t: d.t.trim(), due: d.due, n: d.n.trim(), g: +d.g }; if (!t.t) return; id ? S.custom = S.custom.map(c => c.id === id ? t : c) : S.custom.push(t); }
  if (f.dataset.form === 'pack') { if (!d.t.trim()) return; S.pack.push({ id: uid(), t: d.t.trim(), c: +d.c }); }
  if (f.dataset.form === 'exp') { const a = +d.a, old = S.exp.find(x => x.id === id), r = old ? old.twd / old.cny : S.rate, x = { id: id || uid(), a, cur: d.cur, cny: d.cur === 'CNY' ? a : a / r, twd: d.cur === 'CNY' ? a * r : a, cat: d.cat, pay: d.pay, note: d.note.trim(), d: d.d }; if (!(a > 0) || !d.d) return; id ? S.exp = S.exp.map(y => y.id === id ? x : y) : S.exp.push(x); U.month = x.d.slice(0, 7); }
  if (f.dataset.form === 'rate') { if (!(+d.rate > 0)) return; if (+d.rate !== S.rate) { S.rate = +d.rate; S.rateOn = iso(now()); } S.budget = Math.max(0, +d.budget || 0); }
  if (f.dataset.form === 'pick') Object.assign(S.picks[id], { room: d.room.trim(), note: d.note.trim() });
  if (f.dataset.form === 'priv') { const p = { k: d.k.trim(), v: d.v.trim() }; if (!p.k || !p.v) return; +id >= 0 ? S.priv[+id] = p : S.priv.push(p); }
  if (f.dataset.form === 'diary') return closeSheet();
  if (f.dataset.form === 'meet') { const u = web(d.url); if (d.url.trim() && !u) return toast('連結要用 https:// 開頭'); S.meet = d.meet; S.diaryUrl = u; }
  save(); closeSheet(); render(); toast('已儲存');
});
document.addEventListener('input', e => {
  const t = e.target, v = t.value;
  if (t.id === 'q') { U.q = v; U.more = 40; $('#list').innerHTML = listHtml(); }
  if (t.id === 'dx') { const e = S.diary.find(x => x.id === t.dataset.id); e ? e.x = v : v.trim() && S.diary.push({ id: t.dataset.id, ts: now(), x: v, ok: 0 }); $('#dnote').textContent = save() ? '已存在這支手機。' : '存不進去，手機空間可能滿了。先複製這段文字到別處。'; }
  if (t.id === 'wq') { U.wq = v; $('#words').innerHTML = wordRows(); }
  if (t.id === 'cvC') $('#cvT').value = v ? Math.round(v * S.rate * 100) / 100 : '';
  if (t.id === 'cvT') $('#cvC').value = v ? Math.round(v / S.rate * 100) / 100 : '';
});
document.addEventListener('change', e => {
  const t = e.target; if (['dep', 'kind', 'day'].includes(t.id)) { U[t.id] = t.value; refind(); }
  if (t.id === 'imp' && t.files[0]) { importFile(t.files[0]); t.value = ''; }
});
// 關掉書寫畫面時更新列表，內容清空的就移除
$('#sheet').addEventListener('close', () => { if (U.tab !== 'diary') return; S.diary = S.diary.filter(e => e.x.trim()); save(); render(); });
let seen = dayNo(now()); document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#sheet').open && dayNo(now()) !== seen) { seen = dayNo(now()); render(); } });
async function loadCourses() {
  courseErr = false; try { const r = await fetch('courses.json'); if (!r.ok) throw 0; C = decodeCourses(await r.json()); } catch { courseErr = true; }
  if (!$('#sheet').open) render();
}
render(); loadCourses(); navigator.storage?.persist?.();
if ('serviceWorker' in navigator && !fake) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => had && toast('有新版，關掉再打開就會更新'));
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.ready.then(() => { offline = true; if (U.tab === 'card' && !$('#sheet').open) render(); });
}
