import tokens from '../../tokens/tokens.json';
import { styleFor } from '../lib/categories';
import { fullDate, monthAbbr, today } from '../lib/dates';
import { iconPath } from '../lib/iconPaths';
import { compact, money, percent } from '../lib/money';
import type { CalendarMonth, GroupRow, Report } from '../lib/report';

const h = (v: string | number) => String(v).replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x] ?? x);
const each = <T,>(list: T[], fn: (x: T, i: number) => string) => list.map(fn).join('');
const vars = (mode: 'light' | 'dark') => Object.entries(tokens.color).map(([k, v]) => `--${k}:${v[mode]}`).join(';');
const change = (now: number, before: number) => (now === before ? 'Same' : before === 0 ? 'New' : `${money(Math.abs(now - before))} ${now > before ? 'more' : 'less'}`);
const signed = (n: number) => `${n < 0 ? '-' : ''}${money(Math.abs(n))}`;
const nice = (max: number) => { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= max) ?? max; };
const TINTS = ['#2352D8', '#8F3B6B', '#0F766E', '#8F6200', '#6547BF', '#B8480F'];

const icon = (name: string, income?: boolean) => `<span class="ic" style="background:${income ? '#0B6B61' : styleFor(name).color}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${iconPath(name, income)}"/></svg></span>`;
const face = (name: string, i: number) => `<span class="face" style="background:${TINTS[i % TINTS.length]}" aria-hidden="true">${h(name[0]?.toUpperCase() ?? '')}</span>`;
const card = (title: string, about: string, body: string, wide = false) => `<section class="card${wide ? ' wide' : ''}"><h2>${h(title)}</h2>${about ? `<p class="about">${h(about)}</p>` : ''}${body}</section>`;
const fact = (k: string, v: string, note: string, tone = '') => `<div class="fact ${tone}"><span>${h(k)}</span><b>${h(v)}</b><span>${h(note)}</span></div>`;

function chart(cols: { label: string; title: string; values: number[] }[], names: string[], start: number) {
  const top = nice(Math.max(...cols.flatMap((x) => x.values), 1));
  const every = Math.ceil(cols.length / 8);
  const say = (x: (typeof cols)[number]) => x.values.map((v, j) => (names.length > 1 ? `${names[j]} ${money(v)}` : money(v))).join(', ');
  const key = names.length > 1 ? `<p class="key">${each(names, (n, j) => `<span><i class="s${names.length > 1 ? j : 1}"></i>${h(n)}</span>`)}</p>` : '';
  return `${key}<p class="say" aria-live="polite"><span>${h(cols[start].title)}</span><b>${h(say(cols[start]))}</b></p><div class="chart"><div class="axis" aria-hidden="true"><span>${compact(top)}</span><span>${compact(top / 2)}</span><span>0</span></div><div class="plot">${each(cols, (x, i) => `<button type="button" class="col${i === start ? ' on' : ''}" data-t="${h(x.title)}" data-v="${h(say(x))}" aria-label="${h(`${x.title}: ${say(x)}`)}"><span class="bars">${each(x.values, (v, j) => `<i class="s${names.length > 1 ? j : 1}" style="height:${v ? Math.max(1.5, (v / top) * 100).toFixed(1) : 0}%"></i>`)}</span><span class="lab" data-l="${i % every === 0 ? h(x.label) : ''}"></span></button>`)}</div></div>`;
}

const bars = (rows: { name: string; amount: number; share: number }[]) => { const top = Math.max(...rows.map((x) => x.amount), 1); return each(rows, (x) => `<div class="bar"><span>${h(x.name)}</span><span><b>${money(x.amount)}</b> <em>${percent(x.share)}</em></span><i><u style="width:${((x.amount / top) * 100).toFixed(1)}%"></u></i></div>`); };

function month(m: CalendarMonth, big: boolean) {
  const blanks = '<span></span>'.repeat(m.offset);
  if (big) return `<div class="cal big"><i>Mon</i><i>Tue</i><i>Wed</i><i>Thu</i><i>Fri</i><i>Sat</i><i>Sun</i>${blanks}${each(m.days, (d) => `<span class="h${d.level}" title="${h(`${fullDate(d.date)}: ${money(d.spent)}`)}">${Number(d.date.slice(8))}<b>${d.spent ? compact(d.spent) : ''}</b></span>`)}</div>`;
  return `<div class="mini"><p><b>${monthAbbr(m.key)} ${m.key.slice(0, 4)}</b><span>${money(m.spent)}</span></p><div class="cal">${blanks}${each(m.days, (d) => `<span class="h${d.level}" title="${h(`${fullDate(d.date)}: ${money(d.spent)}`)}"></span>`)}</div></div>`;
}

