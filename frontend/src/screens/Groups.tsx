import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  FileText,
  Flag,
  Inbox,
  KeyRound,
  Pencil,
  Plus,
  ReceiptIndianRupee as Receipt,
  Settings,
  ThumbsUp,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { GroupBillValidationSummary, GroupInboxItem, PendingReminder, RentPoolInfo } from '../api/client';
import ReceiptPreviewModal from '../components/common/ReceiptPreviewModal';
import { METHODS } from '../lib/categories';
import { cn } from '../lib/cn';
import { niceDate } from '../lib/dates';
import { go } from '../lib/hooks';
import { balances, money, whoPaysWhom, type Debt } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { Group, GroupBill, Payment, PaymentMethod, SplitMethod } from '../lib/types';
import { confirmAction, confirmDelete } from '../utils/swal';
import type { AddRequest } from '../forms/AddSheet';
import { InviteSheet, NewGroupSheet } from '../forms/GroupSheets';
import { SettleSheet } from '../forms/SettleSheet';
import { SupportSheet } from '../forms/SupportSheet';
import {
  Avatar,
  Badge,
  BigAmount,
  Button,
  Card,
  CategoryIcon,
  EmptyState,
  IconButton,
  MoneyField,
  MoreDetails,
  Progress,
  Row,
  Segmented,
  SelectField,
  Sheet,
  TextAreaField,
  TextField,
  useSave,
  useToast,
} from '../ui';
import { PageHeader } from './Shell';

const word = (n: number) => (n < 0 ? 'You owe' : n > 0 ? 'You get back' : 'All paid up');
const tone = (n: number) => (n < 0 ? 'text-danger' : n > 0 ? 'text-good' : 'text-muted');

