import {
  Activity,
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  Download,
  FileText,
  Inbox,
  LifeBuoy,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Settings,
  Shield,
  Sun,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  AccountActivity,
  FullAlertPrefs,
  NotificationChannelsInfo,
  SessionInfo,
  SupportTicketItem,
  UnusualAlert,
} from '../api/client';
import { SupportSheet } from '../forms/SupportSheet';
import { niceDate } from '../lib/dates';
import { go, useTheme } from '../lib/hooks';
import { money } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { Notice } from '../lib/types';
import { confirmAction, confirmDelete } from '../utils/swal';
import {
  Badge,
  Button,
  Card,
  CategoryIcon,
  Chip,
  EmptyState,
  IconButton,
  MoreDetails,
  PasswordField,
  Row,
  Segmented,
  SelectField,
  Sheet,
  Switch,
  TextField,
  useSave,
  useToast,
} from '../ui';
import { PageHeader } from './Shell';

const TYPE_FILTERS = [
  { id: '', label: 'All' },
  { id: 'master_report', label: 'Master Reports' },
  { id: 'approval_needed', label: 'Needs Approval' },
  { id: 'expense_approved,expense_rejected', label: 'Approvals' },
  { id: 'group_invite', label: 'Invitations' },
  { id: 'expense_added', label: 'Group Expenses' },
  { id: 'settlement', label: 'Settlements' },
  { id: 'pending_reminder', label: 'Pending' },
  { id: 'pending_overdue', label: 'Overdue' },
  { id: 'budget_warning,budget_exceeded', label: 'Budget Alerts' },
  { id: 'savings_goal', label: 'Savings' },
  { id: 'recurring_reminder', label: 'Recurring' },
  { id: 'unusual_spending', label: 'Unusual Spending' },
  { id: 'security', label: 'Security' },
];

const PREF_ITEMS: Array<{ key: keyof FullAlertPrefs; label: string; hint: string }> = [
  {
    key: 'pending_reminders',
    label: 'Pending Amount Reminders',
    hint: '24h, 48h & 72h reminders for unconfirmed group cash expenses',
  },
  {
    key: 'budget_alerts',
    label: 'Smart Budget Thresholds',
    hint: 'Alerts when spending hits 80%, 100%, or exceeds budget limits',
  },
  {
    key: 'savings_alerts',
    label: 'Savings Goal Milestones',
    hint: 'Celebrate reaching target amounts on your savings goals',
  },
  {
    key: 'unusual_spending_alerts',
    label: 'Unusual Spending Detection',
    hint: 'Notify when category spend exceeds your historical average',
  },
  {
    key: 'recurring_alerts',
    label: 'Recurring Expense Executions',
    hint: 'Updates when scheduled recurring bills run automatically',
  },
  {
    key: 'group_updates',
    label: 'Group Activity Updates',
    hint: 'Notifications when members join or record shared expenses',
  },
  {
    key: 'settlement_updates',
    label: 'Settlement Confirmations',
    hint: 'Alerts when balances are settled up in your groups',
  },
];