function group(g: GroupRow) {
  const top = Math.max(...g.members.flatMap((m) => [m.paid, m.part]), 1);
  const say = (net: number, you: boolean) => (net < 0 ? `${you ? 'Owe' : 'Owes'} ${money(-net)}` : net > 0 ? `${you ? 'Get' : 'Gets'} ${money(net)}` : 'Paid up');
  const line = (v: number, s: number, what: string) => `<div class="two"><i class="s${s}" style="width:${((v / top) * 100).toFixed(1)}%"></i><span>${what} ${money(v)}</span></div>`;
  const people = each(g.members, (m, i) => `<li>${face(m.name, i)}<div><p><b>${h(m.name)}</b><b class="${m.net < 0 ? 'bad' : m.net > 0 ? 'good' : 'muted'}">${say(m.net, m.name === 'You')}</b></p>${g.count ? line(m.paid, 0, 'Paid') + line(m.part, 1, 'Part') : ''}</div></li>`);
  const clear = g.debts.length ? each(g.debts, (d) => `<br>${h(d.from)} ${d.from === 'You' ? 'pay' : 'pays'} ${h(d.to === 'You' ? 'you' : d.to)} ${money(d.amount)}`) : '';
  return card(g.name, g.count ? `${money(g.total)} spent across ${g.count} ${g.count === 1 ? 'bill' : 'bills'}. Your part is ${money(g.part)}.` : 'No bills in these dates.', `<ul class="people">${people}</ul><p class="clear"><b>${g.debts.length ? 'To clear everything' : 'Everyone is paid up'}</b>${clear}</p>`);
}

