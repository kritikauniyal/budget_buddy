import { Document, Font, Page, Path, pdf, Rect, StyleSheet, Svg, Text, View } from '@react-pdf/renderer';
import devanagari from '@expo-google-fonts/noto-sans-devanagari/500Medium/NotoSansDevanagari_500Medium.ttf?url';
import medium from '@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf?url';
import bold from '@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf?url';
import heavy from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf?url';
import type { ReactNode } from 'react';
import tokens from '../../tokens/tokens.json';
import { styleFor } from '../lib/categories';
import { fullDate, monthAbbr, today } from '../lib/dates';
import { iconPath } from '../lib/iconPaths';
import { compact, money, percent } from '../lib/money';
import type { CalendarMonth, GroupRow, Report } from '../lib/report';

Font.register({ family: 'Jakarta', fonts: [{ src: medium, fontWeight: 500 }, { src: bold, fontWeight: 700 }, { src: heavy, fontWeight: 800 }] });
Font.register({ family: 'Deva', fonts: [500, 700, 800].map((fontWeight) => ({ src: devanagari, fontWeight })) });
Font.registerHyphenationCallback((w) => [w]);

const c = Object.fromEntries(Object.entries(tokens.color).map(([k, v]) => [k, v.light])) as Record<keyof typeof tokens.color, string>;
const LINE = '#C9D1DE';
const HEAT = ['#F1F4F8', c['heat-1'], c['heat-2'], c['heat-3'], c['heat-4']];
const HEAT_INK = [c.muted, c['on-heat-low'], c['on-heat-low'], c['on-heat-high'], c['on-heat-high']];

const s = StyleSheet.create({
  page: { paddingTop: 66, paddingBottom: 52, paddingHorizontal: 40, fontFamily: ['Jakarta', 'Deva'], fontWeight: 500, fontSize: 10, lineHeight: 1.45, color: c.ink },
  head: { position: 'absolute', top: 26, left: 40, right: 40, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', fontSize: 9, color: c.muted },
  foot: { position: 'absolute', top: 802, left: 40, right: 40, flexDirection: 'row', justifyContent: 'space-between', fontSize: 9, color: c.muted },
  h2: { fontSize: 14, fontWeight: 800, lineHeight: 1.3 },
  about: { color: c.muted, marginTop: 1, marginBottom: 9 },
  block: { marginBottom: 18 },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  b: { fontWeight: 700 },
  th: { fontSize: 9, fontWeight: 700, color: c.muted, paddingVertical: 5 },
  td: { paddingVertical: 4 },
  tr: { flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: LINE },
});

const signed = (n: number) => `${n < 0 ? '-' : ''}${money(Math.abs(n))}`;
const Block = ({ title, about, children }: { title: string; about: string; children: ReactNode }) => <View style={s.block} wrap={false}><Text style={s.h2}>{title}</Text><Text style={s.about}>{about}</Text>{children}</View>;

interface Col<T> { head: string; w: number; right?: boolean; cell: (r: T) => string; color?: (r: T) => string | undefined; bold?: boolean }
const box = <T,>(x: Col<T>) => ({ width: `${x.w}%`, paddingRight: x.right ? 0 : 8, textAlign: x.right ? 'right' as const : 'left' as const });
const HeadRow = <T,>({ cols }: { cols: Col<T>[] }) => <View style={[s.tr, { borderBottomColor: c.ink }]}>{cols.map((x) => <Text key={x.head} style={[s.th, box(x)]}>{x.head}</Text>)}</View>;
const BodyRow = <T,>({ cols, row }: { cols: Col<T>[]; row: T }) => <View style={s.tr} wrap={false}>{cols.map((x) => <Text key={x.head} style={[s.td, box(x), { fontWeight: x.bold ? 700 : 500, color: x.color?.(row) ?? c.ink }]}>{x.cell(row)}</Text>)}</View>;
function Table<T>({ cols, rows, foot }: { cols: Col<T>[]; rows: T[]; foot?: string[] }) {
  return (
    <View>
      <HeadRow cols={cols} />
      {rows.map((r, i) => <BodyRow key={i} cols={cols} row={r} />)}
      {foot && <View style={s.row} wrap={false}>{foot.map((f, i) => <Text key={cols[i].head} style={[s.td, box(cols[i]), s.b]}>{f}</Text>)}</View>}
    </View>
  );
}

const Key = ({ items }: { items: [string, string][] }) => <View style={[s.row, { marginBottom: 6 }]}>{items.map(([name, color]) => <View key={name} style={[s.row, { alignItems: 'center', marginRight: 16 }]}><View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color, marginRight: 5 }} /><Text>{name}</Text></View>)}</View>;

