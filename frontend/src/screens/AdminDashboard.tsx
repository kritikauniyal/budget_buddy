import {
  Activity,
  BarChart3,
  CheckCircle2,
  KeyRound,
  LifeBuoy,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  AdminAuditData,
  AdminGroupItem,
  AdminIntegrationItem,
  AdminOverviewData,
  AdminSupportTicketItem,
  AdminUserItem,
} from '../api/client';
import { money } from '../lib/money';
import { useStore } from '../lib/store';
import { confirmAction } from '../utils/swal';
import {
  Badge,
  BarList,
  Button,
  Card,
  Chip,
  ColumnChart,
  EmptyState,
  Legend,
  PasswordField,
  Progress,
  Segmented,
  Sheet,
  Switch,
  TextField,
  useSave,
  useToast,
} from '../ui';
import { PageHeader } from './Shell';

type AdminTab = 'overview' | 'insights' | 'vault' | 'users' | 'groups' | 'audit';

export function AdminDashboard() {
  const { api } = useStore();
  const toast = useToast();
  const { busy, run } = useSave();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [status, setStatus] = useState<'verifying' | 'ready' | 'denied'>('verifying');
  const [errMsg, setErrMsg] = useState('');

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [integrations, setIntegrations] = useState<AdminIntegrationItem[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [groups, setGroups] = useState<AdminGroupItem[]>([]);
  const [tickets, setTickets] = useState<AdminSupportTicketItem[]>([]);
  const [audit, setAudit] = useState<AdminAuditData | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [userRole, setUserRole] = useState<'all' | 'registered' | 'admin' | 'guest'>('all');

  const [editingProv, setEditingProv] = useState<AdminIntegrationItem | null>(null);
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [clearedSecrets, setClearedSecrets] = useState<string[]>([]);

  const loadAll = useCallback(async () => {
    setErrMsg('');
    try {
      const ov = await api.getAdminOverview();
      const [intgs, usrs, grps, tks, aud] = await Promise.all([
        api.getAdminIntegrations(),
        api.getAdminUsers('', 'all'),
        api.getAdminGroups(),
        api.getAdminSupportTickets(),
        api.getAdminAuditLogs(),
      ]);
      setOverview(ov);
      setIntegrations(intgs);
      setUsers(usrs);
      setGroups(grps);
      setTickets(tks);
      setAudit(aud);
      setStatus('ready');
    } catch (err) {
      setOverview(null);
      setErrMsg(err instanceof Error ? err.message : 'Administrator access required.');
      setStatus('denied');
    }
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (status !== 'ready') return;
    let active = true;
    void api
      .getAdminUsers(userSearch, userRole)
      .then((list) => {
        if (active) setUsers(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [api, status, userRole, userSearch]);

  const openIntegrationEditor = (item: AdminIntegrationItem) => {
    const initial: Record<string, string> = {};
    for (const f of item.fields) {
      initial[f.key] = f.secret ? '' : f.value || '';
    }
    setDraftEnabled(item.is_enabled);
    setDraftValues(initial);
    setClearedSecrets([]);
    setEditingProv(item);
  };

  const handleSaveIntegration = async () => {
    if (!editingProv) return;
    const ok = await run(
      async () => {
        const updated = await api.updateAdminIntegration(editingProv.provider_key, {
          is_enabled: draftEnabled,
          values: draftValues,
          clear_secrets: clearedSecrets,
        });
        setIntegrations((prev) => prev.map((x) => (x.provider_key === updated.provider_key ? updated : x)));
      },
      { text: `${editingProv.display_name} saved cleanly` }
    );
    if (ok) {
      setEditingProv(null);
      void loadAll();
    }
  };

  const handleTestIntegration = async (providerKey: string, name: string) => {
    await run(async () => {
      const res = await api.testAdminIntegration(providerKey);
      toast({ tone: res.ok ? 'good' : 'bad', text: `${name}: ${res.detail}` });
    });
  };

  const handleToggleUserStatus = async (u: AdminUserItem) => {
    const ok = await confirmAction({
      title: u.is_active ? `Deactivate ${u.full_name}?` : `Activate ${u.full_name}?`,
      text: u.is_active
        ? 'This immediately blocks sign-in and revokes all active sessions for this user.'
        : 'Re-enables account access for this user.',
      confirmButtonText: u.is_active ? 'Deactivate' : 'Activate',
      confirmButtonColor: u.is_active ? '#B0410E' : '#0A6F4C',
    });
    if (!ok) return;
    await run(
      async () => {
        await api.setAdminUserStatus(u.id, !u.is_active);
        await loadAll();
      },
      { text: `${u.full_name} ${u.is_active ? 'deactivated' : 'activated'}` }
    );
  };

  const handleToggleUserRole = async (u: AdminUserItem) => {
    const ok = await confirmAction({
      title: u.is_admin ? `Remove admin access for ${u.full_name}?` : `Grant Admin Master access to ${u.full_name}?`,
      text: u.is_admin
        ? 'They will return to standard FinMate user permissions.'
        : 'They will be able to manage third-party keys, users, and security settings.',
      confirmButtonText: u.is_admin ? 'Remove admin' : 'Grant admin',
    });
    if (!ok) return;
    await run(
      async () => {
        await api.setAdminUserRole(u.id, !u.is_admin);
        await loadAll();
      },
      { text: 'Admin role updated' }
    );
  };

  const handleForceSignOut = async (u: AdminUserItem) => {
    await run(
      async () => {
        const res = await api.revokeAdminUserSessions(u.id);
        await loadAll();
        toast({ text: `Revoked ${res.revoked_count} active session(s) for ${u.full_name}` });
      }
    );
  };

  const handleTicketStatus = async (ticketId: number, nextStatus: 'open' | 'in_review' | 'resolved') => {
    await run(
      async () => {
        await api.updateAdminSupportTicket(ticketId, nextStatus);
        await loadAll();
      },
      { text: `Ticket #${ticketId} marked ${nextStatus.replace('_', ' ')}` }
    );
  };

  if (status === 'verifying') {
    return (
      <>
        <PageHeader title="Admin Master Console" back="account" />
        <Card className="mx-auto max-w-lg py-10 text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-accent-soft text-accent">
            <Lock size={22} aria-hidden />
          </div>
          <h2 className="mt-3 text-heading">Verifying Administrator Session…</h2>
          <p className="mt-1 text-label text-muted">Checking server-side role &amp; session security before loading console controls.</p>
        </Card>
      </>
    );
  }

  if (status === 'denied' || !overview) {
    return (
      <>
        <PageHeader title="Admin Master Console" back="account" />
        <Card className="mx-auto max-w-lg">
          <EmptyState
            icon={ShieldAlert}
            title="Administrator access denied"
            body={errMsg || 'Only verified platform administrators can open the Admin Master Console.'}
            action="Retry verification"
            onAction={() => void loadAll()}
          />
        </Card>
      </>
    );
  }

  const m = overview.metrics;
  const sp = overview.security_posture;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admin Master Console"
        back="account"
        action={
          <Button size="md" variant="secondary" icon={RefreshCw} loading={busy} onClick={() => void loadAll()}>
            Refresh
          </Button>
        }
      />

      <section className="rounded-2xl bg-hero p-5 text-on-hero">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-label text-on-hero-muted">Zero-Trust Encrypted Control Plane</p>
            <h2 className="mt-0.5 text-title-lg font-extrabold">FinMate Master Administration</h2>
            <p className="mt-1 text-label text-on-hero-muted">
              Signed in as {overview.admin.full_name} ({overview.admin.email})
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-caption font-bold text-white">
              <ShieldCheck size={14} aria-hidden />
              <span>Encrypted Key Vault</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-caption font-bold text-white">
              <span>{overview.integrations_configured_count}/{overview.integrations_total_count} APIs Active</span>
            </span>
          </div>
        </div>
      </section>

      <div className="md:max-w-4xl">
        <Segmented
          label="Admin sections"
          value={tab}
          onChange={(v) => setTab(v as AdminTab)}
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'insights', label: 'Insights' },
            { value: 'vault', label: 'API Keys' },
            { value: 'users', label: `Users (${m.total_users})` },
            { value: 'groups', label: `Groups & Help` },
            { value: 'audit', label: 'Audit Log' },
          ]}
        />
      </div>

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card>
              <p className="text-label text-muted">Total Users</p>
              <p className="mt-1 text-title-lg font-extrabold tabular-nums">{m.total_users}</p>
              <p className="text-label text-muted">
                {m.registered_users} registered • {m.guest_users} guests
              </p>
            </Card>
            <Card>
              <p className="text-label text-muted">Active Sessions</p>
              <p className="mt-1 text-title-lg font-extrabold tabular-nums text-accent">{m.active_sessions}</p>
              <p className="text-label text-muted">{m.admin_users} admin accounts</p>
            </Card>
            <Card>
              <p className="text-label text-muted">Groups &amp; Bills</p>
              <p className="mt-1 text-title-lg font-extrabold tabular-nums">{m.total_groups}</p>
              <p className="text-label text-muted">{m.group_expense_count} group • {m.personal_expense_count} personal</p>
            </Card>
            <Card>
              <p className="text-label text-muted">Ledger Volume</p>
              <p className="mt-1 text-title-lg font-extrabold tabular-nums">{money(m.personal_volume + m.confirmed_group_volume)}</p>
              <p className="text-label text-muted">{m.settlement_count} settled paybacks</p>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-heading">Security Posture &amp; Hardening</h3>
                <Badge tone={sp.jwt_secret_custom ? 'good' : 'warn'}>{sp.environment}</Badge>
              </div>
              <ul className="divide-y divide-line text-body">
                {[
                  { label: 'Fernet AES+HMAC Vault Encryption', ok: sp.encryption_at_rest },
                  { label: 'Sliding-Window Auth Rate Limiter', ok: sp.rate_limiting_enabled },
                  { label: 'HTTP Security Headers (CSP/Nosniff/Frame)', ok: sp.security_headers_enabled },
                  { label: 'JWT Session JTI Revocation Enforcement', ok: sp.session_revocation_enabled },
                  { label: 'Custom Strong Signing Secret', ok: sp.jwt_secret_custom },
                ].map((row) => (
                  <li key={row.label} className="flex items-center justify-between py-2.5">
                    <span>{row.label}</span>
                    {row.ok ? (
                      <Badge tone="good">Active</Badge>
                    ) : (
                      <Badge tone="warn">Dev Default</Badge>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-label text-muted">Public origin: {sp.public_app_url}</p>
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-heading">Monthly Master Reports &amp; Channels</h3>
                <Badge tone="good">{m.master_reports_sent} sent</Badge>
              </div>
              <p className="text-label text-muted">
                Every 1st day of the month, FinMate dispatches WhatsApp + Firebase Push + In-App Master Report links automatically.
              </p>
              <div className="flex flex-wrap gap-2">
                <Chip selected={!!sp.channels?.in_app?.configured} onClick={() => setTab('vault')}>
                  In-App: Active
                </Chip>
                <Chip selected={!!sp.channels?.firebase_push?.configured} onClick={() => setTab('vault')}>
                  Firebase: {sp.channels?.firebase_push?.configured ? 'Ready' : 'Configure'}
                </Chip>
                <Chip selected={!!sp.channels?.whatsapp?.configured} onClick={() => setTab('vault')}>
                  WhatsApp: {sp.channels?.whatsapp?.configured ? 'Ready' : 'Configure'}
                </Chip>
              </div>
              <div className="pt-1">
                <Button
                  size="md"
                  variant="secondary"
                  icon={Send}
                  loading={busy}
                  onClick={async () => {
                    const ok = await confirmAction({
                      title: 'Run Master Report Dispatch?',
                      text: 'Only sends once per user per completed month (duplicate-safe).',
                      confirmButtonText: 'Run dispatch',
                    });
                    if (!ok) return;
                    await run(async () => {
                      const res = await api.triggerAdminMasterReport(true);
                      toast({ text: `Master report dispatch ran (${res.report_month}): ${res.sent} sent` });
                      await loadAll();
                    });
                  }}
                >
                  Trigger Monthly Dispatch Check
                </Button>
              </div>
            </Card>
          </div>

          {overview.business_insights && (
            <Card className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                  <TrendingUp size={20} aria-hidden />
                </div>
                <div>
                  <h3 className="text-heading">Business Insights Snapshot</h3>
                  <p className="mt-0.5 text-label text-muted">
                    {overview.business_insights.growth.active_posters_30d} active transactors (30d) •{' '}
                    {overview.business_insights.invitations.acceptance_rate}% invite conversion •{' '}
                    {money(overview.business_insights.cashflow.total_managed_volume)} total managed volume
                  </p>
                </div>
              </div>
              <Button size="md" variant="secondary" icon={BarChart3} onClick={() => setTab('insights')}>
                Open Full Business Insights
              </Button>
            </Card>
          )}
        </div>
      )}

      {tab === 'insights' && overview.business_insights && (() => {
        const bi = overview.business_insights;
        const chartSeries = [
          { name: 'Income', color: '#0A6F4C' },
          { name: 'Personal Spend', color: '#1E40AF' },
          { name: 'Group Bills', color: '#B0410E' },
        ];
        const chartColumns = bi.cashflow.monthly_series.map((pt) => ({
          label: pt.month,
          title: pt.title,
          values: [pt.income, pt.personal, pt.group],
        }));

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card>
                <p className="text-label text-muted">Total Managed Volume</p>
                <p className="mt-1 text-title-lg font-extrabold tabular-nums">
                  {money(bi.cashflow.total_managed_volume)}
                </p>
                <p className="text-label text-muted">
                  Income {money(bi.cashflow.total_income_volume)} • Net rate {bi.cashflow.net_savings_rate_pct}%
                </p>
              </Card>
              <Card>
                <p className="text-label text-muted">30d Active Transactors</p>
                <p className="mt-1 text-title-lg font-extrabold tabular-nums text-accent">
                  {bi.growth.active_posters_30d}
                </p>
                <p className="text-label text-muted">
                  +{bi.growth.signups_7d} signups (7d) • +{bi.growth.signups_30d} (30d)
                </p>
              </Card>
              <Card>
                <p className="text-label text-muted">Invite Conversion</p>
                <p className="mt-1 text-title-lg font-extrabold tabular-nums">
                  {bi.invitations.acceptance_rate}%
                </p>
                <p className="text-label text-muted">
                  {bi.invitations.accepted}/{bi.invitations.total} accepted • {bi.invitations.pending} pending
                </p>
              </Card>
              <Card>
                <p className="text-label text-muted">Average Ticket Size</p>
                <p className="mt-1 text-title-lg font-extrabold tabular-nums">
                  {money(bi.cashflow.avg_group_bill)}
                </p>
                <p className="text-label text-muted">
                  Personal avg {money(bi.cashflow.avg_personal_tx)}
                </p>
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card className="space-y-3 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-heading">6-Month Platform Cashflow</h3>
                    <p className="text-label text-muted">Confirmed income, personal expenses, and group split bills across TiDB</p>
                  </div>
                  <Legend series={chartSeries} />
                </div>
                {chartColumns.length > 0 && (
                  <ColumnChart label="6-month platform cashflow" columns={chartColumns} series={chartSeries} />
                )}
              </Card>

              <Card className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-heading">Growth &amp; Funnel</h3>
                  <Badge tone="good">{bi.growth.registered_share_pct}% registered</Badge>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-label">
                    <span className="font-semibold text-ink">Group Invite Acceptance</span>
                    <span className="font-bold tabular-nums">{bi.invitations.acceptance_rate}%</span>
                  </div>
                  <Progress
                    percent={bi.invitations.acceptance_rate}
                    tone={bi.invitations.acceptance_rate >= 50 ? 'ok' : 'close'}
                    label="Group invitation conversion rate"
                  />
                  <p className="mt-1 text-caption text-muted">
                    {bi.invitations.accepted} joined • {bi.invitations.pending} waiting • {bi.invitations.declined_or_cancelled} declined/expired
                  </p>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-label">
                    <span className="font-semibold text-ink">Notification Delivery Health</span>
                    <span className="font-bold tabular-nums">{bi.delivery_health.success_rate_pct}%</span>
                  </div>
                  <Progress
                    percent={bi.delivery_health.success_rate_pct}
                    tone={bi.delivery_health.failed > 0 ? 'close' : 'ok'}
                    label="Notification delivery health"
                  />
                  <p className="mt-1 text-caption text-muted">
                    {bi.delivery_health.sent} delivered • {bi.delivery_health.skipped} skipped • {bi.delivery_health.failed} failed
                  </p>
                </div>

                <div className="border-t border-line pt-3">
                  <p className="text-label font-semibold">Acquisition Sources ({bi.growth.referral_signups} referrals)</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {bi.growth.top_sources.map((src) => (
                      <Badge key={src.source} tone="good">
                        {src.source}: {src.users}
                      </Badge>
                    ))}
                  </div>
                </div>
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-heading">Top Spending Categories</h3>
                  <span className="text-label text-muted">Personal + Confirmed Group</span>
                </div>
                {bi.top_categories.length === 0 ? (
                  <p className="py-6 text-label text-muted">No confirmed expense transactions recorded yet.</p>
                ) : (
                  <BarList
                    color="#1E40AF"
                    rows={bi.top_categories.map((c) => ({
                      name: `${c.category} (${c.count})`,
                      amount: c.amount,
                      share: c.share / 100,
                    }))}
                  />
                )}
              </Card>

              <Card>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-heading">Payment Method Mix</h3>
                  <span className="text-label text-muted">UPI, Cash &amp; Cards</span>
                </div>
                {bi.payment_methods.length === 0 ? (
                  <p className="py-6 text-label text-muted">No payment method data recorded yet.</p>
                ) : (
                  <BarList
                    color="#0A6F4C"
                    rows={bi.payment_methods.map((pm) => ({
                      name: `${pm.method} (${pm.count})`,
                      amount: pm.amount,
                      share: pm.share / 100,
                    }))}
                  />
                )}
              </Card>
            </div>

            <Card>
              <h3 className="text-heading">Product Adoption &amp; Approval Backlog</h3>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <div className="rounded-xl bg-sunk p-3">
                  <p className="text-caption text-muted">Savings Goals</p>
                  <p className="mt-0.5 text-heading font-extrabold tabular-nums">
                    {bi.engagement.active_goals} active
                  </p>
                  <p className="text-caption text-muted">{money(bi.engagement.total_goals_saved)} saved</p>
                </div>
                <div className="rounded-xl bg-sunk p-3">
                  <p className="text-caption text-muted">Monthly Budgets</p>
                  <p className="mt-0.5 text-heading font-extrabold tabular-nums">{bi.engagement.budgets_count}</p>
                  <p className="text-caption text-muted">Configured plans</p>
                </div>
                <div className="rounded-xl bg-sunk p-3">
                  <p className="text-caption text-muted">Recurring Bills</p>
                  <p className="mt-0.5 text-heading font-extrabold tabular-nums">{bi.engagement.active_recurring}</p>
                  <p className="text-caption text-muted">Active schedules</p>
                </div>
                <div className="rounded-xl bg-sunk p-3">
                  <p className="text-caption text-muted">Rent Pools</p>
                  <p className="mt-0.5 text-heading font-extrabold tabular-nums">{bi.engagement.rent_pools_count}</p>
                  <p className="text-caption text-muted">{money(bi.engagement.rent_pool_collected)} collected</p>
                </div>
                <div className="rounded-xl bg-sunk p-3">
                  <p className="text-caption text-muted">Pending Backlog</p>
                  <p className="mt-0.5 text-heading font-extrabold tabular-nums">
                    {bi.engagement.pending_approval_bills + bi.engagement.pending_amount_bills}
                  </p>
                  <p className="text-caption text-muted">
                    {bi.engagement.pending_approval_bills} approval • {bi.engagement.pending_amount_bills} amount
                  </p>
                </div>
              </div>
            </Card>
          </div>
        );
      })()}

      {tab === 'vault' && (
        <div className="grid gap-4 md:grid-cols-2">
          {integrations.map((item) => (
            <Card key={item.provider_key} className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-heading">{item.display_name}</h3>
                    <p className="mt-0.5 text-label text-muted">{item.description}</p>
                  </div>
                  <Badge tone={!item.is_enabled ? 'bad' : item.configured ? 'good' : 'warn'}>
                    {!item.is_enabled ? 'Disabled' : item.configured ? 'Configured' : 'Needs Keys'}
                  </Badge>
                </div>

                <ul className="mt-3 divide-y divide-line text-label">
                  {item.fields.map((f) => (
                    <li key={f.key} className="flex items-center justify-between gap-2 py-2">
                      <span className="truncate font-medium text-muted">{f.label}</span>
                      <span className="shrink-0 font-bold text-ink">
                        {f.secret
                          ? f.has_value
                            ? `${f.masked_preview || '••••'} (${f.source})`
                            : 'Not set'
                          : f.value
                            ? `${String(f.value).slice(0, 26)}${String(f.value).length > 26 ? '…' : ''}`
                            : 'Not set'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="md" icon={KeyRound} onClick={() => openIntegrationEditor(item)}>
                  Configure keys
                </Button>
                <Button
                  size="md"
                  variant="secondary"
                  loading={busy}
                  onClick={() => void handleTestIntegration(item.provider_key, item.display_name)}
                >
                  Verify
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === 'users' && (
        <Card className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <TextField
                label="Search users"
                placeholder="Name, email, or phone..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {(['all', 'registered', 'admin', 'guest'] as const).map((r) => (
                <Chip key={r} selected={userRole === r} onClick={() => setUserRole(r)}>
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </Chip>
              ))}
            </div>
          </div>

          <div className="divide-y divide-line">
            {users.map((u) => {
              const isSelf = u.id === overview.admin.id;
              return (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-body font-bold">
                        {u.full_name} {isSelf && '(You)'}
                      </p>
                      <Badge tone={u.is_active ? 'good' : 'bad'}>
                        {u.is_active ? 'Active' : 'Disabled'}
                      </Badge>
                      {u.is_admin && <Badge tone="warn">Admin</Badge>}
                      {u.is_guest && <Badge tone="warn">Guest</Badge>}
                    </div>
                    <p className="text-label text-muted">
                      #{u.id} • {u.email} {u.phone ? `• ${u.phone}` : ''} • {u.active_sessions} live session(s)
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {!u.is_guest && (
                      <Button
                        size="md"
                        variant="secondary"
                        disabled={busy || isSelf}
                        onClick={() => void handleToggleUserRole(u)}
                      >
                        {u.is_admin ? 'Remove admin' : 'Make admin'}
                      </Button>
                    )}
                    <Button
                      size="md"
                      variant={u.is_active ? 'dangerSoft' : 'secondary'}
                      disabled={busy || isSelf}
                      onClick={() => void handleToggleUserStatus(u)}
                    >
                      {u.is_active ? 'Deactivate' : 'Activate'}
                    </Button>
                    <Button
                      size="md"
                      variant="quiet"
                      icon={LogOut}
                      disabled={busy || u.active_sessions === 0 || isSelf}
                      onClick={() => void handleForceSignOut(u)}
                    >
                      Kill sessions
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === 'groups' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <Users size={18} className="text-accent" aria-hidden />
              <h3 className="text-heading">All Groups ({groups.length})</h3>
            </div>
            <div className="divide-y divide-line">
              {groups.map((g) => (
                <div key={g.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-body font-bold">{g.name}</p>
                    <p className="text-label text-muted">
                      {g.group_type} • {g.member_count} members • {g.bill_count} bills • Split: {g.default_split_type} ({g.default_payment_method})
                    </p>
                  </div>
                  <Badge tone={g.required_approvals > 0 ? 'good' : 'warn'}>
                    {g.required_approvals} appr.
                  </Badge>
                </div>
              ))}
              {!groups.length && <p className="py-4 text-body text-muted">No groups recorded yet.</p>}
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <LifeBuoy size={18} className="text-accent" aria-hidden />
              <h3 className="text-heading">Support &amp; Privacy Tickets ({tickets.length})</h3>
            </div>
            <div className="divide-y divide-line">
              {tickets.map((t) => (
                <div key={t.id} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-body font-bold">#{t.id} {t.subject}</p>
                      <p className="text-label text-muted">{t.user_name} ({t.user_email}) • {t.category}</p>
                    </div>
                    <Badge tone={t.status === 'resolved' ? 'good' : t.status === 'in_review' ? 'warn' : 'bad'}>
                      {t.status}
                    </Badge>
                  </div>
                  <p className="text-label text-ink">{t.message}</p>
                  <div className="flex flex-wrap gap-2">
                    {(['open', 'in_review', 'resolved'] as const).map((st) => (
                      <Button
                        key={st}
                        size="md"
                        variant={t.status === st ? 'primary' : 'quiet'}
                        disabled={busy || t.status === st}
                        onClick={() => void handleTicketStatus(t.id, st)}
                      >
                        {st.replace('_', ' ')}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
              {!tickets.length && <p className="py-4 text-body text-muted">No support tickets yet.</p>}
            </div>
          </Card>
        </div>
      )}

      {tab === 'audit' && audit && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <Activity size={18} className="text-accent" aria-hidden />
              <h3 className="text-heading">Security &amp; Admin Audit Trail</h3>
            </div>
            <div className="divide-y divide-line">
              {audit.activities.map((a) => (
                <div key={a.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-body font-semibold">{a.actor_name}</p>
                    <span className="text-caption text-muted">{a.created_at}</span>
                  </div>
                  <p className="text-label text-ink">{a.summary}</p>
                  <p className="text-caption text-muted">
                    {a.action} {a.ip_address ? `• IP ${a.ip_address}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <Send size={18} className="text-accent" aria-hidden />
              <h3 className="text-heading">Multi-Channel Delivery Logs</h3>
            </div>
            <div className="divide-y divide-line">
              {audit.deliveries.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="text-body font-semibold">
                      User #{d.user_id} • {d.channel}
                    </p>
                    <p className="truncate text-caption text-muted">
                      {d.error_detail || d.provider_ref || d.created_at}
                    </p>
                  </div>
                  <Badge
                    tone={
                      d.status === 'delivered' || d.status === 'sent'
                        ? 'good'
                        : d.status === 'failed'
                          ? 'bad'
                          : 'warn'
                    }
                  >
                    {d.status === 'sent' || d.status === 'delivered' ? (
                      <span className="inline-flex items-center gap-1"><CheckCircle2 size={12} aria-hidden />{d.status}</span>
                    ) : d.status === 'failed' ? (
                      <span className="inline-flex items-center gap-1"><XCircle size={12} aria-hidden />{d.status}</span>
                    ) : (
                      d.status
                    )}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <Sheet
        open={Boolean(editingProv)}
        onClose={() => setEditingProv(null)}
        title={editingProv ? `Configure ${editingProv.display_name}` : 'Configure integration'}
        busy={busy}
        footer={
          <Button full loading={busy} onClick={() => void handleSaveIntegration()}>
            Save &amp; Encrypt Keys
          </Button>
        }
      >
        {editingProv && (
          <div className="space-y-4">
            <Card className="bg-sunk px-4 py-1">
              <Switch
                label={`Enable ${editingProv.display_name}`}
                checked={draftEnabled}
                onChange={setDraftEnabled}
              />
            </Card>
            {editingProv.fields.map((f) =>
              f.secret ? (
                <div key={f.key} className="space-y-1.5">
                  <PasswordField
                    label={f.label}
                    placeholder={
                      clearedSecrets.includes(f.key)
                        ? 'Secret cleared on save'
                        : f.has_value
                          ? `Current: ${f.masked_preview || '••••'} (leave blank to keep)`
                          : f.placeholder || 'Enter secret'
                    }
                    value={draftValues[f.key] ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftValues((prev) => ({ ...prev, [f.key]: val }));
                      if (val) setClearedSecrets((prev) => prev.filter((x) => x !== f.key));
                    }}
                  />
                  {f.has_value && !clearedSecrets.includes(f.key) && (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="md"
                        variant="quiet"
                        onClick={() => {
                          setClearedSecrets((prev) => [...prev, f.key]);
                          setDraftValues((prev) => ({ ...prev, [f.key]: '' }));
                        }}
                      >
                        Clear stored secret
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <TextField
                  key={f.key}
                  label={f.label}
                  placeholder={f.placeholder}
                  value={draftValues[f.key] ?? ''}
                  onChange={(e) => setDraftValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
                />
              )
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