const CSS = `
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:76px}
body{margin:0;background:var(--bg);color:var(--ink);font:500 15px/22px 'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans',sans-serif}
main{max-width:1040px;margin:0 auto;padding:20px 20px 48px}h1,h2,p,ul{margin:0;padding:0}ul{list-style:none}
.top{display:flex;align-items:center;gap:10px;margin-bottom:16px;font-weight:700}.top svg{width:36px;height:36px}.top span{margin-left:auto;color:var(--muted);font-size:13px;font-weight:500}
.hero{background:var(--hero);color:#fff;border-radius:24px;padding:24px}.hero h1{font-size:26px;line-height:32px;letter-spacing:-.02em}.hero p{color:var(--on-hero-muted)}
.hero .n{margin-top:2px;font-size:44px;line-height:52px;font-weight:800;letter-spacing:-.03em;color:#fff}.hero .ch{color:#fff;font-weight:600;font-size:14px}
.meter{margin:18px 0 12px;height:12px;border-radius:6px;background:rgba(255,255,255,.2);overflow:hidden}.meter i{display:block;height:100%;border-radius:6px;background:#fff}.meter i.over{background:#ffb08a}
.ends{display:flex;justify-content:space-between;gap:16px;font-size:13px;color:var(--on-hero-muted)}.ends b{display:block;font-size:20px;line-height:28px;color:#fff}.ends div+div{text-align:right}
nav{position:sticky;top:0;z-index:2;margin:0 -20px;padding:12px 20px;display:flex;gap:8px;overflow-x:auto;background:var(--bg);scrollbar-width:none}
nav a{flex:none;min-height:44px;padding:0 16px;display:flex;align-items:center;border-radius:22px;background:var(--surface);color:var(--ink);font-weight:600;font-size:14px;text-decoration:none}nav a:hover{background:var(--surface-hover)}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:4px 0 20px}.fact{background:var(--surface);border-radius:20px;padding:16px;display:flex;flex-direction:column;font-size:13px;line-height:18px;color:var(--muted)}.fact b{font-size:20px;line-height:28px;color:var(--ink);overflow-wrap:anywhere}
.fact.bad{background:var(--danger-soft)}.fact.good{background:var(--good-soft)}.fact.warn{background:var(--warn-soft)}.fact.bad,.fact.good,.fact.warn{color:var(--ink)}.fact.bad b{color:var(--danger)}.fact.good b{color:var(--good)}.fact.warn b{color:var(--warn)}
.sec{margin:28px 0 12px;font-size:20px;line-height:28px;font-weight:700}.card{background:var(--surface);border-radius:20px;padding:18px;margin-bottom:16px;break-inside:avoid;min-width:0}
h2{font-size:16px;line-height:22px}.about{font-size:13px;line-height:18px;color:var(--muted)}.muted{color:var(--muted)}.good{color:var(--good)}.bad{color:var(--danger)}.warn{color:var(--warn)}
.short{margin-top:10px;padding-left:20px;list-style:disc}.short li{margin-top:6px}
li.r,.r{display:flex;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid var(--line)}.r:last-child{border:0}.r>div{flex:1;min-width:0}.r p{display:flex;justify-content:space-between;gap:12px}.r small{display:flex;justify-content:space-between;gap:12px;font-size:13px;line-height:18px;color:var(--muted)}
.ic{width:40px;height:40px;flex:none;border-radius:14px;display:grid;place-items:center}.ic svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.face{width:38px;height:38px;flex:none;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:700}
.track{height:8px;margin:6px 0;border-radius:4px;background:var(--sunk)}.track i{display:block;height:100%;min-width:4px;border-radius:4px;background:var(--chart-spent)}.track i.close{background:var(--warn)}.track i.over{background:var(--danger)}
.bar{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 12px;margin-top:12px;font-variant-numeric:tabular-nums}.bar em{display:inline-block;min-width:38px;text-align:right;font-style:normal;color:var(--muted)}.bar>i{flex:0 0 100%;height:8px;margin-top:6px;border-radius:4px;background:var(--sunk)}.bar u{display:block;height:100%;min-width:4px;border-radius:4px;background:var(--chart-spent)}
.key{display:flex;gap:16px;margin-top:12px;font-size:13px;font-weight:600}.key span{display:flex;align-items:center;gap:6px}.key i{width:12px;height:12px;border-radius:3px}.s0{background:var(--chart-received)}.s1{background:var(--chart-spent)}
.say{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 12px;margin:10px 0;font-size:14px}.say span{color:var(--muted)}
.chart{display:flex;gap:8px}.axis{width:32px;height:150px;flex:none;display:flex;flex-direction:column;justify-content:space-between;text-align:right;font-size:12px;line-height:0;color:var(--muted)}
.plot{flex:1;min-width:0;display:flex;height:176px;background:linear-gradient(var(--line),var(--line)) 0 0/100% 1px no-repeat,linear-gradient(var(--line),var(--line)) 0 75px/100% 1px no-repeat,linear-gradient(var(--line),var(--line)) 0 150px/100% 1px no-repeat}
.col{flex:1 1 0;min-width:0;padding:0;border:0;background:none;color:var(--muted);font:600 12px/16px inherit;font-family:inherit;cursor:pointer;border-radius:6px}.col.on{background:var(--accent-soft);color:var(--ink)}
.bars{height:150px;display:flex;align-items:flex-end;justify-content:center;gap:2px;padding:0 8%}.bars i{flex:1 1 0;max-width:24px;border-radius:4px 4px 0 0}.lab{display:flex;justify-content:center;height:26px;padding-top:6px;font-size:12px;font-weight:600;white-space:nowrap}.lab::after{content:attr(data-l)}
.people{margin-top:6px}.people li{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}.people li>div{flex:1;min-width:0}.people p{display:flex;justify-content:space-between;gap:12px;min-height:26px}.two{display:grid;grid-template-columns:minmax(0,1fr) 104px;align-items:center;gap:12px;font-size:13px;line-height:20px;color:var(--muted)}.two i{height:8px;border-radius:0 4px 4px 0}.two span{text-align:right}
.clear{margin-top:12px;padding:12px 14px;border-radius:14px;background:var(--bg)}
.cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}.cal span{aspect-ratio:1;border-radius:3px}.cal .h0{background:var(--sunk)}.big{gap:4px;margin-top:12px}.big>i{font-style:normal;font-size:12px;text-align:center;color:var(--muted)}.big span{aspect-ratio:auto;min-height:52px;border-radius:10px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:12px;line-height:16px}.big b{min-height:16px}.cal.big .h0{background:var(--bg);color:var(--muted)}.big span:empty{background:none}
.h1{background:var(--heat-1);color:var(--on-heat-low)}.h2{background:var(--heat-2);color:var(--on-heat-low)}.h3{background:var(--heat-3);color:var(--on-heat-high)}.h4{background:var(--heat-4);color:var(--on-heat-high)}
.minis{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:20px;margin-top:14px}.mini p{display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:13px}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px;line-height:20px;font-variant-numeric:tabular-nums}th,td{padding:10px 6px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}th:first-child,td:first-child{padding-left:0;text-align:left;font-weight:600}th:last-child,td:last-child{padding-right:0}thead th{font-size:13px;color:var(--muted);font-weight:600!important}tfoot td{font-weight:700!important;border:0}
input{width:100%;height:50px;margin-top:12px;padding:0 16px;border:1.5px solid var(--field);border-radius:13px;background:var(--surface);color:var(--ink);font:500 16px inherit;font-family:inherit}input::placeholder{color:var(--muted);opacity:1}
.day{margin:16px 0 0;font-size:13px;font-weight:600;color:var(--muted)}.end{margin-top:24px;text-align:center;font-size:13px;color:var(--muted)}[hidden]{display:none!important}
@media(min-width:760px){main{padding:32px 32px 64px}.facts{grid-template-columns:repeat(4,minmax(0,1fr))}.cols{columns:2;column-gap:16px}nav{margin:0 -32px;padding:12px 32px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
@media print{nav,input,.find{display:none}body{background:#fff}.hero,.fact,.bars i,.track i,.bar u,.cal span,.ic,.face,.two i,.key i{-webkit-print-color-adjust:exact;print-color-adjust:exact}.card{border:1px solid var(--line)}}
`;