const nice = (max: number) => { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= max) ?? max; };
function Columns({ data, colors, height = 104, max = 16, numbers }: { data: { label: string; values: number[] }[]; colors: string[]; height?: number; max?: number; numbers?: boolean }) {
  const top = nice(Math.max(...data.flatMap((d) => d.values), 1));
  const every = Math.ceil(data.length / max);
  return (
    <View style={s.row}>
      <View style={{ width: 32, height, justifyContent: 'space-between', paddingRight: 6 }}>{[top, top / 2, 0].map((v) => <Text key={v} style={{ fontSize: 9, lineHeight: 1, textAlign: 'right', color: c.muted, marginVertical: -4 }}>{compact(v)}</Text>)}</View>
      <View style={{ flex: 1 }}>
        <View style={{ height, position: 'relative' }}>
          {[0, 0.5, 1].map((y) => <View key={y} style={{ position: 'absolute', left: 0, right: 0, top: y * height, borderTopWidth: 0.75, borderTopColor: LINE }} />)}
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height, flexDirection: 'row', alignItems: 'flex-end' }}>
            {data.map((d, i) => <View key={i} style={{ flex: 1, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: 1 }}>{d.values.map((v, j) => <View key={j} style={{ flex: 1, maxWidth: 22, marginHorizontal: 0.75 }}>{numbers && !!v && <Text style={{ fontSize: 9, lineHeight: 1.2, textAlign: 'center', marginHorizontal: -6 }}>{compact(v)}</Text>}<View style={{ height: v ? Math.max(1.5, (v / top) * (height - (numbers ? 14 : 0))) : 0, backgroundColor: colors[j], borderTopLeftRadius: 2.5, borderTopRightRadius: 2.5 }} /></View>)}</View>)}
          </View>
        </View>
        <View style={[s.row, { marginTop: 4 }]}>{data.map((d, i) => <Text key={i} style={{ flex: 1, fontSize: 9, textAlign: 'center', color: c.muted }}>{i % every === 0 ? d.label : ''}</Text>)}</View>
      </View>
    </View>
  );
}

function BigCalendar({ m }: { m: CalendarMonth }) {
  const cells = [...Array.from({ length: m.offset }, () => null), ...m.days];
  while (cells.length % 7) cells.push(null);
  return (
    <View>
      <View style={s.row}>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <Text key={d} style={[s.th, { flex: 1, textAlign: 'center' }]}>{d}</Text>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => <View key={w} style={s.row}>{cells.slice(w * 7, w * 7 + 7).map((d, i) => <View key={i} style={{ flex: 1, height: 34, margin: 1.5, borderRadius: 4, padding: 4, justifyContent: 'space-between', backgroundColor: d ? HEAT[d.level] : 'transparent' }}>{d && <><Text style={{ fontSize: 9, lineHeight: 1, color: HEAT_INK[d.level] }}>{Number(d.date.slice(8))}</Text><Text style={{ fontSize: 10, lineHeight: 1, fontWeight: 700, textAlign: 'right', color: HEAT_INK[d.level] }}>{d.spent ? money(Math.round(d.spent)) : ''}</Text></>}</View>)}</View>)}
    </View>
  );
}

