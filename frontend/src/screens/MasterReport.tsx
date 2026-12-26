import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Printer,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MasterReportData } from '../api/client';
import { cn } from '../lib/cn';
import { niceDate } from '../lib/dates';
import { go } from '../lib/hooks';
import { money, percent } from '../lib/money';
import { useStore } from '../lib/store';
import {
  Avatar,
  Badge,
  BarList,
  Button,
  Card,
  CategoryIcon,
  ColumnChart,
  DataTable,
  EmptyState,
  Legend,
  Progress,
  Row,
  Segmented,
  useToast,
} from '../ui';
import { PageHeader } from './Shell';

function parseMonthYearFromLocation(): { month?: number; year?: number } {
  const hashQIdx = window.location.hash.indexOf('?');
  const hashQs = hashQIdx >= 0 ? window.location.hash.slice(hashQIdx + 1) : '';
  const searchQs = window.location.search.replace(/^\?/, '');
  const params = new URLSearchParams(hashQs || searchQs);
  const m = Number(params.get('month'));
  const y = Number(params.get('year'));
  return {
    month: Number.isInteger(m) && m >= 1 && m <= 12 ? m : undefined,
    year: Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : undefined,
  };
}

function shiftMonthYear(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

type MasterScopeTab = 'all' | 'personal' | 'groups';

const SERIES_FLOW = [
  { name: 'Received', color: 'var(--fm-chart-received)' },
  { name: 'Personal', color: 'var(--fm-chart-spent)' },
  { name: 'Group share', color: '#B0410E' },
];

const SERIES_GROUPS = [
  { name: 'Group spend', color: '#1E40AF' },
  { name: 'You paid', color: '#0A6F4C' },
  { name: 'Your share', color: '#B0410E' },
];

export function MasterReport() {
  const { api } = useStore();
  const toast = useToast();
  const initial = parseMonthYearFromLocation();
  const [picked, setPicked] = useState<{ month?: number; year?: number }>(initial);
  const [status, setStatus] = useState<'verifying' | 'ready' | 'error'>('verifying');
  const [errMsg, setErrMsg] = useState('');
  const [report, setReport] = useState<MasterReportData | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [viewTab, setViewTab] = useState<MasterScopeTab>('all');

  const loadMaster = useCallback(
    async (month?: number, year?: number) => {
      setStatus('verifying');
      setErrMsg('');
      try {
        const res = await api.getMasterReport(month, year);
        setReport(res);
        setStatus('ready');
      } catch (err) {
        setReport(null);
        setErrMsg(err instanceof Error ? err.message : 'Active authenticated session required.');
        setStatus('error');
      }
    },
    [api]
  );

  useEffect(() => {
    void loadMaster(picked.month, picked.year);
  }, [loadMaster, picked.month, picked.year]);

  const charts = useMemo(() => {
    if (!report) return null;
    const { personal, groups, overview } = report;

    // 1. Week-by-week cashflow across the selected month
    const weekDefs = [
      { label: 'W1', title: 'Days 1–7', min: 1, max: 7 },
      { label: 'W2', title: 'Days 8–14', min: 8, max: 14 },
      { label: 'W3', title: 'Days 15–21', min: 15, max: 21 },
      { label: 'W4', title: 'Days 22–28', min: 22, max: 28 },
      { label: 'W5', title: 'Days 29–31', min: 29, max: 31 },
    ];
    const dayOf = (iso: string) => Number(iso.slice(8, 10)) || 1;
    const weekCols = weekDefs.map((w) => {
      const inc = personal.incomes
        .filter((i) => {
          const d = dayOf(i.date);
          return d >= w.min && d <= w.max;
        })
        .reduce((s, i) => s + i.amount, 0);
      const pExp = personal.expenses
        .filter((e) => {
          const d = dayOf(e.date);
          return d >= w.min && d <= w.max;
        })
        .reduce((s, e) => s + e.amount, 0);
      const gShare = groups.reduce(
        (acc, g) =>
          acc +
          g.bills
            .filter((b) => {
              const d = dayOf(b.date);
              return d >= w.min && d <= w.max;
            })
            .reduce((s, b) => s + b.your_share, 0),
        0
      );
      return { label: w.label, title: w.title, values: [inc, pExp, gShare] };
    });

    // 2. Personal vs each active group's share breakdown
    const combinedTotal = Math.max(overview.combined_expenses, 0);
    const scopeMixRaw = [
      ...(overview.personal_expenses > 0 ? [{ name: 'Personal own spending', amount: overview.personal_expenses }] : []),
      ...groups
        .filter((g) => g.period_your_share > 0)
        .map((g) => ({ name: g.name, amount: g.period_your_share })),
    ].sort((a, b) => b.amount - a.amount);
    const scopeMixRows = scopeMixRaw.map((x) => ({
      name: x.name,
      amount: x.amount,
      share: combinedTotal > 0 ? x.amount / combinedTotal : 0,
    }));

    // 3. Combined Category Mix (Personal + your share across all groups)
    const combCatMap = new Map<string, number>();
    for (const c of personal.category_breakdown) {
      combCatMap.set(c.category, (combCatMap.get(c.category) || 0) + c.amount);
    }
    for (const g of groups) {
      for (const b of g.bills) {
        const cat = b.category || 'Group Shared';
        combCatMap.set(cat, (combCatMap.get(cat) || 0) + b.your_share);
      }
    }
    const combCatRows = Array.from(combCatMap.entries())
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, amount]) => ({
        name,
        amount,
        share: combinedTotal > 0 ? amount / combinedTotal : 0,
      }));

    // 4. All Groups Category & Payment Method Mix
    const grpCatMap = new Map<string, number>();
    const grpPmMap = new Map<string, number>();
    let grpBillTotal = 0;
    for (const g of groups) {
      for (const b of g.bills) {
        grpBillTotal += b.amount;
        const cat = b.category || 'General';
        const pm = b.payment_method || 'UPI';
        grpCatMap.set(cat, (grpCatMap.get(cat) || 0) + b.amount);
        grpPmMap.set(pm, (grpPmMap.get(pm) || 0) + b.amount);
      }
    }
    const grpCatRows = Array.from(grpCatMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, amount]) => ({
        name,
        amount,
        share: grpBillTotal > 0 ? amount / grpBillTotal : 0,
      }));
    const grpPmRows = Array.from(grpPmMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, amount]) => ({
        name,
        amount,
        share: grpBillTotal > 0 ? amount / grpBillTotal : 0,
      }));

    const groupCols = groups.map((g) => ({
      label: g.name.length > 10 ? `${g.name.slice(0, 9)}…` : g.name,
      title: g.name,
      values: [g.period_total_spend, g.period_your_paid, g.period_your_share],
    }));

    return { weekCols, scopeMixRows, combCatRows, grpCatRows, grpPmRows, groupCols };
  }, [report]);

  const handleDownloadPdf = async () => {
    if (!report) return;
    setDownloading(true);
    try {
      const blob = await api.downloadMasterReportPdf(report.meta.month, report.meta.year);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `finmate-master-report-${report.meta.year}-${String(report.meta.month).padStart(2, '0')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ text: 'Master Report PDF downloaded' });
    } catch (err) {
      toast({ tone: 'bad', text: err instanceof Error ? err.message : 'Could not download PDF' });
    } finally {
      setDownloading(false);
    }
  };

  const selectMonth = (nextYear: number, nextMonth: number) => {
    setPicked({ year: nextYear, month: nextMonth });
    window.history.replaceState(
      {},
      document.title,
      `#/master-report?year=${nextYear}&month=${String(nextMonth).padStart(2, '0')}`
    );
  };

  if (status === 'verifying') {
    return (
      <>
        <PageHeader title="Monthly Master Report" back="reports" />
        <Card className="mx-auto max-w-lg py-10 text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-accent-soft text-accent">
            <ShieldCheck size={24} aria-hidden />
          </div>
          <h2 className="mt-3 text-heading">Verifying your FinMate session...</h2>
          <p className="mt-1 text-label text-muted">
            Validating your active session before loading your private Personal &amp; All Groups financial statement.
          </p>
        </Card>
      </>
    );
  }

  if (status === 'error' || !report || !charts) {
    const isAuthErr = /session|auth|guest|sign in|401|403/i.test(errMsg);
    return (
      <>
        <PageHeader title="Monthly Master Report" back="reports" />
        <Card className="mx-auto max-w-lg">
          <EmptyState
            icon={ShieldCheck}
            title={isAuthErr ? 'Session verification required' : 'Monthly report unavailable'}
            body={errMsg || 'Sign in with your active FinMate account to view your Master Report.'}
            action="Try again"
            onAction={() => void loadMaster(picked.month, picked.year)}
          />
        </Card>
      </>
    );
  }

  const { meta, overview, personal, groups_summary: gs, groups } = report;
  const heroUsedPct = overview.total_income > 0 ? Math.min(100, (overview.combined_expenses / overview.total_income) * 100) : 0;
  const heroOver = overview.total_income > 0 && overview.combined_expenses > overview.total_income;
  const showPersonal = viewTab === 'all' || viewTab === 'personal';
  const showGroups = viewTab === 'all' || viewTab === 'groups';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Master Report"
        back="reports"
        action={
          <>
            <Button size="md" variant="secondary" icon={Printer} onClick={() => window.print()}>
              <span className="hidden sm:inline">Save / Print</span>
              <span className="sm:hidden">Print</span>
            </Button>
            <Button size="md" icon={Download} loading={downloading} onClick={() => void handleDownloadPdf()}>
              <span className="hidden sm:inline">Download PDF</span>
              <span className="sm:hidden">PDF</span>
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="inline-flex items-center gap-2 rounded-full bg-good-soft px-3 py-1.5 text-caption font-bold text-good">
          <ShieldCheck size={15} aria-hidden />
          <span>Verified Session • {meta.user_name}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={ChevronLeft}
            onClick={() => {
              const prev = shiftMonthYear(meta.year, meta.month, -1);
              selectMonth(prev.year, prev.month);
            }}
          >
            Prev
          </Button>
          <span className="min-w-28 text-center text-body font-bold text-ink">{meta.period_label}</span>
          <Button
            size="md"
            variant="secondary"
            icon={ChevronRight}
            onClick={() => {
              const next = shiftMonthYear(meta.year, meta.month, 1);
              selectMonth(next.year, next.month);
            }}
          >
            Next
          </Button>
        </div>
      </div>

      {/* Executive Consolidated Master Overview */}
      <section className="rounded-2xl bg-hero p-5 text-on-hero md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-label text-on-hero-muted">
              Consolidated Statement • {meta.period_label}
            </p>
            <h2 className="mt-1 text-title-lg font-extrabold">
              Personal + {gs.group_count} {gs.group_count === 1 ? 'Group' : 'Groups'}
            </h2>
          </div>
          <span className="rounded-full bg-white/15 px-3 py-1 text-caption font-bold text-white">
            {meta.start_date} to {meta.end_date}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <p className="text-label text-on-hero-muted">Personal Income</p>
            <p className="mt-0.5 text-title font-extrabold tabular-nums">{money(overview.total_income)}</p>
          </div>
          <div>
            <p className="text-label text-on-hero-muted">Personal Spent</p>
            <p className="mt-0.5 text-title font-extrabold tabular-nums">{money(overview.personal_expenses)}</p>
          </div>
          <div>
            <p className="text-label text-on-hero-muted">Group Share</p>
            <p className="mt-0.5 text-title font-extrabold tabular-nums">{money(overview.group_expense_share)}</p>
          </div>
          <div>
            <p className="text-label text-on-hero-muted">Combined Outflow</p>
            <p className="mt-0.5 text-title font-extrabold tabular-nums">{money(overview.combined_expenses)}</p>
          </div>
          <div>
            <p className="text-label text-on-hero-muted">Net Position</p>
            <p className="mt-0.5 text-title font-extrabold tabular-nums">
              {overview.net_savings < 0 ? '-' : ''}
              {money(Math.abs(overview.net_savings))}
            </p>
          </div>
          <div>
            <p className="text-label text-on-hero-muted">Savings Rate</p>
            <p className="mt-0.5 text-title font-extrabold tabular-nums">{overview.savings_rate}%</p>
          </div>
        </div>

        {overview.total_income > 0 && (
          <div className="mt-5">
            <p className="mb-2 text-label font-medium text-on-hero-muted">
              {heroOver
                ? 'Combined spending exceeded monthly personal income'
                : `${percent(heroUsedPct / 100)} of income used across Personal + Group shares`}
            </p>
            <div aria-hidden className="h-3 overflow-hidden rounded-full bg-white/20">
              <div
                className={cn('h-full rounded-full', heroOver ? 'bg-[#FFB08A]' : 'bg-white')}
                style={{ width: `${heroUsedPct}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Scope switcher matching Reports UX (prints all sections automatically) */}
      <div className="md:max-w-md print:hidden">
        <Segmented
          label="Report view"
          value={viewTab}
          onChange={(v) => setViewTab(v as MasterScopeTab)}
          options={[
            { value: 'all', label: 'Overview & All' },
            { value: 'personal', label: 'Personal' },
            { value: 'groups', label: `Groups (${gs.group_count})` },
          ]}
        />
      </div>

      {/* CONSOLIDATED CHARTS (Weekly cashflow + Personal vs Group mix + Top Categories) */}
      <div className={cn('grid gap-4 lg:grid-cols-2', viewTab !== 'all' && 'hidden print:grid')}>
        <Card className="lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-heading">Money Flow by Week ({meta.period_label})</h2>
              <p className="text-label font-medium text-muted">
                Personal income received vs personal expenses and your group shares.
              </p>
            </div>
            <Legend series={SERIES_FLOW} />
          </div>
          <ColumnChart
            label={`Weekly cashflow in ${meta.period_label}`}
            series={SERIES_FLOW}
            columns={charts.weekCols}
          />
        </Card>

        <Card>
          <h2 className="text-heading">Personal vs Groups Share</h2>
          <p className="mt-0.5 text-label font-medium text-muted">
            Your own spending alongside your confirmed share in each group.
          </p>
          {charts.scopeMixRows.length ? (
            <BarList rows={charts.scopeMixRows} color="var(--fm-chart-spent)" />
          ) : (
            <p className="mt-3 text-body text-muted">No confirmed spending recorded in {meta.period_label}.</p>
          )}
        </Card>

        <Card>
          <h2 className="text-heading">Top Combined Categories</h2>
          <p className="mt-0.5 text-label font-medium text-muted">
            Combined Personal + Group share distribution by category.
          </p>
          {charts.combCatRows.length ? (
            <BarList rows={charts.combCatRows} color="#0D9488" />
          ) : (
            <p className="mt-3 text-body text-muted">No category spending recorded in {meta.period_label}.</p>
          )}
        </Card>
      </div>

      {/* SECTION 1: PERSONAL FINANCIAL REPORT */}
      <section
        aria-labelledby="mr-personal-heading"
        className={cn('space-y-4', !showPersonal && 'hidden print:block')}
      >
        <div className="flex items-center gap-2">
          <Wallet size={20} className="text-accent" aria-hidden />
          <h2 id="mr-personal-heading" className="text-title font-extrabold">
            1. Personal Financial Report
          </h2>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <p className="text-label text-muted">Personal Income</p>
            <p className="mt-1 text-title-lg font-extrabold tabular-nums text-good">
              {money(personal.total_income)}
            </p>
            <p className="mt-1 text-label text-muted">{personal.incomes.length} income entries</p>
          </Card>
          <Card>
            <p className="text-label text-muted">Personal Expenses</p>
            <p className="mt-1 text-title-lg font-extrabold tabular-nums">
              {money(personal.total_expenses)}
            </p>
            <p className="mt-1 text-label text-muted">{personal.expenses.length} confirmed expenses</p>
          </Card>
          <Card>
            <p className="text-label text-muted">Personal Net Savings</p>
            <p
              className={cn(
                'mt-1 text-title-lg font-extrabold tabular-nums',
                personal.net_savings >= 0 ? 'text-good' : 'text-danger'
              )}
            >
              {personal.net_savings < 0 ? '-' : ''}
              {money(Math.abs(personal.net_savings))}
            </p>
            <p className="mt-1 text-label text-muted">Excluding shared group bills</p>
          </Card>
        </div>

        {personal.budget_performance.has_budget && personal.budget_performance.overall && (() => {
          const ovb = personal.budget_performance.overall;
          const bTone = ovb.utilization_pct > 100 ? 'over' : ovb.utilization_pct >= 80 ? 'close' : 'ok';
          return (
            <Card className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-heading">Personal Budget Performance</h3>
                  <p className="text-label text-muted">
                    Spent {money(ovb.spent)} of {money(ovb.budgeted)} ({ovb.remaining >= 0 ? `${money(ovb.remaining)} left` : `${money(Math.abs(ovb.remaining))} over`})
                  </p>
                </div>
                <Badge tone={bTone === 'over' ? 'bad' : bTone === 'close' ? 'warn' : 'good'}>
                  {ovb.utilization_pct}% used
                </Badge>
              </div>
              <Progress label="Monthly personal budget" percent={ovb.utilization_pct} tone={bTone} />
              {personal.budget_performance.categories.length > 0 && (
                <div className="grid gap-3 pt-2 sm:grid-cols-2">
                  {personal.budget_performance.categories.map((cb) => {
                    const pct = cb.budgeted > 0 ? Math.round((cb.spent / cb.budgeted) * 100) : 0;
                    const cTone = pct > 100 ? 'over' : pct >= 80 ? 'close' : 'ok';
                    return (
                      <div key={cb.category_name} className="rounded-xl bg-sunk p-3">
                        <div className="mb-1.5 flex items-center justify-between text-label">
                          <span className="font-bold text-ink">{cb.category_name}</span>
                          <span className="tabular-nums text-muted">
                            {money(cb.spent)} / {money(cb.budgeted)}
                          </span>
                        </div>
                        <Progress label={`${cb.category_name} limit`} percent={pct} tone={cTone} />
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })()}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h3 className="text-heading">Personal Spending by Category</h3>
            {personal.category_breakdown.length ? (
              <BarList
                color="var(--fm-chart-spent)"
                rows={personal.category_breakdown.map((c) => ({
                  name: c.category,
                  amount: c.amount,
                  share: c.percentage / 100,
                }))}
              />
            ) : (
              <p className="mt-3 text-body text-muted">No personal expenses recorded in {meta.period_label}.</p>
            )}
          </Card>

          <Card>
            <h3 className="text-heading">Personal Payment Methods</h3>
            {personal.payment_method_breakdown.length ? (
              <BarList
                color="#0A6F4C"
                rows={personal.payment_method_breakdown.map((pm) => ({
                  name: `${pm.payment_method} (${pm.count})`,
                  amount: pm.amount,
                  share: pm.percentage / 100,
                }))}
              />
            ) : (
              <p className="mt-3 text-body text-muted">No personal payments in {meta.period_label}.</p>
            )}
          </Card>
        </div>

        {(personal.incomes.length > 0 || personal.expenses.length > 0) && (
          <Card className="p-1">
            <div className="px-4 py-3">
              <h3 className="text-heading">Personal Transactions ({personal.incomes.length + personal.expenses.length})</h3>
            </div>
            {personal.incomes.map((inc) => (
              <Row
                key={`inc-${inc.id}`}
                lead={<CategoryIcon name="income" size={36} />}
                title={inc.title}
                note={`${niceDate(inc.date)} • ${inc.category}`}
                end={<span className="text-body font-bold tabular-nums text-good">+{money(inc.amount)}</span>}
              />
            ))}
            {personal.expenses.map((exp) => (
              <Row
                key={`exp-${exp.id}`}
                lead={<CategoryIcon name={exp.category} size={36} />}
                title={exp.title}
                note={`${niceDate(exp.date)} • ${exp.category} • ${exp.payment_method}`}
                end={<span className="text-body font-bold tabular-nums">-{money(exp.amount)}</span>}
              />
            ))}
          </Card>
        )}
      </section>

      {/* SECTION 2: ALL GROUPS FINANCIAL REPORT */}
      <section
        aria-labelledby="mr-groups-heading"
        className={cn('space-y-4', !showGroups && 'hidden print:block')}
      >
        <div className="flex items-center gap-2">
          <Users size={20} className="text-accent" aria-hidden />
          <h2 id="mr-groups-heading" className="text-title font-extrabold">
            2. All Groups Financial Report ({gs.group_count})
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Card>
            <p className="text-label text-muted">Total Group Spend</p>
            <p className="mt-1 text-title font-extrabold tabular-nums">{money(gs.total_group_spend)}</p>
          </Card>
          <Card>
            <p className="text-label text-muted">Your Share (All Groups)</p>
            <p className="mt-1 text-title font-extrabold tabular-nums">{money(gs.total_your_share)}</p>
          </Card>
          <Card>
            <div className="flex items-center gap-1.5 text-label text-muted">
              <ArrowUpRight size={15} className="text-danger" aria-hidden />
              <span>Total You Owe</span>
            </div>
            <p className={cn('mt-1 text-title font-extrabold tabular-nums', gs.total_you_owe > 0 && 'text-danger')}>
              {money(gs.total_you_owe)}
            </p>
          </Card>
          <Card>
            <div className="flex items-center gap-1.5 text-label text-muted">
              <ArrowDownLeft size={15} className="text-good" aria-hidden />
              <span>Total You Get Back</span>
            </div>
            <p className={cn('mt-1 text-title font-extrabold tabular-nums', gs.total_you_get_back > 0 && 'text-good')}>
              {money(gs.total_you_get_back)}
            </p>
          </Card>
        </div>

        {groups.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-heading">Group-by-Group Comparison</h3>
                  <p className="text-label font-medium text-muted">
                    Period spend vs your payments vs your share per group.
                  </p>
                </div>
                <Legend series={SERIES_GROUPS} />
              </div>
              <ColumnChart
                label="Group comparison"
                series={SERIES_GROUPS}
                columns={charts.groupCols}
              />
            </Card>

            {charts.grpCatRows.length > 0 && (
              <Card>
                <h3 className="text-heading">Group Spending by Category</h3>
                <BarList rows={charts.grpCatRows} color="#1E40AF" />
              </Card>
            )}

            {charts.grpPmRows.length > 0 && (
              <Card>
                <h3 className="text-heading">Group Payment Methods</h3>
                <BarList rows={charts.grpPmRows} color="#0A6F4C" />
              </Card>
            )}
          </div>
        )}

        {!groups.length ? (
          <Card>
            <EmptyState
              icon={Users}
              title="No active groups"
              body="Join or create a group to include shared balances and splits in your Monthly Master Report."
              action="Open groups"
              onAction={() => go('groups')}
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {groups.map((grp) => {
              const catTotals = new Map<string, number>();
              for (const b of grp.bills) {
                catTotals.set(b.category || 'General', (catTotals.get(b.category || 'General') || 0) + b.amount);
              }
              const grpBillCategories = Array.from(catTotals.entries())
                .sort((a, b) => b[1] - a[1])
                .map(([name, amount]) => ({
                  name,
                  amount,
                  share: grp.period_total_spend > 0 ? amount / grp.period_total_spend : 0,
                }));

              const memberPaidTotal = grp.members.reduce((s, m) => s + Math.max(0, m.total_paid), 0);
              const memberContribRows = [...grp.members]
                .sort((a, b) => b.total_paid - a.total_paid)
                .map((m) => ({
                  name: m.name,
                  amount: m.total_paid,
                  share: memberPaidTotal > 0 ? m.total_paid / memberPaidTotal : 0,
                }));

              return (
                <Card key={grp.id} className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-heading font-extrabold">{grp.name}</h3>
                        <span className="rounded-full bg-sunk px-2.5 py-0.5 text-caption font-bold text-muted">
                          {grp.group_type}
                        </span>
                      </div>
                      <p className="mt-0.5 text-label text-muted">
                        {grp.member_count} members • {grp.period_bill_count} confirmed {grp.period_bill_count === 1 ? 'bill' : 'bills'} in {meta.period_label}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-label text-muted">Current Net Balance</p>
                      <p
                        className={cn(
                          'text-title font-extrabold tabular-nums',
                          grp.net_balance > 0.01 ? 'text-good' : grp.net_balance < -0.01 ? 'text-danger' : 'text-muted'
                        )}
                      >
                        {grp.net_balance > 0.01
                          ? `Get ${money(grp.net_balance)}`
                          : grp.net_balance < -0.01
                            ? `Owe ${money(Math.abs(grp.net_balance))}`
                            : 'Paid up'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 rounded-xl bg-sunk p-3 text-center">
                    <div>
                      <p className="text-caption text-muted">Period Group Total</p>
                      <p className="text-body font-bold tabular-nums">{money(grp.period_total_spend)}</p>
                    </div>
                    <div>
                      <p className="text-caption text-muted">You Paid</p>
                      <p className="text-body font-bold tabular-nums">{money(grp.period_your_paid)}</p>
                    </div>
                    <div>
                      <p className="text-caption text-muted">Your Share</p>
                      <p className="text-body font-bold tabular-nums">{money(grp.period_your_share)}</p>
                    </div>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <h4 className="mb-1 text-label font-bold text-ink">Member Contributions (Lifetime)</h4>
                      {memberPaidTotal > 0 ? (
                        <BarList rows={memberContribRows} color="#0A6F4C" />
                      ) : (
                        <p className="mt-2 text-label text-muted">No payments recorded in this group yet.</p>
                      )}
                    </div>

                    <div>
                      <h4 className="mb-1 text-label font-bold text-ink">Group Categories ({meta.period_label})</h4>
                      {grpBillCategories.length ? (
                        <BarList rows={grpBillCategories} color="#1E40AF" />
                      ) : (
                        <p className="mt-2 text-label text-muted">No confirmed bills in {meta.period_label}.</p>
                      )}
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2 text-label font-bold text-ink">Member Net Balances</h4>
                    <div className="divide-y divide-line">
                      {grp.members.map((m, idx) => (
                        <div key={m.user_id} className="flex items-center justify-between gap-3 py-2.5 text-body">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Avatar name={m.name} index={idx + 1} size={36} />
                            <div className="min-w-0">
                              <p className="truncate font-semibold">{m.name}</p>
                              <p className="text-label text-muted">
                                Paid {money(m.total_paid)} • Share {money(m.total_share)}
                              </p>
                            </div>
                          </div>
                          <span
                            className={cn(
                              'shrink-0 font-bold tabular-nums',
                              m.net_balance > 0.01 ? 'text-good' : m.net_balance < -0.01 ? 'text-danger' : 'text-muted'
                            )}
                          >
                            {m.net_balance > 0.01
                              ? `+${money(m.net_balance)}`
                              : m.net_balance < -0.01
                                ? `-${money(Math.abs(m.net_balance))}`
                                : 'Settled'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {grp.debts.length > 0 && (
                    <div>
                      <h4 className="mb-2 text-label font-bold text-ink">Who Owes Whom</h4>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {grp.debts.map((d) => (
                          <div
                            key={`${d.from_user_id}-${d.to_user_id}`}
                            className="flex items-center justify-between rounded-xl bg-sunk px-3 py-2.5 text-body"
                          >
                            <span className="min-w-0 truncate font-semibold">
                              {d.from_name} -&gt; {d.to_name}
                            </span>
                            <b className="ml-2 shrink-0 tabular-nums text-danger">{money(d.amount)}</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {grp.bills.length > 0 && (
                    <div>
                      <h4 className="mb-1 text-label font-bold text-ink">Bills in {meta.period_label}</h4>
                      <DataTable
                        caption={`${grp.name} bills`}
                        rows={grp.bills}
                        cols={[
                          { head: 'Bill', cell: (b) => b.title },
                          { head: 'Paid by', cell: (b) => b.paid_by },
                          { head: 'Date', cell: (b) => niceDate(b.date) },
                          { head: 'Total', right: true, cell: (b) => money(b.amount) },
                          { head: 'Your share', right: true, cell: (b) => money(b.your_share) },
                        ]}
                      />
                    </div>
                  )}

                  {grp.settlements.length > 0 && (
                    <div>
                      <h4 className="mb-2 text-label font-bold text-ink">Settlements in {meta.period_label}</h4>
                      <div className="divide-y divide-line">
                        {grp.settlements.map((st) => (
                          <div key={st.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-body">
                            <span className="font-semibold">
                              {st.payer} -&gt; {st.receiver}{' '}
                              <span className="text-label font-normal text-muted">
                                ({niceDate(st.date)} • {st.payment_method})
                              </span>
                            </span>
                            <div className="flex items-center gap-2">
                              <Badge tone={st.status === 'confirmed' ? 'good' : 'warn'}>{st.status}</Badge>
                              <b className="tabular-nums">{money(st.amount)}</b>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end print:hidden">
                    <Button size="md" variant="quiet" icon={FileText} onClick={() => go(`group/${grp.id}`)}>
                      Open {grp.name}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