const JS = `document.querySelectorAll('.col').forEach(function(b){var go=function(){var p=b.parentNode;p.querySelectorAll('.on').forEach(function(x){x.classList.remove('on')});b.classList.add('on');var s=p.parentNode.previousElementSibling;s.children[0].textContent=b.dataset.t;s.children[1].textContent=b.dataset.v};b.onclick=go;b.onmouseenter=go});var f=document.getElementById('find');if(f)f.oninput=function(){var q=f.value.trim().toLowerCase(),n=0;document.querySelectorAll('[data-day]').forEach(function(d){var any=false;d.querySelectorAll('.r').forEach(function(r){var ok=r.textContent.toLowerCase().indexOf(q)>-1;r.hidden=!ok;if(ok){any=true;n++}});d.hidden=!any});document.getElementById('none').hidden=n>0};`;

export function reportHtml(r: Report, name: string): string {
  const l = r.liability;
  const mine = r.isGroup ? r.groups[0] : null;
  const over = !r.isGroup && r.received > 0 && r.left < 0;
  const fill = mine ? (mine.total ? mine.part / mine.total : 0) : r.received ? Math.min(1, r.spent / r.received) : 0;
  const peak = r.trend.reduce((a, t, i) => (t.amount > r.trend[a].amount ? i : a), 0);
  const busy = r.weekdays.reduce((a, w, i) => (w.amount > r.weekdays[a].amount ? i : a), 0);
  const topCat = r.categories[0]?.amount ?? 1;
  const list = (x: { name: string }[]) => (x.length > 2 ? `${x.length} people` : x.map((p) => p.name).join(', '));
  const days = [...new Set(r.entries.map((e) => e.date))];
  const bf = r.before;
  const facts = [
    r.categories[0] ? fact('Most went on', r.categories[0].name, `${money(r.categories[0].amount)}, ${percent(r.categories[0].share)}`) : '',
    fact('Each day, on average', money(r.perDay), r.count ? `Most: ${r.trend[peak].title}` : 'No spending'),
    ...(r.scope === 'mine' ? [] : [fact('You owe', money(l.owe), l.owe ? `To ${list(l.people.filter((p) => p.amount < 0))}` : 'Nothing to pay', l.owe ? 'bad' : ''), fact('You get back', money(l.get), l.get ? `From ${list(l.people.filter((p) => p.amount > 0))}` : 'Nobody owes you', l.get ? 'good' : '')]),
    r.scope === 'mine' && l.bills.length ? fact('Bills, next 30 days', money(l.billsTotal), l.bills.map((b) => b.name).join(', '), 'warn') : '',
  ].join('');
  const links = [['over', 'Overview'], ...(r.count ? [['spend', 'Spending']] : []), ...(l.people.length || l.bills.length || r.groups.length ? [['owes', r.scope === 'mine' ? 'Bills' : 'Who owes']] : []), ...(r.count ? [['cal', 'Calendar'], ['all', 'Every entry']] : [])];
  const overview = [
    card('In short', '', `<ul class="short">${each(r.short.slice(r.count ? 1 : 0), (x) => `<li>${h(x)}</li>`)}</ul>`),
    !r.isGroup && r.flow.length ? card('Money in and out', 'Tap a month to see its amounts.', chart(r.flow.map((m) => ({ label: monthAbbr(m.key), title: `${monthAbbr(m.key)} ${m.key.slice(0, 4)}`, values: [m.received, m.spent] })), ['Received', 'Spent'], r.flow.length - 1)) : '',
    r.parts.length > 1 ? card('Personal and groups', 'Only yours, and your part of each group.', bars(r.parts)) : '',
    r.budget ? card('Your budget', `${money(r.budget.spent)} of ${money(r.budget.total)} used. Personal spending only.`, `<div class="track"><i class="${r.budget.tone}" style="width:${Math.min(100, r.budget.percent)}%"></i></div>${each(r.budget.limits, (x) => `<div class="r">${icon(x.name)}<div><p><b>${h(x.name)}</b><b class="${{ ok: 'muted', close: 'warn', over: 'bad' }[x.tone]}">${h(x.text)}</b></p><div class="track"><i class="${x.tone}" style="width:${Math.min(100, x.percent)}%"></i></div><small><span>${money(x.used)} of ${money(x.limit)}</span></small></div></div>`)}`) : '',
  ].join('');
  const spending = !r.count ? '' : `<p class="sec" id="spend" role="heading" aria-level="2">Spending</p><div class="cols">${[
    card('Where it went', bf ? `Compared with ${bf.text}.` : 'Biggest kind of spending first.', each(r.categories, (x) => `<div class="r">${icon(x.name)}<div><p><b>${h(x.name)}</b><b>${money(x.amount)}</b></p><div class="track"><i style="width:${((x.amount / topCat) * 100).toFixed(1)}%"></i></div><small><span>${percent(x.share)} of total, ${x.count} ${x.count === 1 ? 'time' : 'times'}</span><span>${x.before === null ? '' : change(x.amount, x.before)}</span></small></div></div>`)),
    card({ day: 'Day by day', week: 'Week by week', month: 'Month by month' }[r.step], `About ${money(r.perDay)} a day.`, chart(r.trend.map((t) => ({ label: t.label, title: t.title, values: [t.amount] })), ['Spent'], peak)),
    card('Biggest expenses', 'A repeating one shows once.', each(r.top, (t) => `<div class="r">${icon(t.category)}<div><p><b>${h(t.title)}</b><b>${money(t.amount)}</b></p><small>${h([fullDate(t.date), t.group].filter(Boolean).join(', '))}</small></div></div>`)),
    card('How it was paid', '', bars(r.methods)),
    r.days >= 14 ? card('Busiest days of the week', 'Average spent on each day.', chart(r.weekdays.map((w) => ({ label: w.name, title: w.name, values: [w.amount] })), ['Spent'], busy)) : '',
  ].join('')}</div>`;
  const owes = links.some(([id]) => id === 'owes') ? `<p class="sec" id="owes" role="heading" aria-level="2">${r.scope === 'mine' ? 'Bills' : 'Who owes'}</p><div class="cols">${[
    r.scope === 'mine' ? '' : card('Between you and friends', `As of ${fullDate(today())}, whatever dates this report covers.`, l.people.length ? each(l.people, (p, i) => `<div class="r">${face(p.name, i + 1)}<div><p><b>${h(p.amount < 0 ? `You owe ${p.name}` : `${p.name} owes you`)}</b><b class="${p.amount < 0 ? 'bad' : 'good'}">${money(Math.abs(p.amount))}</b></p><small>${h(p.group)}</small></div></div>`) : '<p>Nobody owes you anything, and you owe nobody.</p>'),
    l.bills.length ? card('Your own bills', `${money(l.billsTotal)} due in the next 30 days.`, each(l.bills, (b) => `<div class="r">${icon('Bills')}<div><p><b>${h(b.name)}</b><b>${money(b.amount)}</b></p><small>Due ${fullDate(b.due)}</small></div></div>`)) : '',
    each(r.groups, group),
  ].join('')}</div>` : '';
  const months = r.months.length > 1 && !r.isGroup ? card('Month by month', 'Money received, spent and left over.', `<div class="scroll" tabindex="0" role="region" aria-label="Month by month"><table><thead><tr><th>Month</th><th>Received</th><th>Spent</th><th>Left</th></tr></thead><tbody>${each([...r.months].reverse(), (m) => `<tr><td>${monthAbbr(m.key)} ${m.key.slice(0, 4)}</td><td>${money(m.received)}</td><td>${money(m.spent)}</td><td>${signed(m.left)}</td></tr>`)}</tbody><tfoot><tr><td>Total</td><td>${money(r.received)}</td><td>${money(r.spent)}</td><td>${signed(r.left)}</td></tr></tfoot></table></div>`, true) : '';
  const calendar = !r.count ? '' : `<p class="sec" id="cal" role="heading" aria-level="2">Calendar</p>${r.calendar.length === 1 ? card(r.calendar[0].title, 'Darker days are the ones with more spending.', month(r.calendar[0], true)) : card('Every month', 'Each square is a day. Darker means more spent.', `<div class="minis">${each(r.calendar, (m) => month(m, false))}</div>`)}${months}`;
  const entries = !r.count ? '' : `<p class="sec" id="all" role="heading" aria-level="2">Every entry</p><section class="card"><label class="find"><span class="about">${r.entries.length} entries, newest first.${r.scope === 'all' ? ' Group bills show your part only.' : ''}</span><input id="find" type="search" placeholder="Search entries" autocomplete="off"></label><p id="none" class="about" style="padding:16px 0" hidden>Nothing found. Try a different word.</p>${each(days, (d) => `<div data-day><p class="day">${fullDate(d)}</p>${each(r.entries.filter((e) => e.date === d), (e) => `<div class="r">${icon(e.category, e.kind === 'income')}<div><p><b>${h(e.title)}</b><b class="${e.kind === 'income' ? 'good' : ''}">${e.kind === 'income' ? '+' : ''}${money(e.amount)}</b></p><small>${h([e.category, r.isGroup ? `${e.paidBy === name ? 'You' : e.paidBy} paid` : e.group ?? e.method].filter(Boolean).join(', '))}</small></div></div>`)}</div>`)}</section>`;
  return `<!doctype html>
<html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline'"><meta name="color-scheme" content="light dark"><title>${h(`${r.who}, ${r.rangeText}`)}</title>
<style>:root{${vars('light')}}@media(prefers-color-scheme:dark){:root{${vars('dark')}}}@media print{:root{${vars('light')}}}${CSS}</style></head><body><main id="over">
<div class="top"><svg viewBox="0 0 56 56" role="img" aria-label="FinMate"><rect width="56" height="56" rx="16" fill="#172554"/><path d="M19 42V15h20M19 28h9" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M29 28h8" stroke="#2BB8A6" stroke-width="7" stroke-linecap="round"/></svg>FinMate<span>Made for ${h(name)}, ${fullDate(today())}</span></div>
<header class="hero"><h1>${h(r.who)}</h1><p>${h(r.rangeText)}. ${h(r.about)}</p><p style="margin-top:14px">${h(r.subject)} spent</p><p class="n">${money(r.spent)}</p>${bf ? `<p class="ch">${bf.diff === 0 ? 'Same as' : `${money(Math.abs(bf.diff))} ${bf.diff > 0 ? 'more' : 'less'} than`} ${h(bf.text)}</p>` : ''}
${mine || r.received ? `<div class="meter"><i class="${over ? 'over' : ''}" style="width:${(fill * 100).toFixed(0)}%"></i></div><div class="ends"><div>${mine ? 'Your part' : 'You received'}<b>${money(mine ? mine.part : r.received)}</b></div><div>${mine ? 'You paid' : over ? 'Spent more than you got' : 'Left over'}<b>${money(Math.abs(mine ? mine.paid : r.left))}</b></div></div>` : ''}</header>
<nav aria-label="Parts of this report">${each(links, ([id, t]) => `<a href="#${id}">${t}</a>`)}</nav><div class="facts">${facts}</div><div class="cols">${overview}</div>${spending}${owes}${calendar}${entries}
<p class="end">Made with FinMate. This page works without internet.</p></main><script>${JS}</script></body></html>`;
}