function SmallCalendar({ m }: { m: CalendarMonth }) {
  return (
    <View style={{ width: '25%', padding: 6 }} wrap={false}>
      <View style={[s.between, { marginBottom: 3 }]}><Text style={s.b}>{monthAbbr(m.key)} {m.key.slice(0, 4)}</Text><Text>{compact(m.spent)}</Text></View>
      <Svg viewBox="0 0 70 60" preserveAspectRatio="xMinYMin meet" style={{ width: '100%', height: 72 }}>{m.days.map((d, i) => { const at = i + m.offset; return <Rect key={d.date} x={(at % 7) * 10} y={Math.floor(at / 7) * 10} width={9} height={9} rx={1.5} fill={d.level ? HEAT[d.level] : '#E3E8F0'} />; })}</Svg>
    </View>
  );
}
const HeatKey = () => <View style={[s.row, { alignItems: 'center', marginTop: 6 }]}><Text style={{ color: c.muted, marginRight: 5 }}>Less</Text>{HEAT.slice(1).map((h) => <View key={h} style={{ width: 11, height: 11, borderRadius: 2, backgroundColor: h, marginRight: 2 }} />)}<Text style={{ color: c.muted, marginLeft: 3 }}>More spent</Text></View>;

const TINTS = ['#2352D8', '#8F3B6B', '#0F766E', '#8F6200', '#6547BF', '#B8480F'];
const SOFT = '#CBD5EE';
const TRACK = '#E3E8F0';
const change = (now: number, before: number) => (now === before ? 'Same' : before === 0 ? 'New' : `${money(Math.abs(now - before))} ${now > before ? 'more' : 'less'}`);

const Icon = ({ name, size = 22, income }: { name: string; size?: number; income?: boolean }) => <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: income ? '#0B6B61' : styleFor(name).color, alignItems: 'center', justifyContent: 'center' }}><Svg viewBox="0 0 24 24" style={{ width: size * 0.54, height: size * 0.54 }}><Path d={iconPath(name, income)} fill="none" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg></View>;
const Face = ({ name, i, size = 22 }: { name: string; i: number; size?: number }) => <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: TINTS[i % TINTS.length], alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#FFFFFF', fontWeight: 700, fontSize: size * 0.45, lineHeight: 1 }}>{name[0]?.toUpperCase()}</Text></View>;
const Track = ({ share, color = c['chart-spent'], h = 5 }: { share: number; color?: string; h?: number }) => <View style={{ height: h, borderRadius: h / 2, backgroundColor: TRACK }}><View style={{ height: h, borderRadius: h / 2, width: `${Math.max(1.5, Math.min(100, share * 100))}%`, backgroundColor: color }} /></View>;
const Two = ({ children }: { children: ReactNode }) => <View style={[s.row, { gap: 22 }]} wrap={false}>{children}</View>;
const Half = ({ children }: { children: ReactNode }) => <View style={{ flex: 1, minWidth: 0 }}>{children}</View>;
const Line = ({ lead, title, note, value, color, last }: { lead: ReactNode; title: string; note?: string; value: string; color?: string; last?: boolean }) => <View style={[s.row, { alignItems: 'center', gap: 8, paddingVertical: 5, borderBottomWidth: last ? 0 : 0.75, borderBottomColor: LINE }]}>{lead}<View style={{ flex: 1 }}><Text style={[s.b, { maxLines: 1, textOverflow: 'ellipsis' }]}>{title}</Text>{!!note && <Text style={{ fontSize: 9, lineHeight: 1.35, color: c.muted, maxLines: 1, textOverflow: 'ellipsis' }}>{note}</Text>}</View><Text style={[s.b, { color: color ?? c.ink }]}>{value}</Text></View>;
const Fact = ({ label, value, note, bg = c.bg, ink = c.ink }: { label: string; value: string; note: string; bg?: string; ink?: string }) => <View style={{ flex: 1, backgroundColor: bg, borderRadius: 9, paddingVertical: 9, paddingHorizontal: 11 }}><Text style={{ fontSize: 9 }}>{label}</Text><Text style={{ fontSize: 15, lineHeight: 1.35, fontWeight: 800, letterSpacing: -0.2, color: ink, maxLines: 1, textOverflow: 'ellipsis' }}>{value}</Text><Text style={{ fontSize: 9, color: c.muted, maxLines: 1, textOverflow: 'ellipsis' }}>{note}</Text></View>;

