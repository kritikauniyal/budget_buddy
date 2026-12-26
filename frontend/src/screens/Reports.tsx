import { ArrowDownLeft, ArrowUpRight, CalendarClock, CalendarDays, ChartColumn, CheckCircle2, ChevronLeft, ChevronRight, Download, FileText, TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { fullDate, monthAbbr, monthKey, monthRange, monthTitle, niceDate, rangeFor, shiftMonth, today, type Period, type Range } from '../lib/dates';
import { go } from '../lib/hooks';
import { compact, money, percent, whoPaysWhom, type Debt } from '../lib/money';
import { buildReport, calendarMonth, entriesOf, monthRows, PERIOD_LABEL, type CalendarMonth, type GroupRow, type MonthRow, type Report, type Scope } from '../lib/report';
import { useData } from '../lib/store';
import type { Group } from '../lib/types';
import { DownloadSheet, REPORT_PERIODS, scopeChoices, type DownloadStart } from '../forms/DownloadSheet';
import { SettleSheet } from '../forms/SettleSheet';
import { Avatar, BarList, Button, Card, CategoryIcon, Chip, ColumnChart, DataTable, EmptyState, IconButton, Legend, Progress, Row, Segmented, SelectField, TextField, type Series } from '../ui';
import { PageHeader } from './Shell';

export const MoneyNav = ({ value }: { value: 'money' | 'calendar' | 'reports' }) => (
  <div className="mb-5 md:max-w-md">
    <Segmented
      label="View"
      value={value}
      onChange={go}
      options={[
        { value: 'money', label: 'History' },
        { value: 'calendar', label: 'Calendar' },
        { value: 'reports', label: 'Reports' },
      ]}
    />
  </div>
);

const SPENT: Series = { name: 'Spent', color: 'var(--fm-chart-spent)' };
const GOT: Series = { name: 'Received', color: 'var(--fm-chart-received)' };

type Tab = 'overview' | 'spending' | 'owes';

function Section({ title, about, end, children }: { title: string; about?: string; end?: ReactNode; children: ReactNode }) {
  return (
    <Card className="min-w-0">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-heading">{title}</h2>
        {end}
      </div>
      {about && <p className="mt-0.5 text-label font-medium text-muted">{about}</p>}
      {children}
    </Card>
  );
}

const changeText = (now: number, before: number) =>
  now === before ? 'Same' : `${money(Math.abs(now - before))} ${now > before ? 'more' : 'less'}`;

function Hero({ r }: { r: Report }) {
  const over = !r.isGroup && r.received > 0 && r.left < 0;
  const used = r.received ? Math.min(100, (r.spent / r.received) * 100) : 0;
  const mine = r.isGroup ? r.groups[0] : null;
  const share = mine && mine.total ? (mine.part / mine.total) * 100 : 0;
  const up = !!r.before && r.before.diff > 0;
  const Trend = up ? TrendingUp : TrendingDown;
  return (
    <section className="rounded-2xl bg-hero p-5 text-on-hero md:p-6">
      <p className="text-label text-on-hero-muted">
        {r.who}, {r.rangeText}
      </p>
      <div className="mt-3 md:flex md:items-end md:justify-between md:gap-8">
        <div>
          <p className="text-body text-on-hero-muted">{r.subject} spent</p>
          <p className="text-display tabular-nums">{money(r.spent)}</p>
        </div>
        {r.before && (
          <p className="mt-1.5 flex items-center gap-2 text-label md:mb-2">
            {r.before.diff !== 0 && <Trend size={16} aria-hidden />}
            {r.before.diff === 0 ? 'Same as' : `${money(Math.abs(r.before.diff))} ${up ? 'more' : 'less'} than`}{' '}
            {r.before.text}
          </p>
        )}
      </div>
      {(r.received > 0 || !!mine?.total) && !(r.isGroup && !mine) && (
        <div className="mt-5">
          <p className="mb-2 text-label font-medium text-on-hero-muted">
            {mine
              ? `${percent(share / 100)} of the group's bills is yours`
              : over
                ? 'You spent more than you received'
                : `${percent(used / 100)} of what you received`}
          </p>
          <div aria-hidden className="h-3 overflow-hidden rounded-full bg-white/20">
            <div className={cn('h-full rounded-full', over ? 'bg-[#FFB08A]' : 'bg-white')} style={{ width: `${mine ? share : used}%` }} />
          </div>
          <div className="mt-3 flex justify-between gap-4 text-body">
            {mine ? (
              <>
                <p>
                  <span className="block text-label font-medium text-on-hero-muted">Your part</span>
                  <b className="text-title tabular-nums">{money(mine.part)}</b>
                </p>
                <p className="text-right">
                  <span className="block text-label font-medium text-on-hero-muted">You paid</span>
                  <b className="text-title tabular-nums">{money(mine.paid)}</b>
                </p>
              </>
            ) : (
              <>
                <p>
                  <span className="block text-label font-medium text-on-hero-muted">You received</span>
                  <b className="text-title tabular-nums">{money(r.received)}</b>
                </p>
                <p className="text-right">
                  <span className="block text-label font-medium text-on-hero-muted">
                    {over ? 'Spent more than you got' : 'Left over'}
                  </span>
                  <b className="text-title tabular-nums">{money(Math.abs(r.left))}</b>
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Fact({ icon, label, value, note, tone, onClick }: { icon: ReactNode; label: string; value: string; note: string; tone?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-col items-start rounded-xl bg-surface p-4 text-left transition-colors duration-(--duration-fast) hover:bg-surface-hover active:bg-sunk"
    >
      {icon}
      <span className="mt-3 text-label font-medium text-muted">{label}</span>
      <span className={cn('max-w-full truncate text-title tabular-nums', tone)}>{value}</span>
      <span className="max-w-full text-label font-medium text-muted">{note}</span>
    </button>
  );
}

const Bubble = ({ tone, children }: { tone: string; children: ReactNode }) => (
  <span className={cn('grid size-10 place-items-center rounded-[0.875rem]', tone)}>{children}</span>
);

function Facts({ r, onTab }: { r: Report; onTab: (t: Tab) => void }) {
  const l = r.liability;
  const top = r.categories[0];
  const peak = r.trend.reduce((a, t) => (t.amount > a.amount ? t : a), r.trend[0]);
  const names = (list: { name: string }[]) => (list.length > 2 ? `${list.length} people` : list.map((x) => x.name).join(', '));
  const owe = l.people.filter((p) => p.amount < 0);
  const get = l.people.filter((p) => p.amount > 0);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:[column-span:all]">
      {top && (
        <Fact
          icon={<CategoryIcon name={top.name} size={40} />}
          label="Most went on"
          value={top.name}
          note={`${money(top.amount)}, ${percent(top.share)}`}
          onClick={() => onTab('spending')}
        />
      )}
      <Fact
        icon={
          <Bubble tone="bg-accent-soft text-accent">
            <CalendarDays size={20} aria-hidden />
          </Bubble>
        }
        label="Each day, on average"
        value={money(r.perDay)}
        note={peak?.amount ? `Most: ${peak.title}` : 'No spending yet'}
        onClick={() => onTab('spending')}
      />
      {r.scope !== 'mine' ? (
        <>
          <Fact
            icon={
              <Bubble tone={l.owe ? 'bg-danger-soft text-danger' : 'bg-sunk text-muted'}>
                <ArrowUpRight size={20} aria-hidden />
              </Bubble>
            }
            label="You owe"
            value={money(l.owe)}
            tone={l.owe ? 'text-danger' : undefined}
            note={l.owe ? `To ${names(owe)}` : 'Nothing to pay'}
            onClick={() => onTab('owes')}
          />
          <Fact
            icon={
              <Bubble tone={l.get ? 'bg-good-soft text-good' : 'bg-sunk text-muted'}>
                <ArrowDownLeft size={20} aria-hidden />
              </Bubble>
            }
            label="You get back"
            value={money(l.get)}
            tone={l.get ? 'text-good' : undefined}
            note={l.get ? `From ${names(get)}` : 'Nobody owes you'}
            onClick={() => onTab('owes')}
          />
        </>
      ) : (
        <Fact
          icon={
            <Bubble tone="bg-warn-soft text-warn">
              <CalendarClock size={20} aria-hidden />
            </Bubble>
          }
          label="Bills, next 30 days"
          value={money(l.billsTotal)}
          note={l.bills.length ? names(l.bills) : 'No bills coming up'}
          onClick={() => onTab('owes')}
        />
      )}
    </div>
  );
}

function Categories({ r }: { r: Report }) {
  const [all, setAll] = useState(false);
  const list = all ? r.categories : r.categories.slice(0, 6);
  const top = r.categories[0]?.amount ?? 1;
  const rest = r.categories.length - 6;
  return (
    <Section title="Where it went" about={r.before ? `Compared with ${r.before.text}.` : `${r.count} entries, biggest kind first.`}>
      <ul className="mt-2">
        {list.map((c) => (
          <li key={c.name} className="flex items-center gap-3 py-2.5">
            <CategoryIcon name={c.name} size={40} />
            <div className="min-w-0 flex-1">
              <div className="flex justify-between gap-3 text-body">
                <span className="truncate font-bold">{c.name}</span>
                <b className="shrink-0 font-bold tabular-nums">{money(c.amount)}</b>
              </div>
              <div aria-hidden className="my-1.5 h-2 rounded-full bg-sunk">
                <div className="h-full min-w-1 rounded-full bg-chart-spent" style={{ width: `${(c.amount / top) * 100}%` }} />
              </div>
              <div className="flex justify-between gap-3 text-label font-medium text-muted">
                <span>{percent(c.share)} of total</span>
                <span className="tabular-nums">
                  {c.before === null ? `${c.count} ${c.count === 1 ? 'time' : 'times'}` : c.before === 0 ? 'New' : changeText(c.amount, c.before)}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <Button full variant="quiet" size="md" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show ${rest} more`}
        </Button>
      )}
    </Section>
  );
}

const balanceText = (net: number, name: string) =>
  net < 0 ? `${name === 'You' ? 'Owe' : 'Owes'} ${money(-net)}` : net > 0 ? `${name === 'You' ? 'Get' : 'Gets'} ${money(net)}` : 'Paid up';
const balanceTone = (net: number) => (net < 0 ? 'text-danger' : net > 0 ? 'text-good' : 'text-muted');
const MEMBER: Series[] = [
  { name: 'Paid', color: 'var(--fm-chart-received)' },
  { name: 'Their part', color: 'var(--fm-chart-spent)' },
];

function GroupPart({ g }: { g: GroupRow }) {
  const top = Math.max(...g.members.flatMap((m) => [m.paid, m.part]), 1);
  return (
    <Section
      title={g.name}
      about={g.count ? `${money(g.total)} spent across ${g.count} ${g.count === 1 ? 'bill' : 'bills'}. Your part is ${money(g.part)}.` : 'No bills in these dates.'}
    >
      {!!g.count && (
        <div className="mt-3">
          <Legend series={MEMBER} />
        </div>
      )}
      <ul className="mt-2">
        {g.members.map((m, i) => (
          <li key={m.id} className="border-b border-line py-3 last:border-0">
            <div className="flex items-center gap-3">
              <Avatar name={m.name} index={i} size={36} />
              <span className="min-w-0 flex-1 truncate text-body font-bold">{m.name}</span>
              <span className={cn('text-body font-bold tabular-nums', balanceTone(m.net))}>{balanceText(m.net, m.name)}</span>
            </div>
            {!!g.count && (
              <div className="mt-2 flex flex-col gap-1 pl-12">
                {MEMBER.map((x, j) => {
                  const v = j ? m.part : m.paid;
                  return (
                    <div key={x.name} className="flex items-center gap-3">
                      <div aria-hidden className="h-2 flex-1">
                        <div className="h-full rounded-r-full" style={{ width: v ? `max(4px, ${(v / top) * 100}%)` : 0, background: x.color }} />
                      </div>
                      <span className="w-18 text-right text-label font-medium tabular-nums text-muted">
                        <span className="sr-only">{x.name} </span>
                        {money(v)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-2 rounded-lg bg-bg px-3.5 py-3 text-body">
        {g.debts.length ? (
          <>
            <p className="text-label text-muted">To clear everything</p>
            {g.debts.map((d) => (
              <p key={d.from + d.to} className="font-semibold">
                {d.from} {d.from === 'You' ? 'pay' : 'pays'} {d.to === 'You' ? 'you' : d.to} {money(d.amount)}
              </p>
            ))}
          </>
        ) : (
          <p className="font-semibold text-good">Everyone is paid up</p>
        )}
      </div>
    </Section>
  );
}

function Owes({ r, groups }: { r: Report; groups: Group[] }) {
  const [settle, setSettle] = useState<{ group: Group; debt: Debt } | null>(null);
  const l = r.liability;
  const debts = groups.flatMap((group) =>
    whoPaysWhom(group)
      .filter((x) => x.from === 'me' || x.to === 'me')
      .map((debt) => ({ group, debt }))
  );
  return (
    <>
      {r.scope !== 'mine' && (
        <Section title="Between you and friends" about="As of today, whatever dates you picked.">
          {debts.length ? (
            <ul className="mt-1">
              {debts.map((x, i) => {
                const mine = x.debt.from === 'me';
                const name = x.group.members.find((m) => m.id === (mine ? x.debt.to : x.debt.from))?.name ?? '';
                return (
                  <li key={x.group.id + x.debt.from + x.debt.to} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
                    <Avatar name={name} index={i + 1} size={42} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body font-bold">{mine ? `You owe ${name}` : `${name} owes you`}</p>
                      <p className="truncate text-label font-medium text-muted">
                        <b className={cn('text-body font-bold tabular-nums', mine ? 'text-danger' : 'text-good')}>{money(x.debt.amount)}</b>, {x.group.name}
                      </p>
                    </div>
                    <Button
                      size="md"
                      variant={mine ? 'danger' : 'quiet'}
                      icon={mine ? ArrowUpRight : CheckCircle2}
                      onClick={() => setSettle(x)}
                    >
                      {mine ? 'Pay back' : 'Got paid'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-body text-muted">Nobody owes you anything, and you owe nobody.</p>
          )}
        </Section>
      )}
      {!r.isGroup && (
        <Section title="Your own bills" about="Due in the next 30 days." end={!!l.bills.length && <span className="text-heading tabular-nums text-warn">{money(l.billsTotal)}</span>}>
          {l.bills.length ? (
            <ul className="mt-1">
              {l.bills.map((b) => (
                <li key={b.name + b.due} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
                  <Bubble tone="bg-warn-soft text-warn">
                    <CalendarClock size={20} aria-hidden />
                  </Bubble>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body font-bold">{b.name}</p>
                    <p className="text-label font-medium text-muted">Due {niceDate(b.due)}</p>
                  </div>
                  <b className="text-body font-bold tabular-nums">{money(b.amount)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-body text-muted">No bills coming up.</p>
          )}
        </Section>
      )}
      {r.groups.map((g) => (
        <GroupPart key={g.id} g={g} />
      ))}
      {settle && (
        <div className="mb-0!">
          <SettleSheet
            group={settle.group}
            debt={debts.some((x) => x.group.id === settle.group.id && x.debt.from === settle.debt.from && x.debt.to === settle.debt.to) ? settle.debt : null}
            onClose={() => setSettle(null)}
          />
        </div>
      )}
    </>
  );
}

function Months({ rows, foot }: { rows: MonthRow[]; foot: string[] }) {
  const [all, setAll] = useState(false);
  const left = (m: MonthRow) => `${m.left < 0 ? '-' : ''}${money(Math.abs(m.left))}`;
  return (
    <>
      <DataTable
        caption="Month by month"
        rows={all ? rows : rows.slice(0, 6)}
        foot={foot}
        cols={[
          {
            head: 'Month',
            cell: (m) => (
              <span className="whitespace-nowrap">
                {monthAbbr(m.key)} {m.key.slice(0, 4)}
              </span>
            ),
          },
          { head: 'Received', right: true, cell: (m) => money(m.received) },
          { head: 'Spent', right: true, cell: (m) => money(m.spent) },
          { head: 'Left', right: true, cell: left },
        ]}
      />
      {rows.length > 6 && (
        <Button full variant="quiet" size="md" className="mt-3" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show ${rows.length - 6} more`}
        </Button>
      )}
    </>
  );
}

function usePick() {
  const [period, setPeriod] = useState<Period>('month');
  const [custom, setCustom] = useState<Range>(rangeFor('month', { from: '', to: '' }));
  const [scope, setScope] = useState<Scope>('all');
  return { period, setPeriod, custom, setCustom, scope, setScope };
}

export function Reports() {
  const data = useData();
  const p = usePick();
  const [file, setFile] = useState<DownloadStart | null>(null);
  const bad = p.period === 'custom' && p.custom.to < p.custom.from;
  const r = useMemo(
    () => buildReport(data, p.period, bad ? { from: p.custom.from, to: p.custom.from } : p.custom, p.scope),
    [data, p.period, p.custom, p.scope, bad]
  );
  const [tab, setTab] = useState<Tab>('overview');
  const groups = data.groups.filter((g) => p.scope === 'all' || p.scope === `group:${g.id}`);
  const panel = (t: Tab) => cn('fm-enter mt-5 lg:columns-2 lg:gap-5 *:mb-5 *:break-inside-avoid', tab !== t && 'hidden print:block');
  const none = (
    <Card className="lg:[column-span:all]">
      <EmptyState icon={ChartColumn} title="No spending in these dates" body="Pick other dates to see your report." />
    </Card>
  );
  const peak = r.trend.reduce((a, t, i) => (t.amount > r.trend[a].amount ? i : a), 0);

  return (
    <>
      <PageHeader
        title="Money"
        action={
          <>
            <Button size="md" variant="secondary" icon={FileText} onClick={() => go('master-report')}>
              <span className="hidden sm:inline">Master report</span>
              <span className="sm:hidden">Master</span>
            </Button>
            <Button size="md" icon={Download} onClick={() => setFile({ scope: p.scope, period: p.period, custom: p.custom })}>
              Download
            </Button>
          </>
        }
      />
      <MoneyNav value="reports" />
      <div className="md:max-w-md">
        <SelectField label="Report for" value={p.scope} onValue={p.setScope} options={scopeChoices(data.groups)} />
      </div>
      <div role="group" aria-label="Dates" className="fm-scroll -mx-5 mt-3 flex gap-2 overflow-x-auto px-5 py-1 md:mx-0 md:flex-wrap md:px-0 print:hidden">
        {REPORT_PERIODS.map((x) => (
          <Chip key={x} selected={p.period === x} onClick={() => p.setPeriod(x)}>
            {PERIOD_LABEL[x]}
          </Chip>
        ))}
      </div>
      {p.period === 'custom' && (
        <div className="fm-enter mt-3 grid grid-cols-2 gap-3 md:max-w-md">
          <TextField label="From" type="date" max={today()} value={p.custom.from} onChange={(e) => p.setCustom({ ...p.custom, from: e.target.value || p.custom.from })} />
          <TextField
            label="To"
            type="date"
            max={today()}
            value={p.custom.to > today() ? today() : p.custom.to}
            error={bad ? 'Pick a date after the first one.' : undefined}
            onChange={(e) => p.setCustom({ ...p.custom, to: e.target.value || p.custom.to })}
          />
        </div>
      )}
      <div key={`${p.scope}${p.period}`} className="fm-enter mt-4">
        <Hero r={r} />
      </div>
      <div className="mt-5 md:max-w-md print:hidden">
        <Segmented
          label="Part of the report"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'spending', label: 'Spending' },
            { value: 'owes', label: r.scope === 'mine' ? 'Bills' : 'Who owes' },
          ]}
        />
      </div>

      <div className={panel('overview')}>
        <Facts r={r} onTab={setTab} />
        {r.count ? (
          <>
            {!r.isGroup && (
              <Section title="Money in and out" about="Tap a month to see its amounts.">
                <div className="mt-3">
                  <Legend series={[GOT, SPENT]} />
                </div>
                <ColumnChart
                  label="Received and spent by month"
                  series={[GOT, SPENT]}
                  columns={r.flow.map((m) => ({ label: monthAbbr(m.key), title: monthTitle(m.key), values: [m.received, m.spent] }))}
                />
              </Section>
            )}
            {r.parts.length > 1 && (
              <Section title="Personal and groups" about="Only yours, and your part of each group.">
                <BarList rows={r.parts} />
              </Section>
            )}
            {r.budget && (
              <Section
                title="Your budget"
                about="Personal spending only."
                end={<span className={cn('text-heading', { ok: 'text-good', close: 'text-warn', over: 'text-danger' }[r.budget.tone])}>{r.budget.text}</span>}
              >
                <div className="mt-3">
                  <Progress label="Monthly budget" percent={r.budget.percent} tone={r.budget.tone} />
                </div>
                <p className="mt-2 text-label font-medium text-muted">
                  {money(r.budget.spent)} of {money(r.budget.total)} used
                </p>
                {r.budget.limits
                  .filter((l) => l.tone !== 'ok')
                  .slice(0, 3)
                  .map((l) => (
                    <div key={l.name} className="mt-3 flex items-center gap-3 border-t border-line pt-3">
                      <CategoryIcon name={l.name} size={36} />
                      <span className="flex-1 text-body font-bold">{l.name}</span>
                      <span className={cn('text-body font-bold', l.tone === 'over' ? 'text-danger' : 'text-warn')}>{l.text}</span>
                    </div>
                  ))}
              </Section>
            )}
            {r.months.length > 1 && !r.isGroup && (
              <Section title="Every month">
                <Months
                  rows={[...r.months].reverse()}
                  foot={['Total', money(r.received), money(r.spent), `${r.left < 0 ? '-' : ''}${money(Math.abs(r.left))}`]}
                />
              </Section>
            )}
            {r.isGroup && <Categories r={r} />}
          </>
        ) : (
          none
        )}
      </div>

      <div className={panel('spending')}>
        {r.count ? (
          <>
            <Categories key={`${p.scope}${p.period}`} r={r} />
            <Section
              title={{ day: 'Day by day', week: 'Week by week', month: 'Month by month' }[r.step]}
              about={`About ${money(r.perDay)} a day. Tap a bar to see its amount.`}
            >
              <ColumnChart
                key={`${p.scope}${p.period}`}
                start={peak}
                label="Spending over time"
                series={[SPENT]}
                columns={r.trend.map((t) => ({ label: t.label, title: t.title, values: [t.amount] }))}
              />
            </Section>
            <Section title="Biggest expenses" about="A repeating one shows once.">
              <div className="-mx-3.5 mt-1">
                {r.top.slice(0, 5).map((t) => (
                  <Row
                    key={t.id}
                    lead={<CategoryIcon name={t.category} size={40} />}
                    title={t.title}
                    note={[fullDate(t.date), t.group].filter(Boolean).join(', ')}
                    end={<span className="text-body font-bold tabular-nums">{money(t.amount)}</span>}
                  />
                ))}
              </div>
            </Section>
            <Section title="How it was paid">
              <BarList rows={r.methods} />
            </Section>
            {r.days >= 14 && (
              <Section title="Busiest days of the week" about="Average spent on each day.">
                <ColumnChart
                  key={`w${p.scope}${p.period}`}
                  start={r.weekdays.reduce((a, w, i) => (w.amount > r.weekdays[a].amount ? i : a), 0)}
                  label="Average spending by day of the week"
                  series={[SPENT]}
                  columns={r.weekdays.map((w) => ({ label: w.name, title: w.name, values: [w.amount] }))}
                />
              </Section>
            )}
          </>
        ) : (
          none
        )}
      </div>

      <div className={panel('owes')}>
        <Owes r={r} groups={groups} />
      </div>
      <DownloadSheet start={file} onClose={() => setFile(null)} />
    </>
  );
}

const HEAT = ['bg-bg text-muted', 'bg-heat-1 text-on-heat-low', 'bg-heat-2 text-on-heat-low', 'bg-heat-3 text-on-heat-high', 'bg-heat-4 text-on-heat-high'];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function Mini({ m, onOpen, on }: { m: CalendarMonth; onOpen: () => void; on: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onOpen}
      className={cn(
        'flex flex-col rounded-xl bg-surface p-3.5 text-left transition-colors duration-(--duration-fast) hover:bg-surface-hover active:bg-sunk',
        on && 'outline-2 outline-accent'
      )}
    >
      <span className="block text-body font-bold">{monthAbbr(m.key)}</span>
      <span aria-hidden className="my-2 grid grid-cols-7 gap-0.5">
        {Array.from({ length: m.offset }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {m.days.map((d) => (
          <span key={d.date} className={cn('aspect-square rounded-[3px]', d.level ? HEAT[d.level] : 'bg-sunk')} />
        ))}
      </span>
      <span className="block text-body font-bold tabular-nums">{money(m.spent)}</span>
      <span className="block text-label font-medium text-muted">spent</span>
    </button>
  );
}

export function Calendar() {
  const data = useData();
  const [file, setFile] = useState<DownloadStart | null>(null);
  const now = today();
  const [key, setKey] = useState(monthKey(now));
  const [scope, setScope] = useState<Scope>('all');
  const [day, setDay] = useState(now);
  const entries = useMemo(() => entriesOf(data, scope), [data, scope]);
  const first = monthKey(entries.at(-1)?.date ?? now);
  const m = calendarMonth(entries, key);
  const year = key.slice(0, 4);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
    .filter((k) => k >= first && k <= monthKey(now))
    .map((k) => calendarMonth(entries, k));
  const rows = monthRows(entries, `${year}-01-01`, `${year}-12-31`).filter((x) => x.key >= first && x.key <= monthKey(now));
  const move = (k: string) => {
    setKey(k);
    const c = calendarMonth(entries, k);
    setDay(k === monthKey(now) ? now : c.busiest?.date ?? `${k}-01`);
  };
  const list = entries.filter((e) => e.date === day);
  const sel = m.days.find((d) => d.date === day);
  const jump = (y: number) => {
    const want = `${Number(year) + y}-${key.slice(5)}`;
    move(want > monthKey(now) ? monthKey(now) : want < first ? first : want);
  };

  return (
    <>
      <PageHeader
        title="Money"
        action={
          <Button size="md" icon={Download} onClick={() => setFile({ scope, period: 'month', custom: monthRange(key), month: key })}>
            Download
          </Button>
        }
      />
      <MoneyNav value="calendar" />
      <div className="mb-5 md:max-w-sm">
        <SelectField label="Show" value={scope} onValue={setScope} options={scopeChoices(data.groups)} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <div className="flex items-center justify-between">
            <IconButton icon={ChevronLeft} label="Month before" className="-ml-2" disabled={key <= first} onClick={() => move(shiftMonth(key, -1))} />
            <h2 aria-live="polite" className="text-title">
              {m.title}
            </h2>
            <IconButton icon={ChevronRight} label="Next month" className="-mr-2" disabled={key >= monthKey(now)} onClick={() => move(shiftMonth(key, 1))} />
          </div>
          <div className="my-3 grid grid-cols-3 gap-2">
            {[
              ['Spent', money(m.spent)],
              ['Received', money(m.received)],
              ['Days with no spending', String(m.quietDays)],
            ].map(([k, v]) => (
              <div key={k}>
                <p className="text-title tabular-nums max-[359px]:text-body max-[359px]:font-bold">{v}</p>
                <p className="text-label font-medium text-muted">{k}</p>
              </div>
            ))}
          </div>
          <div aria-hidden className="mb-1 grid grid-cols-7 gap-1 text-center text-caption text-muted">
            {WEEK.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: m.offset }, (_, i) => (
              <span key={`b${i}`} />
            ))}
            {m.days.map((d) => (
              <button
                key={d.date}
                type="button"
                disabled={d.future}
                aria-pressed={d.date === day}
                onClick={() => setDay(d.date)}
                className={cn(
                  'relative flex h-13 min-w-0 flex-col items-center justify-center rounded-sm transition-[filter] duration-(--duration-fast) hover:brightness-95 md:h-16',
                  HEAT[d.level],
                  d.future && 'opacity-50',
                  d.date === day && 'outline-3 outline-ink'
                )}
              >
                <span className="sr-only">
                  {`${fullDate(d.date)}, ${d.spent ? `${money(d.spent)} spent` : 'nothing spent'}${d.received ? `, ${money(d.received)} received` : ''}`}
                </span>
                <span aria-hidden className="text-caption font-medium">
                  {Number(d.date.slice(8))}
                </span>
                <span aria-hidden className="min-h-4 text-caption font-bold tabular-nums">
                  {d.spent ? compact(d.spent) : ''}
                </span>
                {!!d.received && <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full border border-surface bg-chart-received" />}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-label font-medium text-muted">
            <span className="inline-flex items-center gap-1.5">
              Less
              {[1, 2, 3, 4].map((n) => (
                <span key={n} aria-hidden className={cn('size-4 rounded-[3px]', HEAT[n])} />
              ))}
              More spent
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-full bg-chart-received" />
              Money received
            </span>
          </div>
        </Card>
        <section aria-live="polite">
          <div className="mb-1.5 flex justify-between text-heading">
            <h2>{niceDate(day)}</h2>
            {!!sel?.spent && <span className="tabular-nums">{money(sel.spent)} spent</span>}
          </div>
          <Card className="p-1">
            {list.length ? (
              list.map((e) => (
                <Row
                  key={e.id}
                  lead={<CategoryIcon name={e.kind === 'income' ? 'income' : e.category} />}
                  title={e.title}
                  note={[e.group ?? e.category, e.paidBy && scope.startsWith('group:') ? `${e.paidBy} paid` : e.method].filter(Boolean).join(', ')}
                  end={
                    <span className={cn('text-body font-bold tabular-nums', e.kind === 'income' && 'text-good')}>
                      {e.kind === 'income' ? '+' : ''}
                      {money(e.amount)}
                    </span>
                  }
                />
              ))
            ) : (
              <p className="px-3.5 py-5 text-body text-muted">Nothing spent on this day.</p>
            )}
          </Card>
        </section>
      </div>
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-title">Every month in {year}</h2>
            <p className="text-body text-muted">Tap a month to open it.</p>
          </div>
          <div className="flex">
            <IconButton icon={ChevronLeft} label="Year before" disabled={year <= first.slice(0, 4)} onClick={() => jump(-1)} />
            <IconButton icon={ChevronRight} label="Next year" disabled={year >= now.slice(0, 4)} onClick={() => jump(1)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {months.map((x) => (
            <Mini
              key={x.key}
              m={x}
              on={x.key === key}
              onOpen={() => {
                move(x.key);
                document.getElementById('main')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
              }}
            />
          ))}
        </div>
        <Card className="mt-5">
          <h3 className="text-heading">{year} at a glance</h3>
          <DataTable
            caption={`${year}, month by month`}
            rows={rows}
            foot={[
              'Total',
              ...(['received', 'spent', 'left'] as const).map((k) => {
                const v = rows.reduce((n, x) => n + x[k], 0);
                return `${v < 0 ? '-' : ''}${money(Math.abs(v))}`;
              }),
            ]}
            cols={[
              { head: 'Month', cell: (x) => monthAbbr(x.key) },
              { head: 'Received', right: true, cell: (x) => money(x.received) },
              { head: 'Spent', right: true, cell: (x) => money(x.spent) },
              { head: 'Left', right: true, cell: (x) => `${x.left < 0 ? '-' : ''}${money(Math.abs(x.left))}` },
            ]}
          />
        </Card>
      </section>
      <DownloadSheet start={file} onClose={() => setFile(null)} />
    </>
  );
}
