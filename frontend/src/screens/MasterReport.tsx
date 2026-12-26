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
import { useCallback, useEffect, useState } from 'react';
import type { MasterReportData } from '../api/client';
import { cn } from '../lib/cn';
import { niceDate } from '../lib/dates';
import { go } from '../lib/hooks';
import { money } from '../lib/money';
import { useStore } from '../lib/store';
import { Badge, Button, Card, CategoryIcon, EmptyState, Row, useToast } from '../ui';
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

export function MasterReport() {
  const { api } = useStore();
  const toast = useToast();
  const initial = parseMonthYearFromLocation();
  const [picked, setPicked] = useState<{ month?: number; year?: number }>(initial);
  const [status, setStatus] = useState<'verifying' | 'ready' | 'error'>('verifying');
  const [errMsg, setErrMsg] = useState('');
  const [report, setReport] = useState<MasterReportData | null>(null);
  const [downloading, setDownloading] = useState(false);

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

  if (status === 'error' || !report) {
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
      </section>

      {/* SECTION 1: PERSONAL FINANCIAL REPORT */}
      <section aria-labelledby="mr-personal-heading" className="space-y-4">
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

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h3 className="text-heading">Personal Spending by Category</h3>
            {personal.category_breakdown.length ? (
              <ul className="mt-3 space-y-3">
                {personal.category_breakdown.map((c) => (
                  <li key={c.category} className="flex items-center gap-3">
                    <CategoryIcon name={c.category} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between gap-2 text-body">
                        <span className="truncate font-bold">{c.category}</span>
                        <span className="shrink-0 font-bold tabular-nums">{money(c.amount)}</span>
                      </div>
                      <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-sunk">
                        <div className="h-full rounded-full bg-chart-spent" style={{ width: `${c.percentage}%` }} />
                      </div>
                    </div>
                    <span className="w-12 text-right text-label font-semibold text-muted">{c.percentage}%</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-body text-muted">No personal expenses recorded in {meta.period_label}.</p>
            )}
          </Card>

          <Card>
            <h3 className="text-heading">Payment Methods &amp; Budget Performance</h3>
            {personal.payment_method_breakdown.length ? (
              <ul className="mt-3 divide-y divide-line">
                {personal.payment_method_breakdown.map((pm) => (
                  <li key={pm.payment_method} className="flex items-center justify-between py-2 text-body">
                    <span className="font-semibold">
                      {pm.payment_method} <span className="text-label text-muted">({pm.count})</span>
                    </span>
                    <span className="font-bold tabular-nums">
                      {money(pm.amount)} <span className="text-label text-muted">({pm.percentage}%)</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-body text-muted">No personal payments in {meta.period_label}.</p>
            )}
            {personal.budget_performance.has_budget && personal.budget_performance.overall && (
              <div className="mt-4 rounded-xl bg-sunk p-3">
                <div className="flex items-center justify-between text-label">
                  <span className="font-bold text-ink">Monthly Personal Budget</span>
                  <Badge
                    tone={
                      personal.budget_performance.overall.utilization_pct > 100
                        ? 'bad'
                        : personal.budget_performance.overall.utilization_pct >= 80
                          ? 'warn'
                          : 'good'
                    }
                  >
                    {personal.budget_performance.overall.utilization_pct}% used
                  </Badge>
                </div>
                <p className="mt-1 text-label text-muted">
                  Spent {money(personal.budget_performance.overall.spent)} of{' '}
                  {money(personal.budget_performance.overall.budgeted)}
                </p>
              </div>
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
      <section aria-labelledby="mr-groups-heading" className="space-y-4">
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
            {groups.map((grp) => (
              <Card key={grp.id} className="space-y-4">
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

                <div>
                  <h4 className="mb-2 text-label font-bold text-ink">Member Balances</h4>
                  <div className="divide-y divide-line">
                    {grp.members.map((m) => (
                      <div key={m.user_id} className="flex items-center justify-between py-2 text-body">
                        <div>
                          <span className="font-semibold">{m.name}</span>
                          <span className="ml-2 text-label text-muted">
                            Paid {money(m.total_paid)} • Share {money(m.total_share)}
                          </span>
                        </div>
                        <span
                          className={cn(
                            'font-bold tabular-nums',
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

                {grp.bills.length > 0 && (
                  <div>
                    <h4 className="mb-1 text-label font-bold text-ink">Bills in {meta.period_label}</h4>
                    <div className="-mx-2 divide-y divide-line">
                      {grp.bills.map((gb) => (
                        <div key={gb.id} className="flex items-center justify-between gap-3 px-2 py-2 text-body">
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{gb.title}</p>
                            <p className="text-label text-muted">
                              {niceDate(gb.date)} • Paid by {gb.paid_by} • {gb.payment_method}
                            </p>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="font-bold">{money(gb.amount)}</p>
                            <p className="text-label text-muted">Your share: {money(gb.your_share)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex justify-end print:hidden">
                  <Button
                    size="md"
                    variant="quiet"
                    icon={FileText}
                    onClick={() => go(`group/${grp.id}`)}
                  >
                    Open {grp.name}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