function Cover({ r }: { r: Report }) {
  const mine = r.isGroup ? r.groups[0] : null;
  const over = !r.isGroup && r.received > 0 && r.left < 0;
  const fill = mine ? (mine.total ? mine.part / mine.total : 0) : r.received ? Math.min(1, r.spent / r.received) : 0;
  const ends = mine ? [['Your part', money(mine.part)], ['You paid', money(mine.paid)]] : [['You received', money(r.received)], [over ? 'Spent more than you got' : 'Left over', money(Math.abs(r.left))]];
  return (
    <View style={{ backgroundColor: c.hero, borderRadius: 16, padding: 20, marginBottom: 12, color: '#FFFFFF' }}>
      <View style={s.between}>
        <View style={{ flex: 1, paddingRight: 20 }}>
          <Text style={{ fontSize: 22, lineHeight: 1.2, fontWeight: 800, letterSpacing: -0.4 }}>{r.who}</Text>
          <Text style={{ color: SOFT, marginTop: 3 }}>{r.rangeText}</Text>
          <Text style={{ color: SOFT }}>{r.about}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ color: SOFT }}>{r.subject} spent</Text>
          <Text style={{ fontSize: 30, lineHeight: 1.2, fontWeight: 800, letterSpacing: -0.7 }}>{money(r.spent)}</Text>
          {r.before && <Text style={{ fontSize: 9, fontWeight: 700 }}>{r.before.diff === 0 ? 'Same as' : `${money(Math.abs(r.before.diff))} ${r.before.diff > 0 ? 'more' : 'less'} than`} {r.before.text}</Text>}
        </View>
      </View>
      {(!!r.received || !!mine) && <>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: '#45517A', marginTop: 14, marginBottom: 8 }}><View style={{ height: 8, borderRadius: 4, width: `${Math.max(1, fill * 100)}%`, backgroundColor: over ? '#FFB08A' : '#FFFFFF' }} /></View>
        <View style={s.between}>{ends.map(([k, v], i) => <View key={k} style={{ alignItems: i ? 'flex-end' : 'flex-start' }}><Text style={{ fontSize: 9, color: SOFT }}>{k}</Text><Text style={{ fontSize: 14, lineHeight: 1.3, fontWeight: 800 }}>{v}</Text></View>)}</View>
      </>}
    </View>
  );
}

function Facts({ r }: { r: Report }) {
  const l = r.liability;
  const names = (x: { name: string }[]) => (x.length > 2 ? `${x.length} people` : x.map((p) => p.name).join(', '));
  const peak = r.trend.reduce((a, t) => (t.amount > a.amount ? t : a), r.trend[0]);
  const top = r.categories[0];
  return (
    <View style={[s.row, { gap: 8, marginBottom: 18 }]}>
      {top && <Fact label="Most went on" value={top.name} note={`${money(top.amount)}, ${percent(top.share)}`} />}
      <Fact label="Each day, on average" value={money(r.perDay)} note={r.step === 'day' && peak?.amount ? `Most: ${peak.title}` : `Over ${r.days} days`} />
      {r.scope !== 'mine' && <Fact label="You owe" value={money(l.owe)} note={l.owe ? `To ${names(l.people.filter((p) => p.amount < 0))}` : 'Nothing to pay'} bg={l.owe ? c['danger-soft'] : c.bg} ink={l.owe ? c.danger : c.ink} />}
      {r.scope !== 'mine' && <Fact label="You get back" value={money(l.get)} note={l.get ? `From ${names(l.people.filter((p) => p.amount > 0))}` : 'Nobody owes you'} bg={l.get ? c['good-soft'] : c.bg} ink={l.get ? c.good : c.ink} />}
      {r.scope === 'mine' && <Fact label="Bills, next 30 days" value={money(l.billsTotal)} note={l.bills.length ? names(l.bills) : 'None coming up'} bg={l.bills.length ? c['warn-soft'] : c.bg} ink={l.bills.length ? c.warn : c.ink} />}
    </View>
  );
}