export function Account({ onSignOut, isGuest = false, isAdmin = false }: { onSignOut: () => void; isGuest?: boolean; isAdmin?: boolean }) {
  const { profile, notices } = useData();
  const unread = notices.filter((n) => !n.read).length;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={profile.name} back={isGuest ? 'groups' : 'home'} />
      <div className="flex flex-col gap-5">
        <Card className="p-1">
          <Row
            lead={<User size={22} aria-hidden />}
            title="Your details & theme"
            note="Name, phone, currency, language, light/dark mode"
            onClick={() => go('profile')}
            chevron
          />
          <Row
            lead={<Bell size={22} aria-hidden />}
            title="Notification Center"
            note="Unread alerts, filters & reminders"
            end={unread > 0 ? <Badge tone="warn">{unread} new</Badge> : undefined}
            onClick={() => go('alerts')}
            chevron
          />
          <Row
            lead={<Inbox size={22} aria-hidden />}
            title="Group Inbox"
            note="Shared expenses & pending amounts across groups"
            onClick={() => go('inbox')}
            chevron
          />
          {!isGuest && (
            <>
              <Row
                lead={<Settings size={22} aria-hidden />}
                title="Alert preferences"
                note="Choose which FinMate alerts you receive"
                onClick={() => go('alerts/settings')}
                chevron
              />
              <Row
                lead={<Tag size={22} aria-hidden />}
                title="Categories"
                note="Add your own expense & income categories"
                onClick={() => go('categories')}
                chevron
              />
            </>
          )}
          {!isGuest && isAdmin && (
            <Row
              lead={<Shield size={22} className="text-accent" aria-hidden />}
              title="Admin Master Console"
              note="Manage all API keys, users, sessions & security"
              end={<Badge tone="warn">Admin</Badge>}
              onClick={() => go('admin')}
              chevron
            />
          )}
          <Row
            lead={<Shield size={22} aria-hidden />}
            title="Password & active sessions"
            note="Change password, revoke devices & security log"
            onClick={() => go('security')}
            chevron
          />
          <Row
            lead={<LifeBuoy size={22} aria-hidden />}
            title="Help & FAQ"
            note="Answers about splits, settlements & privacy"
            onClick={() => go('help')}
            chevron
          />
        </Card>
        <Button variant="secondary" icon={LogOut} full onClick={onSignOut}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

export function ProfileScreen({ isGuest = false }: { isGuest?: boolean }) {
  const store = useStore();
  const { profile } = useData();
  const { busy, run } = useSave();
  const [themeMode, setThemeMode] = useTheme();
  const dark = themeMode === 'dark';
  const [p, setP] = useState(profile);
  const [error, setError] = useState('');

  return (
    <form
      noValidate
      className="mx-auto flex max-w-xl flex-col gap-4 *:[header]:mb-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!p.name.trim()) return setError('Enter your name.');
        void run(() => store.saveProfile(p), { text: 'Profile saved' });
      }}
    >
      <PageHeader title="Your details" back={isGuest ? 'groups' : 'account'} />
      <TextField
        label="Name"
        autoComplete="name"
        value={p.name}
        error={error}
        onChange={(e) => {
          setP({ ...p, name: e.target.value });
          setError('');
        }}
      />
      <TextField label="Email" value={p.email} disabled hint="This can't be changed." />
      <TextField
        label="Phone (optional)"
        type="tel"
        autoComplete="tel"
        value={p.phone}
        onChange={(e) => setP({ ...p, phone: e.target.value })}
      />
      <SelectField
        label="Currency"
        value={p.currency}
        onValue={(currency) => setP({ ...p, currency })}
        options={[
          { value: 'INR', label: '₹ Indian rupee' },
          { value: 'USD', label: '$ US dollar' },
          { value: 'EUR', label: '€ Euro' },
          { value: 'GBP', label: '£ British pound' },
        ]}
      />
      <SelectField
        label="Language"
        value={p.language}
        onValue={(language) => setP({ ...p, language })}
        options={['English', 'हिंदी', 'Español'].map((l) => ({ value: l, label: l }))}
      />
      <Card className="flex items-center justify-between gap-3 py-3">
        <div className="flex items-center gap-3">
          {dark ? <Moon size={20} aria-hidden /> : <Sun size={20} aria-hidden />}
          <div>
            <p className="text-body font-semibold">Appearance</p>
            <p className="text-label text-muted">{dark ? 'Dark theme active' : 'Light theme active'}</p>
          </div>
        </div>
        <Button
          type="button"
          size="md"
          variant="secondary"
          icon={dark ? Sun : Moon}
          onClick={() => setThemeMode(dark ? 'light' : 'dark')}
        >
          {dark ? 'Switch to Light' : 'Switch to Dark'}
        </Button>
      </Card>
      <Button type="submit" full loading={busy}>
        {busy ? 'Saving' : 'Save changes'}
      </Button>
    </form>
  );
}