export function Groups({ isGuest = false }: { isGuest?: boolean }) {
  const { groups } = useData();
  const [open, setOpen] = useState(false);

  return (
    <>
      <PageHeader
        title="Groups"
        action={
          <div className="flex items-center gap-2">
            <Button size="md" variant="secondary" icon={Inbox} onClick={() => go('inbox')}>
              Inbox
            </Button>
            {!isGuest && (
              <Button size="md" icon={Plus} onClick={() => setOpen(true)}>
                New group
              </Button>
            )}
          </div>
        }
      />
      {groups.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {groups.map((g) => {
            const n = balances(g).me ?? 0;
            const missing = g.bills.filter((b) => b.amount === null && b.status !== 'cancelled').length;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => go(`group/${g.id}`)}
                className="rounded-xl bg-surface p-4.5 text-left transition-colors duration-(--duration-fast) hover:bg-surface-hover active:bg-sunk"
              >
                <span className="flex items-center gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                    <Users size={24} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-heading">{g.name}</span>
                    <span className="block truncate text-label font-medium text-muted">
                      {g.type} • {g.members.map((m) => (m.id === 'me' ? 'You' : m.name)).join(', ')}
                    </span>
                    {g.description && (
                      <span className="mt-0.5 block truncate text-label text-muted">{g.description}</span>
                    )}
                  </span>
                </span>
                <span className="mt-4 flex items-end justify-between gap-3">
                  <span>
                    <span className="block text-label text-muted">{word(n)}</span>
                    {!!n && <span className={cn('block text-title-lg tabular-nums', tone(n))}>{money(Math.abs(n))}</span>}
                  </span>
                  {!!missing && (
                    <Badge tone="warn">
                      {missing} {missing === 1 ? 'needs' : 'need'} amount
                    </Badge>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={Users}
            title={isGuest ? 'No invited groups yet' : 'Split bills with friends'}
            body={
              isGuest
                ? 'Open an invitation link sent to you on WhatsApp to join a group.'
                : "Make a group for a trip, your flat or a dinner. We'll work out who owes whom."
            }
            action={isGuest ? undefined : 'New group'}
            onAction={isGuest ? undefined : () => setOpen(true)}
          />
        </Card>
      )}
      {!isGuest && <NewGroupSheet open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

export function GroupScreen({
  id,
  initialTab = 'bills',
  focusExpenseId = null,
  onFocusHandled,
  onAdd,
  isGuest = false,
}: {
  id: string;
  initialTab?: 'bills' | 'balances' | 'people';
  focusExpenseId?: string | null;
  onFocusHandled?: () => void;
  onAdd: (r: AddRequest) => void;
  isGuest?: boolean;
}) {
  const store = useStore();
  const { groups } = useData();
  const toast = useToast();
  const { busy, run } = useSave();

  const g = groups.find((x) => x.id === id);
  const [tab, setTab] = useState<'bills' | 'balances' | 'people'>(initialTab);
  const [methodFilter, setMethodFilter] = useState('');
  const [debt, setDebt] = useState<Debt | null>(null);
  const [customSettleOpen, setCustomSettleOpen] = useState(false);
  const [sheet, setSheet] = useState<'invite' | 'settings' | null>(null);
  const [bill, setBill] = useState<GroupBill | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptTitle, setReceiptTitle] = useState('Receipt');
  const [remindersBill, setRemindersBill] = useState<GroupBill | null>(null);
  const [reminders, setReminders] = useState<PendingReminder[]>([]);
  const [loadingRem, setLoadingRem] = useState(false);
  const [name, setName] = useState(g?.name ?? '');
  const [groupDesc, setGroupDesc] = useState(g?.description ?? '');
  const [groupType, setGroupType] = useState(g?.type ?? 'Friends');
  const [reqApprovals, setReqApprovals] = useState(String(g?.requiredApprovals ?? 1));
  const [defaultSplit, setDefaultSplit] = useState<SplitMethod>(g?.defaultSplit ?? 'equal');
  const [defaultMethod, setDefaultMethod] = useState<PaymentMethod>(g?.defaultMethod ?? 'UPI');
  const [validations, setValidations] = useState<GroupBillValidationSummary[]>([]);
  const [rentPool, setRentPool] = useState<RentPoolInfo | null>(null);
  const [poolSheetOpen, setPoolSheetOpen] = useState(false);
  const [contribSheetOpen, setContribSheetOpen] = useState(false);
  const [poolTitle, setPoolTitle] = useState('Monthly Rent Pool');
  const [poolTarget, setPoolTarget] = useState('');
  const [poolDueDay, setPoolDueDay] = useState('5');
  const [contribAmt, setContribAmt] = useState('');
  const [contribMethod, setContribMethod] = useState('UPI');
  const [contribNote, setContribNote] = useState('');

  const loadPillars = useCallback(async () => {
    if (!g) return;
    try {
      const [vals, pool] = await Promise.all([
        store.api.getGroupValidations(g.id).catch(() => []),
        store.api.getRentPool(g.id).catch(() => null),
      ]);
      setValidations(vals);
      setRentPool(pool);
      if (pool) {
        setPoolTitle(pool.title);
        setPoolTarget(String(pool.target_amount));
        setPoolDueDay(String(pool.due_day));
      }
    } catch {
      /* ignore non-critical pillar load error */
    }
  }, [g, store.api]);

  useEffect(() => {
    void loadPillars();
  }, [loadPillars]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (g && focusExpenseId) {
      const target = g.bills.find((b) => b.id === String(focusExpenseId));
      if (target) {
        setBill(target);
        onFocusHandled?.();
      }
    }
  }, [g, focusExpenseId, onFocusHandled]);

  if (!g) {
    return (
      <>
        <PageHeader title="Group" back="groups" />
        <Card>
          <EmptyState
            icon={Users}
            title="This group isn't here"
            body="It may have been deleted."
            action="See your groups"
            onAction={() => go('groups')}
          />
        </Card>
      </>
    );
  }

  const meMember = g.members.find((m) => m.id === 'me');
  const isAdmin = meMember?.role === 'admin' && !isGuest;
  const net = balances(g);
  const debts = whoPaysWhom(g);
  const mine = debts.find((x) => x.from === 'me' || x.to === 'me');
  const myDebts = debts.filter((x) => x.from === 'me' || x.to === 'me').length;
  const who = (x: string) => (x === 'me' ? 'You' : g.members.find((m) => m.id === x)?.name ?? 'Member');

  const confirmedBills = g.bills.filter((b) => (!b.status || b.status === 'confirmed') && b.amount !== null);
  const pendingBills = g.bills.filter((b) => b.status === 'pending_amount' || b.amount === null);
  const approvalBills = g.bills.filter((b) => b.status === 'pending_approval' && b.amount !== null);
  const filteredBills = g.bills.filter(
    (b) =>
      b.status !== 'cancelled' &&
      b.status !== 'rejected' &&
      (!methodFilter || b.method.toLowerCase() === methodFilter.toLowerCase())
  );
  const spent = confirmedBills.reduce((n, b) => n + (b.amount ?? 0), 0);
  const paid = (x: string) => confirmedBills.filter((b) => b.paidBy === x).reduce((n, b) => n + (b.amount ?? 0), 0);

  const openReceipt = (url: string, title: string) => {
    setReceiptTitle(title);
    setReceiptUrl(url);
  };

  const openReminders = async (b: GroupBill) => {
    setRemindersBill(b);
    setReminders([]);
    setLoadingRem(true);
    try {
      setReminders(await store.api.getPendingReminders(g.id, b.id));
    } catch {
      setReminders([]);
    } finally {
      setLoadingRem(false);
    }
  };

  const removeBill = async (b: GroupBill) => {
    const ok = await confirmDelete({
      title: `Delete "${b.title}"?`,
      text: 'This expense and all member split calculations will be permanently deleted.',
      confirmButtonText: 'Yes, delete',
    });
    if (!ok) return;
    if (await run(() => store.deleteGroupBill(g.id, b.id), { text: `${b.title} deleted` })) {
      setBill(null);
    }
  };

  const cancelPending = async (b: GroupBill) => {
    const ok = await confirmDelete({
      title: `Cancel pending "${b.title}"?`,
      text: 'Cancelled pending expenses stop all automatic reminders and stay excluded from balances.',
      confirmButtonText: 'Cancel expense',
    });
    if (!ok) return;
    if (await run(() => store.cancelPendingGroupBill(g.id, b.id), { text: 'Pending expense cancelled' })) {
      setBill(null);
    }
  };

  const confirmSettlement = async (p: Payment) => {
    const ok = await confirmAction({
      title: 'Confirm settlement receipt?',
      text: `Confirm you received ${money(p.amount)} from ${who(p.from)}?`,
      confirmButtonText: 'Confirm receipt',
      confirmButtonColor: '#0D9488',
      icon: 'question',
    });
    if (!ok) return;
    await run(() => store.confirmPayment(g.id, p.id), { text: 'Payment approved and balances updated' });
  };

  const cancelSettlement = async (p: Payment) => {
    const ok = await confirmDelete({
      title: 'Cancel settlement?',
      text: `Cancel this ${money(p.amount)} settlement and restore outstanding group balances?`,
      confirmButtonText: 'Cancel settlement',
    });
    if (!ok) return;
    await run(() => store.cancelPayment(g.id, p.id), { text: 'Settlement cancelled' });
  };

  const handleRestoreGuestLink = async (memberId: string, memberName: string) => {
    await run(async () => {
      const url = await store.api.createGuestRestoreLink(g.id, memberId);
      try {
        await navigator.clipboard.writeText(url);
        toast({ text: `Restore link copied for ${memberName}` });
      } catch {
        window.open(
          `https://wa.me/?text=${encodeURIComponent(`Hi ${memberName}, open this link to restore your FinMate access to "${g.name}": ${url}`)}`,
          '_blank',
          'noopener'
        );
      }
    });
  };

  const handleRemoveMember = async (memberId: string, memberName: string) => {
    const ok = await confirmDelete({
      title: `Remove ${memberName}?`,
      text: `Remove ${memberName} from "${g.name}"?`,
      confirmButtonText: 'Remove member',
    });
    if (!ok) return;
    await run(() => store.removeGroupMember(g.id, memberId), { text: `${memberName} removed` });
  };

  const handleDeleteGroup = async () => {
    const ok = await confirmDelete({
      title: `Delete "${g.name}"?`,
      text: 'This removes the group, its bills, and settlement history permanently.',
      confirmButtonText: 'Delete group',
    });
    if (!ok) return;
    if (await run(() => store.deleteGroup(g.id), { text: 'Group deleted' })) {
      setSheet(null);
      go('groups');
    }
  };

  const defaultDebt: Debt = {
    from: 'me',
    to: g.members.find((m) => m.id !== 'me')?.id ?? 'me',
    amount: 0,
  };

  return (
    <>
      <PageHeader
        title={g.name}
        back="groups"
        action={
          !isGuest ? (
            <>
              <IconButton icon={UserPlus} label="Invite friends" onClick={() => setSheet('invite')} />
              {isAdmin && (
                <IconButton
                  icon={Settings}
                  label="Group settings"
                  onClick={() => {
                    setName(g.name);
                    setGroupDesc(g.description ?? '');
                    setGroupType(g.type || 'Friends');
                    setReqApprovals(String(g.requiredApprovals ?? 1));
                    setDefaultSplit(g.defaultSplit ?? 'equal');
                    setDefaultMethod(g.defaultMethod ?? 'UPI');
                    setSheet('settings');
                  }}
                />
              )}
            </>
          ) : undefined
        }
      />

      {g.description && (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-sunk px-3.5 py-2.5 text-label text-muted">
          <FileText size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          <p className="min-w-0 flex-1 whitespace-pre-line">{g.description}</p>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section aria-label="Your balance" className="rounded-2xl bg-hero p-5 text-on-hero">
          <p className="text-body text-on-hero-muted">{word(net.me ?? 0)}</p>
          <p className="text-display tabular-nums">{money(Math.abs(net.me ?? 0))}</p>
          <p className="text-body text-on-hero-muted">
            {mine
              ? mine.from === 'me'
                ? `Pay ${who(mine.to)} to clear it`
                : `${who(mine.from)} owes you ${money(mine.amount)}${myDebts > 1 ? `, and ${myDebts - 1} more` : ''}`
              : 'Nobody owes you, and you owe nobody.'}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 *:px-3">
            {mine ? (
              <Button
                variant="secondary"
                className="bg-white text-[#172554] hover:bg-[#E3E8F0] active:bg-[#DAE0EA]"
                onClick={() => setDebt(mine)}
              >
                {mine.from === 'me' ? 'Pay back' : 'Got paid'}
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="bg-white text-[#172554] hover:bg-[#E3E8F0] active:bg-[#DAE0EA]"
                onClick={() => setCustomSettleOpen(true)}
                disabled={g.members.length < 2}
              >
                Record payment
              </Button>
            )}
            <Button
              className="bg-white/15 text-white hover:bg-white/25 active:bg-white/30"
              icon={Plus}
              onClick={() => onAdd({ mode: 'group', groupId: g.id })}
            >
              Add bill
            </Button>
          </div>
        </section>

        <div>
          <Segmented
            label="Group sections"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'bills', label: `Bills (${g.bills.length})` },
              { value: 'balances', label: 'Who owes' },
              { value: 'people', label: `People (${g.members.length})` },
            ]}
          />

          <div key={tab} className="fm-enter mt-4 flex flex-col gap-4">
            {tab === 'bills' && (
              <>
                {pendingBills.length > 0 && (
                  <Card className="border border-warn/30 bg-warn-soft">
                    <div className="flex items-center gap-2 text-heading text-warn">
                      <AlertTriangle size={18} aria-hidden />
                      <span>
                        {pendingBills.length} pending {pendingBills.length === 1 ? 'amount' : 'amounts'} awaiting confirmation
                      </span>
                    </div>
                    <p className="mt-1 text-label text-muted">
                      Excluded from group balances and reports until confirmed.
                    </p>
                    <div className="mt-3 flex flex-col gap-2.5">
                      {pendingBills.map((pb) => {
                        const canActConfirm = pb.canConfirm ?? (pb.paidBy === 'me' || isAdmin);
                        const canActCancel = pb.canCancel ?? (pb.paidBy === 'me' || isAdmin);
                        return (
                          <div key={pb.id} className="rounded-lg bg-bg p-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-body font-bold">{pb.title}</p>
                                <p className="text-label text-muted">
                                  Reported by {who(pb.paidBy)} • {pb.method} • {niceDate(pb.date)}
                                </p>
                              </div>
                              <Badge tone="warn">Pending</Badge>
                            </div>
                            <div className="mt-2.5 flex flex-wrap gap-2">
                              {canActConfirm && (
                                <Button
                                  size="md"
                                  icon={Pencil}
                                  onClick={() => onAdd({ mode: 'group', groupId: g.id, bill: pb })}
                                >
                                  Confirm amount
                                </Button>
                              )}
                              <Button
                                size="md"
                                variant="secondary"
                                icon={Bell}
                                onClick={() => void openReminders(pb)}
                              >
                                Reminders
                              </Button>
                              {pb.receiptUrl && (
                                <Button
                                  size="md"
                                  variant="quiet"
                                  icon={FileText}
                                  onClick={() => openReceipt(pb.receiptUrl!, pb.title)}
                                >
                                  Receipt
                                </Button>
                              )}
                              {canActCancel && (
                                <Button
                                  size="md"
                                  variant="dangerSoft"
                                  icon={Ban}
                                  onClick={() => void cancelPending(pb)}
                                >
                                  Cancel
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                )}

                {approvalBills.length > 0 && (
                  <Card className="border border-warn/30 bg-warn-soft">
                    <div className="flex items-center gap-2 text-heading text-warn">
                      <CalendarClock size={18} aria-hidden />
                      <span>
                        {approvalBills.length} {approvalBills.length === 1 ? 'bill' : 'bills'} awaiting member approval
                      </span>
                    </div>
                    <p className="mt-1 text-label text-muted">
                      Excluded from balances until approved by {Math.max(1, g.requiredApprovals ?? 1)} group member(s).
                    </p>
                    <div className="mt-3 flex flex-col gap-2.5">
                      {approvalBills.map((ab) => (
                        <div key={ab.id} className="rounded-lg bg-bg p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-body font-bold">{ab.title}</p>
                              <p className="text-label text-muted">
                                {who(ab.paidBy)} • {money(ab.amount ?? 0)} • {ab.approvalsCount ?? 0}/
                                {ab.requiredApprovals ?? Math.max(1, g.requiredApprovals ?? 1)} approved
                              </p>
                            </div>
                            <Badge tone="warn">Pending approval</Badge>
                          </div>
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            {ab.canApprove ? (
                              <>
                                <Button
                                  size="md"
                                  icon={Check}
                                  disabled={busy}
                                  onClick={() =>
                                    void run(() => store.approveGroupBill(g.id, ab.id), { text: 'Expense approved' })
                                  }
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="md"
                                  variant="dangerSoft"
                                  icon={Ban}
                                  disabled={busy}
                                  onClick={() =>
                                    void run(() => store.rejectGroupBill(g.id, ab.id), { text: 'Expense rejected' })
                                  }
                                >
                                  Reject
                                </Button>
                              </>
                            ) : (
                              <span className="text-label font-medium text-muted">
                                Waiting for another member to approve
                              </span>
                            )}
                            {ab.receiptUrl && (
                              <Button
                                size="md"
                                variant="quiet"
                                icon={FileText}
                                onClick={() => openReceipt(ab.receiptUrl!, `Receipt • ${ab.title}`)}
                              >
                                Receipt
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                <div className="flex items-center justify-between gap-3">
                  <div className="w-48">
                    <SelectField
                      hideLabel
                      label="Filter by payment method"
                      value={methodFilter}
                      onValue={setMethodFilter}
                      options={[
                        { value: '', label: 'All payment methods' },
                        ...METHODS.map((m) => ({ value: m, label: m })),
                      ]}
                    />
                  </div>
                  <span className="text-label font-medium text-muted">
                    {confirmedBills.length} confirmed • {money(spent)}
                  </span>
                </div>

                <Card className="p-1">
                  {filteredBills.length ? (
                    filteredBills.map((b) => {
                      const share = b.shares.me ?? 0;
                      const isPendingAmt = b.amount === null;
                      const isPendingApp = b.status === 'pending_approval';
                      const val = validations.find((v) => String(v.group_expense_id) === String(b.id));
                      return (
                        <Row
                          key={b.id}
                          onClick={() => setBill(b)}
                          lead={<CategoryIcon name={b.category} />}
                          title={b.title}
                          note={`${who(b.paidBy)} paid • ${b.method} • ${niceDate(b.date)}${b.receiptUrl ? ' • Receipt' : ''}${val?.validated_count ? ` • ✓ ${val.validated_count} validated` : ''}${val?.flagged_count ? ` • ⚠ ${val.flagged_count} flagged` : ''}`}
                          end={
                            <span className="text-right">
                              <span className="block text-body font-bold tabular-nums">
                                {isPendingAmt ? 'Pending' : money(b.amount ?? 0)}
                              </span>
                              <span className={cn('block text-label', isPendingAmt || isPendingApp ? 'text-warn' : 'text-muted')}>
                                {isPendingAmt
                                  ? 'Needs amount'
                                  : isPendingApp
                                    ? `Pending (${b.approvalsCount ?? 0}/${b.requiredApprovals ?? 1})`
                                    : `Your part ${money(share)}`}
                              </span>
                            </span>
                          }
                        />
                      );
                    })
                  ) : (
                    <EmptyState
                      icon={Receipt}
                      title="No expenses yet"
                      body="Add your first group expense and we'll split it for you."
                      action="Add bill"
                      onAction={() => onAdd({ mode: 'group', groupId: g.id })}
                    />
                  )}
                </Card>
              </>
            )}

            {tab === 'balances' && (
              <>
                <Card>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-heading">{debts.length ? 'To clear everything' : 'Everyone is paid up'}</h2>
                    {g.members.length >= 2 && (
                      <Button size="md" variant="secondary" icon={ArrowUpRight} onClick={() => setCustomSettleOpen(true)}>
                        Custom settle
                      </Button>
                    )}
                  </div>
                  {g.payments
                    .filter((p) => p.status === 'recorded' && p.canConfirm)
                    .map((p) => (
                      <div key={`pending-pay-${p.id}`} className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warn-soft p-3">
                        <div className="min-w-0">
                          <p className="text-body font-bold text-warn">
                            {who(p.from)} paid you {money(p.amount)} ({p.method})
                          </p>
                          <p className="text-label text-muted">Approve receipt to mark as settled.</p>
                        </div>
                        <div className="flex gap-2">
                          <Button size="md" icon={CheckCircle2} disabled={busy} onClick={() => void confirmSettlement(p)}>
                            Approve receipt
                          </Button>
                          <Button size="md" variant="dangerSoft" icon={X} disabled={busy} onClick={() => void cancelSettlement(p)}>
                            Decline
                          </Button>
                        </div>
                      </div>
                    ))}
                  {debts.map((x) => (
                    <div key={x.from + x.to} className="mt-3 flex items-center gap-3">
                      <p className="flex-1 text-body font-semibold">
                        {who(x.from)} {x.from === 'me' ? 'pay' : 'pays'} {x.to === 'me' ? 'you' : who(x.to)}{' '}
                        <b className="tabular-nums">{money(x.amount)}</b>
                      </p>
                      <Button size="md" variant="quiet" icon={CheckCircle2} onClick={() => setDebt(x)}>
                        Mark paid
                      </Button>
                    </div>
                  ))}
                </Card>

                <Card>
                  <h2 className="mb-1 text-heading">Each person</h2>
                  <p className="text-label font-medium text-muted">{money(spent)} confirmed total</p>
                  {g.members.map((m) => (
                    <div key={m.id} className="mt-3 flex justify-between gap-3">
                      <div>
                        <p className="text-body font-semibold">{who(m.id)}</p>
                        <p className="text-label font-medium text-muted">Paid {money(paid(m.id))}</p>
                      </div>
                      <p className={cn('text-body font-bold tabular-nums', tone(net[m.id] ?? 0))}>
                        {(net[m.id] ?? 0) < 0
                          ? `${m.id === 'me' ? 'Owe' : 'Owes'} ${money(-(net[m.id] ?? 0))}`
                          : (net[m.id] ?? 0) > 0
                            ? `${m.id === 'me' ? 'Get' : 'Gets'} ${money(net[m.id] ?? 0)}`
                            : 'Paid up'}
                      </p>
                    </div>
                  ))}
                </Card>

                <Card>
                  <h2 className="text-heading">Settlement history</h2>
                  {g.payments.length ? (
                    <div className="mt-3 flex flex-col gap-3">
                      {g.payments.map((p) => {
                        const isCancelled = p.status === 'cancelled';
                        const isConfirmed = p.status === 'confirmed';
                        return (
                          <div
                            key={p.id}
                            className={cn(
                              'rounded-lg border border-line p-3',
                              isCancelled && 'opacity-60'
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className={cn('text-body font-semibold', isCancelled && 'line-through')}>
                                  {who(p.from)} paid {p.to === 'me' ? 'you' : who(p.to)}
                                </p>
                                <p className="text-label text-muted">
                                  {niceDate(p.date)} • {p.method}
                                  {p.settlementType ? ` • ${p.settlementType}` : ''}
                                  {p.remainingAfter != null && p.remainingAfter > 0 && !isCancelled
                                    ? ` • ${money(p.remainingAfter)} left`
                                    : ''}
                                  {p.note ? ` • "${p.note}"` : ''}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-body font-bold tabular-nums">{money(p.amount)}</p>
                                <Badge tone={isCancelled ? 'bad' : isConfirmed ? 'good' : 'warn'}>
                                  {isCancelled ? 'Cancelled' : isConfirmed ? 'Settled' : 'Awaiting approval'}
                                </Badge>
                              </div>
                            </div>
                            {!isCancelled && !isConfirmed && (
                              <p className="mt-1.5 text-label text-warn">
                                {p.canConfirm
                                  ? 'Approve receipt so balances reflect settled.'
                                  : `Waiting for ${p.to === 'me' ? 'you' : who(p.to)} to approve receipt.`}
                              </p>
                            )}
                            {(p.receiptUrl || p.canConfirm || p.canCancel) && (
                              <div className="mt-2.5 flex flex-wrap gap-2">
                                {p.receiptUrl && (
                                  <Button
                                    size="md"
                                    variant="quiet"
                                    icon={FileText}
                                    onClick={() => openReceipt(p.receiptUrl!, 'Settlement Proof')}
                                  >
                                    Proof
                                  </Button>
                                )}
                                {p.canConfirm && !isCancelled && !isConfirmed && (
                                  <Button
                                    size="md"
                                    icon={CheckCircle2}
                                    loading={busy}
                                    onClick={() => void confirmSettlement(p)}
                                  >
                                    Approve receipt
                                  </Button>
                                )}
                                {p.canCancel && !isCancelled && (
                                  <Button
                                    size="md"
                                    variant="dangerSoft"
                                    icon={X}
                                    loading={busy}
                                    onClick={() => void cancelSettlement(p)}
                                  >
                                    {p.canConfirm && !isConfirmed ? 'Decline' : 'Cancel'}
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-1 text-body text-muted">No settlements recorded yet.</p>
                  )}
                </Card>

                <Card>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <CalendarClock size={18} className="text-accent" aria-hidden />
                        <h2 className="text-heading">{rentPool ? rentPool.title : 'Shared rent pool'}</h2>
                      </div>
                      <p className="mt-0.5 text-label text-muted">
                        {rentPool
                          ? `Due ${niceDate(rentPool.due_date)} (${rentPool.days_until_due} ${rentPool.days_until_due === 1 ? 'day' : 'days'} left)`
                          : 'Pool flatmates’ monthly rent contributions with a clear countdown.'}
                      </p>
                    </div>
                    {rentPool && (
                      <Badge tone={rentPool.progress_percent >= 100 ? 'good' : rentPool.days_until_due <= 5 ? 'warn' : 'good'}>
                        {Math.round(rentPool.progress_percent)}%
                      </Badge>
                    )}
                  </div>
                  {rentPool ? (
                    <>
                      <div className="mt-3">
                        <Progress
                          label={rentPool.title}
                          percent={rentPool.progress_percent}
                          tone={rentPool.progress_percent >= 100 ? 'ok' : rentPool.days_until_due <= 3 ? 'close' : 'ok'}
                        />
                      </div>
                      <p className="mt-2 text-body font-semibold tabular-nums">
                        {money(rentPool.total_collected)} of {money(rentPool.target_amount)} pooled
                      </p>
                      {rentPool.contributions.length > 0 && (
                        <div className="mt-2 flex flex-col gap-1 border-t border-line pt-2 text-label text-muted">
                          {rentPool.contributions.slice(0, 4).map((c) => (
                            <div key={c.id} className="flex justify-between">
                              <span>
                                {c.user_name} • {c.payment_method}
                              </span>
                              <b className="text-ink tabular-nums">{money(c.amount)}</b>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="md" icon={Plus} onClick={() => setContribSheetOpen(true)}>
                          Add contribution
                        </Button>
                        {!isGuest && (
                          <Button size="md" variant="secondary" icon={Pencil} onClick={() => setPoolSheetOpen(true)}>
                            Edit pool
                          </Button>
                        )}
                      </div>
                    </>
                  ) : (
                    !isGuest && (
                      <div className="mt-3">
                        <Button size="md" variant="secondary" icon={Plus} onClick={() => setPoolSheetOpen(true)}>
                          Set up rent pool
                        </Button>
                      </div>
                    )
                  )}
                </Card>
              </>
            )}

            {tab === 'people' && (
              <>
                <Card className="p-1">
                  {g.members.map((m, i) => (
                    <Row
                      key={m.id}
                      lead={<Avatar name={m.name} index={i} size={42} />}
                      title={m.id === 'me' ? `${m.name} (you)` : m.name}
                      note={
                        m.role === 'admin'
                          ? 'Group admin'
                          : m.role === 'guest'
                            ? 'Guest link access (is_guest = 1)'
                            : `Member • joined ${niceDate(m.joined)}`
                      }
                      end={
                        isAdmin && m.id !== 'me' ? (
                          <div className="flex items-center gap-1">
                            {m.role === 'guest' && (
                              <IconButton
                                icon={KeyRound}
                                label={`Restore link for ${m.name}`}
                                onClick={() => void handleRestoreGuestLink(m.id, m.name)}
                              />
                            )}
                            <IconButton
                              icon={Trash2}
                              label={`Remove ${m.name}`}
                              onClick={() => void handleRemoveMember(m.id, m.name)}
                            />
                          </div>
                        ) : undefined
                      }
                    />
                  ))}
                </Card>
                {!isGuest && (
                  <Button full icon={UserPlus} variant="secondary" onClick={() => setSheet('invite')}>
                    Invite friends
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <SettleSheet
        group={g}
        debt={debt ?? (customSettleOpen ? defaultDebt : null)}
        onClose={() => {
          setDebt(null);
          setCustomSettleOpen(false);
        }}
      />
      <InviteSheet group={g} open={sheet === 'invite'} onClose={() => setSheet(null)} />
      <BillSheetView
        g={g}
        bill={bill}
        who={who}
        busy={busy}
        isAdmin={Boolean(isAdmin)}
        validation={validations.find((v) => String(v.group_expense_id) === String(bill?.id)) || null}
        onApprove={async (b) => {
          if (
            await run(() => store.approveGroupBill(g.id, b.id), {
              text: 'Expense approved',
            })
          ) {
            setBill(null);
          }
        }}
        onReject={async (b) => {
          if (
            await run(() => store.rejectGroupBill(g.id, b.id), {
              text: 'Expense rejected',
            })
          ) {
            setBill(null);
          }
        }}
        onValidate={async (status, reaction) => {
          if (!bill) return;
          await run(
            async () => {
              await store.api.validateGroupBill(g.id, bill.id, { status, reaction });
              await loadPillars();
            },
            { text: status === 'flagged' ? 'Marked for review' : 'Validated bill' }
          );
        }}
        onClose={() => setBill(null)}
        onEdit={(b) => {
          setBill(null);
          onAdd({ mode: 'group', groupId: g.id, bill: b });
        }}
        onDelete={removeBill}
        onCancelPending={cancelPending}
        onViewReceipt={(url, title) => openReceipt(url, title)}
      />

      <Sheet
        open={poolSheetOpen}
        onClose={() => setPoolSheetOpen(false)}
        title={rentPool ? 'Edit rent pool' : 'Shared rent pool'}
        busy={busy}
        footer={
          <Button
            full
            loading={busy}
            onClick={async () => {
              const target = Number(poolTarget);
              if (!target || target <= 0) return;
              if (
                await run(
                  async () => {
                    const saved = await store.api.saveRentPool(g.id, {
                      title: poolTitle.trim() || 'Monthly Rent Pool',
                      target_amount: target,
                      due_day: Math.min(28, Math.max(1, Number(poolDueDay) || 5)),
                    });
                    setRentPool(saved);
                  },
                  { text: 'Rent pool saved' }
                )
              ) {
                setPoolSheetOpen(false);
              }
            }}
          >
            Save rent pool
          </Button>
        }
      >
        <TextField label="Pool name" value={poolTitle} onChange={(e) => setPoolTitle(e.target.value)} />
        <MoneyField label="Monthly target" value={poolTarget} onValue={setPoolTarget} />
        <TextField
          label="Due day of month (1-28)"
          inputMode="numeric"
          value={poolDueDay}
          onChange={(e) => setPoolDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
        />
      </Sheet>

      <Sheet
        open={contribSheetOpen}
        onClose={() => setContribSheetOpen(false)}
        title="Contribute to rent pool"
        busy={busy}
        footer={
          <Button
            full
            loading={busy}
            onClick={async () => {
              const amt = Number(contribAmt);
              if (!rentPool || !amt || amt <= 0) return;
              if (
                await run(
                  async () => {
                    const updated = await store.api.contributeRentPool(g.id, rentPool.id, {
                      amount: amt,
                      payment_method: contribMethod,
                      note: contribNote.trim() || undefined,
                    });
                    setRentPool(updated);
                    setContribAmt('');
                    setContribNote('');
                  },
                  { text: 'Contribution recorded' }
                )
              ) {
                setContribSheetOpen(false);
              }
            }}
          >
            Record contribution
          </Button>
        }
      >
        <BigAmount label="How much did you pool?" value={contribAmt} onValue={setContribAmt} />
        <MoreDetails summary={`${contribMethod}${contribNote ? `, ${contribNote}` : ''}`}>
          <SelectField
            label="Paid with"
            value={contribMethod}
            onValue={setContribMethod}
            options={METHODS.map((m) => ({ value: m, label: m }))}
          />
          <TextField label="Note (optional)" value={contribNote} onChange={(e) => setContribNote(e.target.value)} />
        </MoreDetails>
      </Sheet>

      <Sheet
        open={sheet === 'settings'}
        onClose={() => setSheet(null)}
        title="Group settings"
        busy={busy}
        footer={
          <Button
            full
            loading={busy}
            onClick={async () => {
              if (!name.trim()) return;
              if (
                await run(
                  () =>
                    store.renameGroup(g.id, name.trim(), Number(reqApprovals), {
                      description: groupDesc.trim(),
                      type: groupType,
                      defaultSplit,
                      defaultMethod,
                    }),
                  { text: 'Group settings updated' }
                )
              ) {
                setSheet(null);
              }
            }}
          >
            Save settings
          </Button>
        }
      >
        <TextField
          label="Group name"
          value={name}
          error={name.trim() ? undefined : 'Give the group a name.'}
          onChange={(e) => setName(e.target.value)}
        />
        <TextAreaField
          label="Group description note"
          placeholder="Add shared rules, trip details, or monthly notes..."
          value={groupDesc}
          onChange={(e) => setGroupDesc(e.target.value)}
        />
        <SelectField
          label="Group category / type"
          value={groupType}
          onValue={setGroupType}
          options={[
            { value: 'Friends', label: 'Friends' },
            { value: 'Trip', label: 'Trip' },
            { value: 'Roommates', label: 'Roommates' },
            { value: 'Family', label: 'Family' },
            { value: 'Office', label: 'Office' },
            { value: 'Other', label: 'Other' },
          ]}
        />
        <SelectField
          label="Minimum approvals needed to confirm a bill"
          value={reqApprovals}
          onValue={setReqApprovals}
          options={[
            { value: '0', label: '0 — Instant (no approval required)' },
            { value: '1', label: '1 — Any 1 other member (default)' },
            { value: '2', label: '2 — 2 other members' },
            { value: '3', label: '3 — 3 other members' },
            { value: '4', label: '4 — 4 other members' },
          ]}
        />
        <SelectField
          label="Default split nature"
          value={defaultSplit}
          onValue={(v) => setDefaultSplit(v as SplitMethod)}
          options={[
            { value: 'equal', label: 'Equal — Split evenly among members' },
            { value: 'percent', label: 'Percentage (%) — Custom % per member' },
            { value: 'exact', label: 'Exact amount (₹) — Specify each amount' },
            { value: 'parts', label: 'Parts / Shares — Proportional weights' },
          ]}
        />
        <SelectField
          label="Default payment method"
          value={defaultMethod}
          onValue={(v) => setDefaultMethod(v as PaymentMethod)}
          options={METHODS.map((m) => ({ value: m, label: m }))}
        />

        <Card className="divide-y divide-line py-2">
          <div className="flex items-center justify-between gap-2 pb-2">
            <div>
              <h3 className="text-heading">Members ({g.members.length})</h3>
              <p className="text-label text-muted">Discontinue any member from future group expenses.</p>
            </div>
            <Button
              size="md"
              variant="quiet"
              icon={UserPlus}
              onClick={() => setSheet('invite')}
            >
              Invite
            </Button>
          </div>
          {g.members.map((m, idx) => (
            <div key={m.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar name={m.name} index={idx} size={36} />
                <div className="min-w-0">
                  <p className="truncate text-body font-semibold">
                    {m.id === 'me' ? `${m.name} (you)` : m.name}
                  </p>
                  <p className="text-label text-muted capitalize">{m.role}</p>
                </div>
              </div>
              {m.id === 'me' ? (
                <Badge tone="good">Admin</Badge>
              ) : (
                <Button
                  size="md"
                  variant="dangerSoft"
                  icon={Trash2}
                  disabled={busy}
                  onClick={() => void handleRemoveMember(m.id, m.name)}
                >
                  Discontinue
                </Button>
              )}
            </div>
          ))}
        </Card>

        <Button variant="dangerSoft" icon={Trash2} full onClick={() => void handleDeleteGroup()}>
          Delete group
        </Button>
      </Sheet>

      <Sheet
        open={!!remindersBill}
        onClose={() => setRemindersBill(null)}
        title={remindersBill ? `Reminders • ${remindersBill.title}` : 'Reminders'}
      >
        {loadingRem ? (
          <p className="py-4 text-center text-body text-muted">Loading reminder history…</p>
        ) : reminders.length ? (
          <div className="flex flex-col gap-2.5">
            {reminders.map((r, idx) => (
              <div key={r.id ?? idx} className="rounded-lg bg-surface p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body font-bold">
                    {typeof r.reminder_stage === 'number'
                      ? `${r.reminder_stage}h reminder`
                      : r.reminder_stage || r.reminder_type || `Reminder ${idx + 1}`}
                  </span>
                  <span className="text-label text-muted">{r.sent_at ? niceDate(r.sent_at) : ''}</span>
                </div>
                <p className="mt-1 text-body text-muted">{r.message}</p>
                {r.recipient_name && <p className="mt-1 text-label text-muted">Recipient: {r.recipient_name}</p>}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Bell}
            title="No reminders sent yet"
            body="Automatic reminders trigger at 24h, 48h, and 72h while an expense stays pending."
          />
        )}
      </Sheet>

      {receiptUrl && (
        <ReceiptPreviewModal
          url={receiptUrl}
          title={receiptTitle}
          onClose={() => setReceiptUrl(null)}
        />
      )}
    </>
  );
}

function BillSheetView({
  g,
  bill,
  who,
  busy,
  isAdmin,
  validation,
  onApprove,
  onReject,
  onValidate,
  onClose,
  onEdit,
  onDelete,
  onCancelPending,
  onViewReceipt,
}: {
  g: Group;
  bill: GroupBill | null;
  who: (id: string) => string;
  busy: boolean;
  isAdmin: boolean;
  validation: GroupBillValidationSummary | null;
  onApprove: (b: GroupBill) => Promise<void>;
  onReject: (b: GroupBill) => Promise<void>;
  onValidate: (status: 'validated' | 'flagged', reaction?: string) => Promise<void>;
  onClose: () => void;
  onEdit: (b: GroupBill) => void;
  onDelete: (b: GroupBill) => void;
  onCancelPending: (b: GroupBill) => void;
  onViewReceipt: (url: string, title: string) => void;
}) {
  const [last, setLast] = useState(bill);
  const [supportOpen, setSupportOpen] = useState(false);
  if (bill && bill !== last) setLast(bill);
  if (!last) return null;
  const missing = last.amount === null;
  const awaitingApproval = !missing && last.status === 'pending_approval';
  const canConfirmOrEdit = missing ? (last.canConfirm ?? (last.paidBy === 'me' || isAdmin)) : true;

  return (
    <>
      <Sheet
        open={!!bill}
        onClose={onClose}
        title={last.title}
        busy={busy}
        footer={
          <div className="flex gap-3">
            {missing || awaitingApproval ? (
              <Button
                variant="dangerSoft"
                icon={Ban}
                className="flex-1"
                disabled={busy}
                onClick={() => onCancelPending(last)}
              >
                Cancel bill
              </Button>
            ) : (
              <Button
                variant="dangerSoft"
                icon={Trash2}
                className="flex-1"
                disabled={busy}
                onClick={() => onDelete(last)}
              >
                Delete
              </Button>
            )}
            {canConfirmOrEdit && (
              <Button icon={Pencil} className="flex-1" onClick={() => onEdit(last)}>
                {missing ? 'Confirm amount' : 'Edit'}
              </Button>
            )}
          </div>
        }
      >
      {missing ? (
        <div className="rounded-lg bg-warn-soft p-3 text-body text-warn">
          Amount is pending confirmation. Excluded from group balances until confirmed.
        </div>
      ) : (
        <p className="text-display tabular-nums">{money(last.amount ?? 0)}</p>
      )}
      {awaitingApproval && (
        <Card className="border border-warn/30 bg-warn-soft">
          <div className="flex items-center justify-between gap-2">
            <span className="text-heading text-warn">
              Pending approval ({last.approvalsCount ?? 0}/{last.requiredApprovals ?? 1})
            </span>
            <Badge tone="warn">Excluded from balances</Badge>
          </div>
          <p className="mt-1 text-label text-muted">
            Needs {last.requiredApprovals ?? 1} group member approval(s) before balances update.
          </p>
          {last.canApprove && (
            <div className="mt-3 flex gap-2">
              <Button size="md" icon={Check} disabled={busy} onClick={() => void onApprove(last)}>
                Approve
              </Button>
              <Button size="md" variant="dangerSoft" icon={Ban} disabled={busy} onClick={() => void onReject(last)}>
                Reject
              </Button>
            </div>
          )}
        </Card>
      )}
      <p className="text-body text-muted">
        {who(last.paidBy)} paid with {last.method} • {niceDate(last.date)}
      </p>
      {last.note && <p className="text-body">{last.note}</p>}
      {last.receiptUrl && (
        <Button
          variant="secondary"
          icon={FileText}
          onClick={() => onViewReceipt(last.receiptUrl!, `Receipt • ${last.title}`)}
        >
          View Receipt
        </Button>
      )}
      {!missing && (
        <>
          <Card>
            <h3 className="text-heading">Who pays what</h3>
            {g.members
              .filter((m) => last.shares[m.id])
              .map((m) => (
                <div key={m.id} className="mt-3 flex justify-between text-body">
                  <span>{who(m.id)}</span>
                  <span className="font-bold tabular-nums">{money(last.shares[m.id])}</span>
                </div>
              ))}
          </Card>
          <Card>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ThumbsUp size={18} className="text-accent" aria-hidden />
                <h3 className="text-heading">Peer validation</h3>
              </div>
              {validation && (
                <Badge tone={validation.flagged_count > 0 ? 'warn' : 'good'}>
                  {validation.flagged_count > 0
                    ? `${validation.flagged_count} flagged`
                    : `${validation.validated_count} validated`}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-label text-muted">Tap once to confirm this split looks fair to you.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                ['👍 Looks good', 'validated', '👍'],
                ['✅ Fair split', 'validated', '✅'],
                ['❤️ Thanks', 'validated', '❤️'],
                ['⚠️ Needs check', 'flagged', '⚠️'],
              ].map(([lbl, st, rx]) => (
                <Button
                  key={lbl}
                  size="md"
                  variant={validation?.my_validation?.reaction === rx ? 'primary' : st === 'flagged' ? 'dangerSoft' : 'quiet'}
                  disabled={busy}
                  onClick={() => void onValidate(st as 'validated' | 'flagged', rx)}
                >
                  {lbl}
                </Button>
              ))}
            </div>
          </Card>
        </>
      )}
      <Button variant="quiet" full icon={Flag} onClick={() => setSupportOpen(true)}>
        Report an issue with this entry
      </Button>
    </Sheet>
    <SupportSheet
      open={supportOpen}
      onClose={() => setSupportOpen(false)}
      defaultCategory="group_split"
      defaultSubject={`Issue with "${last.title}"`}
      entityType="group_expense"
      entityId={Number.isFinite(Number(last.id)) ? Number(last.id) : undefined}
      groupId={Number.isFinite(Number(g.id)) ? Number(g.id) : undefined}
    />
    </>
  );
}

export function GroupInboxScreen({ onAdd }: { onAdd: (r: AddRequest) => void }) {
  const store = useStore();
  const data = useData();
  const { api } = store;
  const { groups } = data;
  const { busy, run } = useSave();
  const [groupFilter, setGroupFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [inboxItems, setInboxItems] = useState<GroupInboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptTitle, setReceiptTitle] = useState('Receipt');

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      setInboxItems(await api.getGroupInbox(statusFilter, groupFilter || undefined));
    } catch {
      setInboxItems([]);
    } finally {
      setLoading(false);
    }
  }, [api, statusFilter, groupFilter]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  const allBills = groups
    .filter((g) => !groupFilter || g.id === groupFilter)
    .flatMap((g) =>
      g.bills
        .filter((b) => {
          if (b.status === 'cancelled' || b.status === 'rejected') return false;
          if (statusFilter === 'pending_amount') return b.amount === null;
          if (statusFilter === 'pending_approval') return b.status === 'pending_approval';
          if (statusFilter === 'confirmed') return (!b.status || b.status === 'confirmed') && b.amount !== null;
          return true;
        })
        .map((b) => ({ group: g, bill: b }))
    )
    .sort((a, b) => b.bill.date.localeCompare(a.bill.date));

  const approveItem = async (id: number) => {
    await run(
      async () => {
        await api.approveGroupInbox(id);
        await loadInbox();
      },
      { text: 'Expense approved' }
    );
  };

  return (
    <>
      <PageHeader
        title="Group Inbox"
        back="groups"
        action={
          groups.length ? (
            <Button
              size="md"
              icon={Plus}
              onClick={() => onAdd({ mode: 'group', groupId: groupFilter || groups[0].id })}
            >
              Add bill
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:max-w-lg">
        <SelectField
          hideLabel
          label="Filter by group"
          value={groupFilter}
          onValue={setGroupFilter}
          options={[
            { value: '', label: 'All groups' },
            ...groups.map((g) => ({ value: g.id, label: g.name })),
          ]}
        />
        <SelectField
          hideLabel
          label="Filter by status"
          value={statusFilter}
          onValue={setStatusFilter}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'pending_approval', label: 'Pending approval' },
            { value: 'pending_amount', label: 'Pending amount' },
            { value: 'confirmed', label: 'Confirmed' },
          ]}
        />
      </div>

      <div className="flex flex-col gap-4">
        <Card className="p-1">
          {allBills.length ? (
            allBills.map(({ group: g, bill: b }) => {
              const payerName = b.paidBy === 'me' ? data.profile.name : g.members.find((m) => m.id === b.paidBy)?.name || 'Member';
              const isPendingAmt = b.amount === null;
              const isPendingApp = b.status === 'pending_approval';
              return (
                <div key={`${g.id}-${b.id}`} className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-3.5 last:border-0">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <CategoryIcon name={b.category} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body font-bold">{b.title}</p>
                      <p className="truncate text-label text-muted">
                        {g.name} • {payerName} paid • {b.method} • {niceDate(b.date)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <p className="text-body font-bold tabular-nums">
                        {isPendingAmt ? 'Pending' : money(b.amount ?? 0)}
                      </p>
                      {(isPendingAmt || isPendingApp) && (
                        <Badge tone="warn">
                          {isPendingAmt
                            ? 'Pending'
                            : `Approval ${b.approvalsCount ?? 0}/${b.requiredApprovals ?? 1}`}
                        </Badge>
                      )}
                    </div>
                    {b.receiptUrl && (
                      <IconButton
                        icon={FileText}
                        label="View receipt"
                        onClick={() => {
                          setReceiptTitle(`Receipt • ${b.title}`);
                          setReceiptUrl(b.receiptUrl!);
                        }}
                      />
                    )}
                    {isPendingAmt ? (
                      <Button
                        size="md"
                        onClick={() => onAdd({ mode: 'group', groupId: g.id, bill: b })}
                      >
                        Confirm
                      </Button>
                    ) : isPendingApp && b.canApprove ? (
                      <Button
                        size="md"
                        onClick={() =>
                          void run(() => store.approveGroupBill(g.id, b.id), { text: 'Expense approved' })
                        }
                      >
                        Approve
                      </Button>
                    ) : (
                      <Button
                        size="md"
                        variant="quiet"
                        onClick={() => go(`group/${g.id}`)}
                      >
                        Open
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <EmptyState
              icon={Inbox}
              title="No expenses yet"
              body="Shared group expenses and pending bills will appear here."
            />
          )}
        </Card>

        {!loading && inboxItems.length > 0 && (
          <Card>
            <h2 className="mb-3 text-heading">Pending approval queue</h2>
            <div className="flex flex-col gap-2.5">
              {inboxItems.map((it) => (
                <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg p-3">
                  <div className="min-w-0">
                    <p className="truncate text-body font-bold">{it.title}</p>
                    <p className="text-label text-muted">
                      {it.group_name || `Group #${it.group_id}`} • {it.submitted_by_name || 'Member'} • {it.status}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {it.amount != null && <b className="tabular-nums">{money(Number(it.amount))}</b>}
                    {it.status === 'pending' && (
                      <Button size="md" icon={Check} loading={busy} onClick={() => void approveItem(it.id)}>
                        Approve
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {receiptUrl && (
        <ReceiptPreviewModal
          url={receiptUrl}
          title={receiptTitle}
          onClose={() => setReceiptUrl(null)}
        />
      )}
    </>
  );
}