function Owing({ r }: { r: Report }) {
  const l = r.liability;
  const people = r.scope === 'mine' ? null : <Block title="Between you and friends" about={`As of ${fullDate(today())}, whatever the dates.`}>{l.people.length ? l.people.map((p, i) => <Line key={p.group + p.name} last={i === l.people.length - 1} lead={<Face name={p.name} i={i + 1} />} title={p.amount < 0 ? `You owe ${p.name}` : `${p.name} owes you`} note={p.group} value={money(Math.abs(p.amount))} color={p.amount < 0 ? c.danger : c.good} />) : <Text>Nobody owes you anything, and you owe nobody.</Text>}</Block>;
  const bills = l.bills.length ? <Block title="Your own bills" about={`${money(l.billsTotal)} due in the next 30 days.`}>{l.bills.map((b, i) => <Line key={b.name + b.due} last={i === l.bills.length - 1} lead={<Icon name="Bills" />} title={b.name} note={`Due ${fullDate(b.due)}`} value={money(b.amount)} />)}</Block> : null;
  if (people && bills && l.people.length < 12 && l.bills.length < 12) return <Two><Half>{people}</Half><Half>{bills}</Half></Two>;
  return <>{people}{bills}</>;
}

function Categories({ r, fresh }: { r: Report; fresh: boolean }) {
  const top = r.categories[0]?.amount ?? 1;
  return (
    <View style={s.block} break={fresh && r.categories.length > 6} wrap={r.categories.length > 6}>
      <View wrap={false} minPresenceAhead={60}><Text style={s.h2}>Where it went</Text><Text style={[s.about, { marginBottom: 4 }]}>{r.before ? `Biggest first. The last column compares with ${r.before.text}.` : 'Biggest first. The last column is the average each time.'}</Text></View>
      {r.categories.map((x) => (
        <View key={x.name} wrap={false} style={[s.row, { alignItems: 'center', gap: 9, paddingVertical: 4, borderBottomWidth: 0.75, borderBottomColor: LINE }]}>
          <Icon name={x.name} />
          <View style={{ width: 88 }}><Text style={s.b}>{x.name}</Text><Text style={{ fontSize: 9, lineHeight: 1.3, color: c.muted }}>{x.count} {x.count === 1 ? 'time' : 'times'}</Text></View>
          <View style={{ flex: 1 }}><Track share={x.amount / top} h={7} /></View>
          <Text style={{ width: 32, textAlign: 'right', color: c.muted }}>{percent(x.share)}</Text>
          <Text style={[s.b, { width: 62, textAlign: 'right' }]}>{money(x.amount)}</Text>
          <Text style={{ width: 84, textAlign: 'right', color: c.muted }}>{x.before === null ? money(Math.round(x.amount / x.count)) : change(x.amount, x.before)}</Text>
        </View>
      ))}
      <View style={[s.row, { paddingTop: 6, gap: 9 }]} wrap={false}><Text style={[s.b, { flex: 1 }]}>Total, {r.count} {r.count === 1 ? 'entry' : 'entries'}</Text><Text style={[s.b, { width: 80, textAlign: 'right' }]}>{money(r.spent)}</Text><Text style={[s.b, { width: 84, textAlign: 'right' }]}>{r.before ? change(r.spent, r.before.spent) : money(Math.round(r.spent / Math.max(1, r.count)))}</Text></View>
    </View>
  );
}