export function Alerts({
  onOpenAction,
  isGuest = false,
}: {
  onOpenAction?: (actionUrl: string) => void;
  isGuest?: boolean;
}) {
  const store = useStore();
  const { busy, run } = useSave();
  const [items, setItems] = useState<Notice[]>([]);
  const [unusual, setUnusual] = useState<UnusualAlert[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const [notes, alerts] = await Promise.all([
        store.api.getNotificationsFiltered({ unreadOnly, typeFilter, limit: 50 }),
        isGuest ? Promise.resolve([]) : store.api.getUnusualAlerts().catch(() => []),
      ]);
      setItems(notes);
      setUnusual(alerts);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [store.api, unreadOnly, typeFilter, isGuest]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleOpen = async (n: Notice) => {
    if (!n.read) {
      await store.markNoticeRead(n.id).catch(() => {});
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    }
    if (onOpenAction && n.actionUrl) {
      onOpenAction(n.actionUrl);
    } else {
      go(n.route || 'home');
    }
  };

  const handleMarkAllRead = async () => {
    await run(
      async () => {
        await store.markNoticesRead();
        setItems((prev) => prev.map((x) => ({ ...x, read: true })));
      },
      { text: 'All notifications marked as read' }
    );
  };

  const handleClearRead = async () => {
    await run(
      async () => {
        await store.api.clearReadNotices();
        await loadList();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      { text: 'Cleared read notifications' }
    );
  };

  const handleDeleteNotice = async (id: string) => {
    await run(async () => {
      await store.api.deleteNotice(id);
      setItems((prev) => prev.filter((x) => x.id !== id));
      window.dispatchEvent(new Event('finmate-notifications-updated'));
    });
  };

  const handleDismissUnusual = async (id: number) => {
    await run(
      async () => {
        await store.api.dismissUnusualAlert(id);
        setUnusual((prev) => prev.filter((a) => a.id !== id));
      },
      { text: 'Alert dismissed' }
    );
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Notification Center"
        back={isGuest ? 'groups' : 'home'}
        action={
          <div className="flex items-center gap-1.5">
            {items.some((n) => !n.read) && (
              <Button size="md" variant="link" icon={CheckCheck} loading={busy} onClick={() => void handleMarkAllRead()}>
                <span className="hidden sm:inline">Mark all read</span>
                <span className="sm:hidden">Read all</span>
              </Button>
            )}
            {items.some((n) => n.read) && (
              <Button size="md" variant="quiet" icon={Trash2} loading={busy} onClick={() => void handleClearRead()}>
                <span className="hidden sm:inline">Clear read</span>
                <span className="sm:hidden">Clear</span>
              </Button>
            )}
            {!isGuest && (
              <IconButton icon={Settings} label="Notification preferences" onClick={() => go('alerts/settings')} />
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {TYPE_FILTERS.map((f) => (
            <Chip key={f.id} selected={typeFilter === f.id} onClick={() => setTypeFilter(f.id)}>
              {f.label}
            </Chip>
          ))}
        </div>
        <Card className="px-4 py-1">
          <Switch label="Show unread notifications only" checked={unreadOnly} onChange={setUnreadOnly} />
        </Card>
      </div>

      {!isGuest && unusual.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 flex items-center gap-2 text-heading text-warn">
            <AlertTriangle size={18} aria-hidden />
            <span>Unusual Spending Insights</span>
          </h2>
          <div className="flex flex-col gap-2.5">
            {unusual.map((a) => (
              <Card key={a.id} className="border border-warn/30 bg-warn-soft p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-body font-bold">{a.title || a.category_name || 'Unusual Spending'}</p>
                    <p className="mt-0.5 text-label text-ink">{a.reason || a.message}</p>
                    <p className="mt-1 text-caption text-muted">
                      {[
                        a.comparison_period,
                        a.spending_difference != null ? `+${money(Number(a.spending_difference))}` : null,
                        a.created_at ? niceDate(a.created_at) : null,
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </p>
                  </div>
                  <Button size="md" variant="quiet" icon={X} onClick={() => void handleDismissUnusual(a.id)}>
                    Dismiss
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <Card>
          <p className="py-6 text-center text-body text-muted">Loading notifications…</p>
        </Card>
      ) : items.length ? (
        <Card className="divide-y divide-line p-1">
          {items.map((n) => (
            <div key={n.id} className="flex items-center gap-1 pr-2">
              <div className="min-w-0 flex-1">
                <Row
                  title={n.title}
                  note={`${n.body} • ${niceDate(n.date)}`}
                  onClick={() => void handleOpen(n)}
                  lead={
                    <span className={n.read ? 'size-2.5 rounded-full bg-transparent' : 'size-2.5 rounded-full bg-accent'}>
                      {!n.read && <span className="sr-only">Unread</span>}
                    </span>
                  }
                  chevron
                />
              </div>
              <IconButton
                icon={Trash2}
                label={`Delete notification ${n.title}`}
                onClick={() => void handleDeleteNotice(n.id)}
              />
            </div>
          ))}
        </Card>
      ) : (
        <Card>
          <EmptyState
            icon={Bell}
            title="You're all caught up"
            body="Group invitations, pending reminders, budget warnings, and security updates appear here."
          />
        </Card>
      )}
    </div>
  );
}

export function AlertSettings() {
  const { api } = useStore();
  const toast = useToast();
  const [prefs, setPrefs] = useState<FullAlertPrefs | null>(null);
  const [channels, setChannels] = useState<NotificationChannelsInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.getFullAlerts().catch(() => ({
        pending_reminders: true,
        budget_alerts: true,
        savings_alerts: true,
        unusual_spending_alerts: true,
        recurring_alerts: true,
        group_updates: true,
        settlement_updates: true,
        push_enabled: true,
        whatsapp_enabled: false,
      })),
      api.getNotificationChannels().catch(() => null),
    ])
      .then(([p, ch]) => {
        setPrefs(p);
        setChannels(ch);
      })
      .finally(() => setLoading(false));
  }, [api]);

  const toggle = (key: keyof FullAlertPrefs) => async (val: boolean) => {
    if (!prefs) return;
    const next = { ...prefs, [key]: val };
    setPrefs(next);
    try {
      await api.saveFullAlerts(next);
      toast({ text: 'Preference updated' });
    } catch {
      setPrefs(prefs);
      toast({ tone: 'bad', text: 'Could not update preference' });
    }
  };

  const toggleGroup = (keys: Array<keyof FullAlertPrefs>) => async (val: boolean) => {
    if (!prefs) return;
    const next = { ...prefs };
    keys.forEach((k) => {
      next[k] = val;
    });
    setPrefs(next);
    try {
      await api.saveFullAlerts(next);
      toast({ text: 'Alert settings updated' });
    } catch {
      setPrefs(prefs);
      toast({ tone: 'bad', text: 'Could not update alert settings' });
    }
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 *:[header]:mb-0">
      <PageHeader title="Alert settings" back="alerts" />
      {loading || !prefs ? (
        <Card>
          <p className="py-6 text-center text-body text-muted">Loading preferences…</p>
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-line py-1.5">
            <Switch
              label="My spending"
              hint="Close to a budget limit, unusual spending, or a goal reached"
              checked={Boolean(prefs.budget_alerts || prefs.unusual_spending_alerts || prefs.savings_alerts)}
              onChange={(v) => void toggleGroup(['budget_alerts', 'unusual_spending_alerts', 'savings_alerts'])(v)}
            />
            <Switch
              label="Regular bills"
              hint="When a recurring bill is due and recorded"
              checked={Boolean(prefs.recurring_alerts)}
              onChange={(v) => void toggleGroup(['recurring_alerts'])(v)}
            />
            <Switch
              label="Groups"
              hint="New bills, payments, and amounts still missing"
              checked={Boolean(prefs.group_updates || prefs.settlement_updates || prefs.pending_reminders)}
              onChange={(v) => void toggleGroup(['group_updates', 'settlement_updates', 'pending_reminders'])(v)}
            />
          </Card>

          <MoreDetails summary="Fine-tune individual alerts">
            <Card className="divide-y divide-line py-1.5">
              {PREF_ITEMS.map((item) => (
                <Switch
                  key={item.key}
                  label={item.label}
                  hint={item.hint}
                  checked={Boolean(prefs[item.key])}
                  onChange={(v) => void toggle(item.key)(v)}
                />
              ))}
            </Card>
          </MoreDetails>

          <Card className="divide-y divide-line py-2">
            <div className="pb-2">
              <h2 className="text-heading">Delivery channels</h2>
              <p className="mt-0.5 text-label text-muted">
                Every alert shows in your FinMate Notification Center and forwards to configured channels.
              </p>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <div>
                <p className="text-body font-semibold">App Notification Center</p>
                <p className="text-label text-muted">In-app inbox and badge alerts</p>
              </div>
              <Badge tone="good">Always active</Badge>
            </div>
            <Switch
              label="Firebase Push Notifications"
              hint={
                channels?.firebase_push.configured
                  ? `Connected (${channels.firebase_push.device_count} device)`
                  : 'Ready — connects automatically when Firebase keys are added'
              }
              checked={Boolean(prefs.push_enabled ?? true)}
              onChange={(v) => void toggle('push_enabled')(v)}
            />
            <Switch
              label="WhatsApp Alerts"
              hint={
                channels?.whatsapp.configured
                  ? channels.whatsapp.has_phone
                    ? 'Connected to your phone number'
                    : 'Add your phone number in Profile to receive WhatsApp alerts'
                  : 'Ready — connects automatically when WhatsApp API keys are added'
              }
              checked={Boolean(prefs.whatsapp_enabled)}
              onChange={(v) => void toggle('whatsapp_enabled')(v)}
            />
          </Card>
        </>
      )}
    </div>
  );
}

export function Categories() {
  const store = useStore();
  const { categories } = useData();
  const { busy, run } = useSave();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#1D55D0');
  const [error, setError] = useState('');

  const colors: [string, string][] = [
    ['#1D55D0', 'Blue'],
    ['#0F766E', 'Teal'],
    ['#6547BF', 'Purple'],
    ['#B3195F', 'Pink'],
    ['#B8480F', 'Orange'],
    ['#8F6200', 'Gold'],
  ];

  const list = categories.filter((c) => c.kind === kind);

  const submit = async () => {
    const n = name.trim();
    if (!n) return setError('Give it a name.');
    if (list.some((c) => c.name.toLowerCase() === n.toLowerCase())) {
      return setError(`You already have ${n}.`);
    }
    if (await run(() => store.saveCategory({ name: n, kind, color, custom: true }), { text: `${n} added` })) {
      setOpen(false);
      setName('');
    }
  };

  const handleDelete = async (catName: string) => {
    const ok = await confirmDelete({
      title: `Delete "${catName}" category?`,
      text: 'Existing transactions keep their history.',
      confirmButtonText: 'Delete category',
    });
    if (!ok) return;
    await run(() => store.deleteCategory(catName, kind), { text: `${catName} deleted` });
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Categories"
        back="account"
        action={
          <Button size="md" icon={Plus} onClick={() => setOpen(true)}>
            Add
          </Button>
        }
      />
      <div className="mb-4 max-w-xs">
        <Segmented
          label="Category type"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'expense', label: 'Expenses' },
            { value: 'income', label: 'Income' },
          ]}
        />
      </div>
      <Card className="p-1">
        {list.map((c) => (
          <Row
            key={`${c.kind}-${c.name}`}
            lead={<CategoryIcon name={c.name} color={c.color} size={38} />}
            title={c.name}
            end={
              c.custom && (
                <IconButton icon={Trash2} label={`Delete ${c.name}`} onClick={() => void handleDelete(c.name)} />
              )
            }
          />
        ))}
      </Card>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        title={`New ${kind} category`}
        footer={
          <Button full loading={busy} onClick={() => void submit()}>
            {busy ? 'Saving' : 'Save'}
          </Button>
        }
      >
        <TextField
          label="Name"
          placeholder={kind === 'income' ? 'Consulting' : 'Pets'}
          value={name}
          error={error}
          onChange={(e) => {
            setName(e.target.value);
            setError('');
          }}
        />
        <div>
          <p className="mb-2 text-label">Colour</p>
          <div className="flex justify-between">
            {colors.map(([c, l]) => (
              <button
                key={c}
                type="button"
                aria-label={l}
                aria-pressed={c === color}
                onClick={() => setColor(c)}
                className={`grid size-12 place-items-center rounded-full border-3 ${
                  c === color ? 'border-ink' : 'border-transparent'
                }`}
              >
                <span className="size-8.5 rounded-full" style={{ background: c }} />
              </button>
            ))}
          </div>
        </div>
      </Sheet>
    </div>
  );
}

export function Security({ isGuest = false }: { isGuest?: boolean }) {
  const { api } = useStore();
  const { busy, run } = useSave();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activities, setActivities] = useState<AccountActivity[]>([]);
  const [loadingSec, setLoadingSec] = useState(true);

  const loadSecurityData = useCallback(async () => {
    setLoadingSec(true);
    try {
      const [sess, act] = await Promise.all([
        api.getSessions().catch(() => []),
        api.getAccountActivity(1, 25).catch(() => []),
      ]);
      setSessions(sess);
      setActivities(act);
    } finally {
      setLoadingSec(false);
    }
  }, [api]);

  useEffect(() => {
    void loadSecurityData();
  }, [loadSecurityData]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    const x: Record<string, string> = {};
    if (!cur) x.cur = 'Enter the password you use now.';
    if (next.length < 8) x.next = 'Use at least 8 characters.';
    if (next !== confirmPw) x.confirmPw = 'Passwords do not match.';
    setErrors(x);
    if (Object.keys(x).length) return;
    if (
      await run(
        async () => {
          await api.changePassword(cur, next);
          await loadSecurityData();
        },
        { text: 'Password updated' }
      )
    ) {
      setCur('');
      setNext('');
      setConfirmPw('');
    }
  };

  const handleRevokeSession = async (sessionId: number) => {
    const ok = await confirmAction({
      title: 'Revoke this session?',
      text: 'This device will be signed out immediately.',
      confirmButtonText: 'Revoke session',
      icon: 'warning',
    });
    if (!ok) return;
    await run(
      async () => {
        await api.revokeSession(sessionId);
        await loadSecurityData();
      },
      { text: 'Session revoked' }
    );
  };

  const handleRevokeOthers = async () => {
    const ok = await confirmAction({
      title: 'Sign out other devices?',
      text: 'Every active session except your current device will be signed out.',
      confirmButtonText: 'Sign out others',
      icon: 'question',
    });
    if (!ok) return;
    await run(
      async () => {
        await api.signOutOtherDevices();
        await loadSecurityData();
      },
      { text: 'Other devices signed out' }
    );
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 *:[header]:mb-0">
      <PageHeader title="Password and devices" back={isGuest ? 'groups' : 'account'} />

      {!isGuest && (
        <Card>
          <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handlePasswordChange(e)}>
            <h2 className="text-heading">Change password</h2>
            <PasswordField
              label="Current password"
              autoComplete="current-password"
              value={cur}
              error={errors.cur}
              onChange={(e) => {
                setCur(e.target.value);
                setErrors({});
              }}
            />
            <PasswordField
              label="New password"
              autoComplete="new-password"
              value={next}
              hint="At least 8 characters"
              error={errors.next}
              onChange={(e) => {
                setNext(e.target.value);
                setErrors({});
              }}
            />
            <PasswordField
              label="Confirm new password"
              autoComplete="new-password"
              value={confirmPw}
              error={errors.confirmPw}
              onChange={(e) => {
                setConfirmPw(e.target.value);
                setErrors({});
              }}
            />
            <Button type="submit" full loading={busy}>
              {busy ? 'Saving' : 'Change password'}
            </Button>
          </form>
        </Card>
      )}

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-heading">Active sessions</h2>
            <p className="text-label text-muted">Devices currently signed in to your account.</p>
          </div>
          {sessions.length > 1 && (
            <Button size="md" variant="secondary" icon={LogOut} loading={busy} onClick={() => void handleRevokeOthers()}>
              Sign out other devices
            </Button>
          )}
        </div>
        {loadingSec ? (
          <p className="py-3 text-body text-muted">Loading sessions…</p>
        ) : sessions.length ? (
          <div className="divide-y divide-line">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Monitor size={20} className="shrink-0 text-accent" aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate text-body font-semibold">
                      {s.device_info || s.user_agent || 'Browser session'}
                    </p>
                    <p className="text-label text-muted">
                      {s.ip_address || 'Unknown IP'}
                      {s.last_active_at ? ` • Active ${niceDate(s.last_active_at)}` : ''}
                    </p>
                  </div>
                </div>
                {s.is_current ? (
                  <Badge tone="good">
                    <span className="inline-flex items-center gap-1">
                      <Check size={12} aria-hidden /> This device
                    </span>
                  </Badge>
                ) : (
                  <Button size="md" variant="dangerSoft" icon={X} onClick={() => void handleRevokeSession(s.id)}>
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-body text-muted">No active session records found.</p>
        )}
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <Activity size={18} className="text-accent" aria-hidden />
          <h2 className="text-heading">Account activity history</h2>
        </div>
        {loadingSec ? (
          <p className="py-3 text-body text-muted">Loading activity…</p>
        ) : activities.length ? (
          <div className="divide-y divide-line">
            {activities.map((act) => (
              <div key={act.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-body font-semibold">{act.summary || act.description || act.action}</p>
                  <p className="text-label text-muted">
                    {[act.actor_name, act.category || act.entity_type, act.ip_address].filter(Boolean).join(' • ')}
                  </p>
                </div>
                <span className="shrink-0 text-label text-muted">
                  {act.created_at ? niceDate(act.created_at) : ''}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-body text-muted">Recent logins, security updates, and changes appear here.</p>
        )}
      </Card>
    </div>
  );
}

export function Help({ isGuest = false }: { isGuest?: boolean }) {
  const { api } = useStore();
  const [supportOpen, setSupportOpen] = useState(false);
  const [defaultCategory, setDefaultCategory] = useState('general');
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);

  const loadTickets = useCallback(() => {
    if (isGuest) return;
    api.getSupportTickets().then(setTickets).catch(() => {});
  }, [api, isGuest]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const hubs: Array<{ hub: string; items: [string, string][] }> = [
    {
      hub: 'Getting started & groups',
      items: [
        [
          'How do I invite friends without an account?',
          'Open your group, tap Invite, enter your friend\'s name or copy a share link, and send via WhatsApp. They can join immediately without registering.',
        ],
        [
          'Can friends in my group see my personal expenses?',
          'No. Personal expenses, income, budgets, and savings goals are strictly private to your account.',
        ],
      ],
    },
    {
      hub: 'Splitting bills',
      items: [
        [
          'How does the Group Split calculation work?',
          'FinMate calculates balances using Net Balance = Total Paid - Total Share + Settlements Sent - Settlements Received. Positive balance means others owe you; negative means you owe.',
        ],
        [
          'How do I record an expense when I do not remember the amount?',
          'Turn on "I don\'t remember the exact amount" inside a group expense. It stays excluded from balances and sends reminders at 24h, 48h, and 72h until confirmed.',
        ],
      ],
    },
    {
      hub: 'Rent-day & pools',
      items: [
        [
          'How does the Shared Rent Pool work?',
          'Group members set a shared target and due day for the month, then record each member\'s contribution until the pool reaches 100%.',
        ],
      ],
    },
    {
      hub: 'Disputes & adjustments',
      items: [
        [
          'How do peer validations and flags work on group bills?',
          'Open any confirmed group bill to tap Looks good or Needs check. Anyone who spots a mistake can also submit a contextual support request from the bill sheet.',
        ],
      ],
    },
    {
      hub: 'Privacy, DPDP/GDPR & your data',
      items: [
        [
          'What data does FinMate store and how is it protected?',
          'Only the financial records you enter, group memberships, and session metadata are stored in encrypted database storage. Passwords and tokens are never logged.',
        ],
      ],
    },
  ];

  const openTicket = (cat: string) => {
    setDefaultCategory(cat);
    setSupportOpen(true);
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 *:[header]:mb-0">
      <PageHeader title="Help & FAQ" back={isGuest ? 'groups' : 'account'} />

      {hubs.map((section) => (
        <Card key={section.hub} className="divide-y divide-line py-2">
          <h2 className="pb-2 pt-2 text-heading">{section.hub}</h2>
          {section.items.map(([q, a]) => (
            <details key={q} className="group py-1">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-body font-semibold">
                {q}
                <Plus
                  size={18}
                  className="shrink-0 text-muted transition-transform duration-(--duration-base) group-open:rotate-45"
                  aria-hidden
                />
              </summary>
              <p className="pb-4 text-body text-muted">{a}</p>
            </details>
          ))}
        </Card>
      ))}

      <Card>
        <div className="flex items-start gap-3">
          <Shield size={20} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-heading">Privacy & Grievance Center (DPDP / GDPR)</h2>
            <p className="mt-1 text-body text-muted">
              Request a copy of your data, report a billing dispute, or ask our Data Protection Officer to review account deletion.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {!isGuest && (
                <Button size="md" icon={LifeBuoy} onClick={() => openTicket('general')}>
                  Report an issue
                </Button>
              )}
              {!isGuest && (
                <Button size="md" variant="secondary" icon={Download} onClick={() => openTicket('privacy_dsr')}>
                  Privacy / data request
                </Button>
              )}
              <Button size="md" variant="quiet" icon={FileText} onClick={() => go('reports')}>
                Export data report
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {!isGuest && tickets.length > 0 && (
        <Card>
          <h2 className="mb-3 text-heading">Your support & privacy requests</h2>
          <div className="divide-y divide-line">
            {tickets.map((tk) => (
              <div key={tk.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-body font-semibold">{tk.subject}</p>
                  <p className="text-label text-muted">
                    {tk.category.replace('_', ' ')} • {niceDate(tk.created_at)}
                  </p>
                </div>
                <Badge tone={tk.status === 'resolved' ? 'good' : 'warn'}>{tk.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      <SupportSheet
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        defaultCategory={defaultCategory}
        onSubmitted={loadTickets}
      />
    </div>
  );
}