function GroupBlock({ g }: { g: GroupRow }) {
  const top = Math.max(...g.members.flatMap((m) => [m.paid, m.part]), 1);
  const bar = (v: number, color: string, what: string) => <View style={[s.row, { alignItems: 'center', gap: 8, marginTop: 2 }]}><View style={{ flex: 1, height: 5 }}>{!!v && <View style={{ height: 5, borderTopRightRadius: 2.5, borderBottomRightRadius: 2.5, width: `${Math.max(1, (v / top) * 100)}%`, backgroundColor: color }} />}</View><Text style={{ width: 70, fontSize: 9, lineHeight: 1.2, textAlign: 'right', color: c.muted }}>{what} {money(v)}</Text></View>;
  return (
    <View style={[s.block, { borderWidth: 0.75, borderColor: LINE, borderRadius: 12, padding: 14 }]} wrap={false}>
      <Text style={s.h2}>{g.name}</Text>
      <Text style={[s.about, { marginBottom: 5 }]}>{g.count ? `${money(g.total)} across ${g.count} ${g.count === 1 ? 'bill' : 'bills'}. Your part is ${money(g.part)}.` : 'No bills in these dates.'}</Text>
      {g.members.map((m, i) => (
        <View key={m.id} style={[s.row, { gap: 8, paddingVertical: 5, borderTopWidth: 0.75, borderTopColor: LINE }]}>
          <Face name={m.name} i={i} />
          <View style={{ flex: 1 }}>
            <View style={s.between}><Text style={s.b}>{m.name}</Text><Text style={[s.b, { color: m.net < 0 ? c.danger : m.net > 0 ? c.good : c.muted }]}>{m.net < 0 ? `${m.name === 'You' ? 'Owe' : 'Owes'} ${money(-m.net)}` : m.net > 0 ? `${m.name === 'You' ? 'Get' : 'Gets'} ${money(m.net)}` : 'Paid up'}</Text></View>
            {!!g.count && <>{bar(m.paid, c['chart-received'], 'Paid')}{bar(m.part, c['chart-spent'], 'Part')}</>}
          </View>
        </View>
      ))}
      <View style={{ marginTop: 6, borderRadius: 8, backgroundColor: c.bg, paddingVertical: 7, paddingHorizontal: 10 }}><Text><Text style={s.b}>{g.debts.length ? 'To clear everything: ' : 'Everyone is paid up.'}</Text>{g.debts.map((d) => `${d.from} ${d.from === 'You' ? 'pay' : 'pays'} ${d.to === 'You' ? 'you' : d.to} ${money(d.amount)}`).join(', ')}</Text></View>
    </View>
  );
}

const EntryLine = ({ x, r, name, tight }: { x: Report['entries'][number]; r: Report; name: string; tight?: boolean }) => (
    <View wrap={false} style={[s.row, { alignItems: 'center', gap: 9, height: tight ? 20.5 : 26, borderBottomWidth: 0.75, borderBottomColor: LINE }]}>
      <Icon name={x.category} income={x.kind === 'income'} size={tight ? 16 : 19} />
      <Text style={[s.b, { flex: 1, maxLines: 1, textOverflow: 'ellipsis' }]}>{x.title}</Text>
      <Text style={{ width: 78, color: c.muted, maxLines: 1, textOverflow: 'ellipsis' }}>{x.category}</Text>
      <Text style={{ width: 92, color: c.muted, maxLines: 1, textOverflow: 'ellipsis' }}>{r.isGroup ? `${x.paidBy === name ? 'You' : x.paidBy} paid` : x.group ?? x.method}</Text>
      <Text style={{ width: 70, color: c.muted }}>{fullDate(x.date)}</Text>
      <Text style={[s.b, { width: 66, textAlign: 'right', color: x.kind === 'income' ? c.good : c.ink }]}>{x.kind === 'income' ? '+' : ''}{money(x.amount)}</Text>
    </View>
);

const pairs = <T,>(list: T[]) => Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2));

export function ReportDocument({ r, name }: { r: Report; name: string }) {
  const tone = { ok: c.muted, close: c.warn, over: c.danger };
  const fill = { ok: c['chart-spent'], close: c.warn, over: c.danger };
  const months = Array.from({ length: Math.ceil(r.months.length / 24) }, (_, i) => r.months.slice(i * 24, i * 24 + 24));
  const few = r.entries.length <= 40;
  const pages = Array.from({ length: few ? 0 : Math.ceil(r.entries.length / 26) }, (_, i) => r.entries.slice(i * 26, i * 26 + 26));
  const wideCharts = r.flow.length > 8 || r.trend.length > 31;
  const flow = !r.isGroup && <Block title="Money in and out" about={r.singleMonth ? 'The last few months.' : 'Received and spent each month.'}><Key items={[['Received', c['chart-received']], ['Spent', c['chart-spent']]]} /><Columns height={96} numbers={r.flow.length <= 6 && wideCharts} data={r.flow.map((m) => ({ label: monthAbbr(m.key), values: [m.received, m.spent] }))} colors={[c['chart-received'], c['chart-spent']]} /></Block>;
  const trend = <Block title={{ day: 'Spending day by day', week: 'Spending week by week', month: 'Spending month by month' }[r.step]} about={`About ${money(r.perDay)} a day.`}><View style={{ height: flow && !wideCharts ? 20.5 : 0 }} /><Columns height={96} max={!wideCharts && flow ? 8 : 16} data={r.trend.map((t) => ({ label: t.label, values: [t.amount] }))} colors={[c['chart-spent']]} /></Block>;
  const paid = <Block title="How it was paid" about="UPI, cash, cards and transfers.">{r.methods.map((m) => <View key={m.name} style={{ marginBottom: 7 }}><View style={[s.between, { marginBottom: 2 }]}><Text>{m.name}</Text><Text><Text style={s.b}>{money(m.amount)}</Text>  {percent(m.share)}</Text></View><Track share={m.amount / r.methods[0].amount} /></View>)}</Block>;
  const week = r.days >= 14 && <Block title="Busiest days of the week" about="Average spent on each day."><Columns height={96} numbers data={r.weekdays.map((w) => ({ label: w.name, values: [w.amount] }))} colors={[c['chart-spent']]} /></Block>;
  const budget = r.budget && <Block title="Your budget" about={`${money(r.budget.spent)} of ${money(r.budget.total)} used. Personal spending only.`}><Track share={r.budget.percent / 100} color={fill[r.budget.tone]} h={8} /><View style={{ height: 6 }} />{r.budget.limits.map((x) => <View key={x.name} style={[s.row, { alignItems: 'center', gap: 8, paddingVertical: 4 }]}><Icon name={x.name} /><View style={{ flex: 1 }}><View style={[s.between, { marginBottom: 2 }]}><Text style={s.b}>{x.name}</Text><Text style={[s.b, { color: tone[x.tone] }]}>{x.text}</Text></View><Track share={x.percent / 100} color={fill[x.tone]} /></View></View>)}</Block>;
  const parts = r.parts.length > 1 && <Block title="Personal and groups" about="Only yours, and your part of each group.">{r.parts.map((m) => <View key={m.name} style={{ marginBottom: 7 }}><View style={[s.between, { marginBottom: 2 }]}><Text>{m.name}</Text><Text><Text style={s.b}>{money(m.amount)}</Text>  {percent(m.share)}</Text></View><Track share={m.amount / Math.max(...r.parts.map((p) => p.amount))} /></View>)}</Block>;
  const top = <Block title="Biggest expenses" about="A repeating one shows once.">{r.top.slice(0, 6).map((t, i, l) => <Line key={t.id} last={i === l.length - 1} lead={<Icon name={t.category} />} title={t.title} note={[fullDate(t.date), t.group].filter(Boolean).join(', ')} value={money(t.amount)} />)}</Block>;
  const side = (a: ReactNode, b: ReactNode) => (a && b ? <Two><Half>{a}</Half><Half>{b}</Half></Two> : <>{a}{b}</>);
  const frame = (
    <>
      <View style={s.head} fixed><View style={[s.row, { alignItems: 'center' }]}><Svg viewBox="0 0 56 56" style={{ width: 20, height: 20, marginRight: 7 }}><Rect width={56} height={56} rx={16} fill="#172554" /><Path d="M19 42V15h20M19 28h9" fill="none" stroke="#FFFFFF" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" /><Path d="M29 28h8" stroke="#2BB8A6" strokeWidth={7} strokeLinecap="round" /></Svg><Text style={[s.b, { fontSize: 11, color: c.ink }]}>FinMate</Text></View><Text>{r.who}, {r.rangeText}</Text></View>
      <View style={s.foot} fixed><Text>Made for {name} on {fullDate(today())}</Text><Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} /></View>
    </>
  );
  return (
    <Document title={`FinMate ${r.who}, ${r.rangeText}`} author="FinMate" language="en-IN">
      <Page size="A4" style={s.page}>
        {frame}
        <Cover r={r} />
        <Facts r={r} />
        {!r.count && <Text style={{ marginBottom: 18 }}>There is no spending in these dates.</Text>}
        {!!r.count && (wideCharts ? <>{flow}{trend}</> : side(flow, trend))}
        <Owing r={r} />
        {!!r.count && <>
          <Categories r={r} fresh={!wideCharts} />
          {side(budget || parts, paid)}
          {pairs(r.groups).map((two) => <View key={two[0].id}>{side(<GroupBlock g={two[0]} />, two[1] && <GroupBlock g={two[1]} />)}</View>)}
          {side(top, (week || (budget && parts)) && <>{week}{budget && parts}</>)}
          {r.calendar.length === 1
            ? <Block title={`${r.calendar[0].title}, day by day`} about="Darker days are the ones with more spending."><BigCalendar m={r.calendar[0]} /><HeatKey /></Block>
            : <Block title="Every month at a glance" about={`Each square is a day. Darker means more spent.${r.months.length > 24 ? ' Showing the last 24 months.' : ''}`}><View style={[s.row, { flexWrap: 'wrap', marginHorizontal: -6 }]}>{r.calendar.map((m) => <SmallCalendar key={m.key} m={m} />)}</View><HeatKey /></Block>}
          {r.months.length > 1 && !r.isGroup && months.map((part, i) => <Block key={part[0].key} title={i ? 'Month by month, continued' : 'Month by month'} about="Money received, spent and left over."><Table rows={part} foot={i < months.length - 1 ? undefined : ['Total', money(r.received), money(r.spent), signed(r.left)]} cols={[{ head: 'Month', w: 31, bold: true, cell: (m) => `${monthAbbr(m.key)} ${m.key.slice(0, 4)}` }, { head: 'Received', w: 23, right: true, cell: (m) => money(m.received) }, { head: 'Spent', w: 23, right: true, cell: (m) => money(m.spent) }, { head: 'Left over', w: 23, right: true, cell: (m) => signed(m.left), color: (m) => (m.left < 0 ? c.danger : undefined) }]} /></Block>)}
          {few && <View><View wrap={false}><Text style={s.h2}>Every entry</Text><Text style={[s.about, { marginBottom: 4 }]}>{r.entries.length} entries, newest first.{r.scope === 'all' ? ' Group bills show your part only.' : ''}</Text>{r.entries.slice(0, 4).map((x) => <EntryLine key={x.id} x={x} r={r} name={name} tight />)}</View>{r.entries.slice(4).map((x) => <EntryLine key={x.id} x={x} r={r} name={name} tight />)}</View>}
        </>}
      </Page>
      {pages.map((rows, i) => (
        <Page key={i} size="A4" style={s.page}>
          {frame}
          <Text style={s.h2}>{i ? 'Every entry, continued' : 'Every entry'}</Text>
          <Text style={[s.about, { marginBottom: 4 }]}>{r.entries.length} entries, newest first.{r.scope === 'all' ? ' Group bills show your part only.' : ''}</Text>
          {rows.map((x) => <EntryLine key={x.id} x={x} r={r} name={name} />)}
        </Page>
      ))}
    </Document>
  );
}

export const reportPdf = (r: Report, name: string) => pdf(<ReportDocument r={r} name={name} />).toBlob();
