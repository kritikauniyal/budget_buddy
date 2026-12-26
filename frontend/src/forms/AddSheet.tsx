import { FileText, Paperclip, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DuplicateCheckResult } from '../api/client';
import { INCOME_SOURCES, METHODS } from '../lib/categories';
import { niceDate, today } from '../lib/dates';
import { go } from '../lib/hooks';
import { amountText, money, parseAmount, splitBill } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { GroupBill, ID, PaymentMethod, SplitMethod, Transaction } from '../lib/types';
import { NewGroupSheet } from './GroupSheets';
import {
  BigAmount,
  Button,
  CategoryPicker,
  Checkbox,
  Chip,
  ErrorText,
  MoneyField,
  MoreDetails,
  PeoplePicker,
  Segmented,
  SelectField,
  Sheet,
  TextField,
  useSave,
} from '../ui';

export type AddMode = 'expense' | 'income' | 'group';
export interface AddRequest {
  mode: AddMode;
  edit?: Transaction;
  bill?: GroupBill;
  groupId?: ID;
}

export function UploadField({
  label,
  name,
  onFile,
  onClear,
}: {
  label: string;
  name?: string;
  onFile: (file: File | null, errorMsg?: string) => void;
  onClear?: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex min-h-13 flex-1 cursor-pointer items-center gap-3 rounded-md border-[1.5px] border-dashed border-field px-4 text-body font-semibold hover:border-ink has-focus-visible:outline-3 has-focus-visible:outline-focus">
        <Upload size={20} aria-hidden />
        <span className="min-w-0 truncate">{name || label}</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.webp,.pdf"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 10 * 1024 * 1024) {
              onFile(null, 'That file is over 10 MB. Pick a smaller one.');
            } else {
              onFile(f);
            }
          }}
        />
      </label>
      {name && onClear && (
        <Button type="button" size="md" variant="quiet" icon={Trash2} aria-label="Remove receipt" onClick={onClear} />
      )}
    </div>
  );
}

function makeIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function Form({
  request,
  onClose,
  isGuest = false,
  onOpenNewGroup,
  externalGroupSelection,
}: {
  request: AddRequest;
  onClose: () => void;
  isGuest?: boolean;
  onOpenNewGroup?: () => void;
  externalGroupSelection?: { seq: number; id: string } | null;
}) {
  const store = useStore();
  const data = useData();
  const { busy, run } = useSave();
  const e = request.edit;
  const b = request.bill;
  const lastMethod = data.transactions.find((t) => t.method)?.method ?? 'UPI';
  const [mode, setMode] = useState<AddMode>(isGuest ? 'group' : request.mode);
  const [amount, setAmount] = useState(e ? amountText(e.amount) : b?.amount ? amountText(b.amount) : '');
  const [title, setTitle] = useState(e?.title ?? b?.title ?? '');
  const [category, setCategory] = useState(e?.kind === 'expense' ? e.category : b?.category ?? '');
  const [source, setSource] = useState(e?.kind === 'income' ? e.category : 'Salary');
  const initialGroupId = request.groupId ?? data.groups[0]?.id ?? '';
  const initialGroup = data.groups.find((g) => g.id === initialGroupId);
  const [date, setDate] = useState(e?.date ?? b?.date ?? today());
  const [method, setMethod] = useState<PaymentMethod>(
    e?.method ?? b?.method ?? (request.mode === 'group' ? initialGroup?.defaultMethod : undefined) ?? lastMethod
  );
  const [note, setNote] = useState(e?.note ?? b?.note ?? '');
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState(e?.receiptName ?? (b?.receiptUrl ? b.receiptUrl.split('/').pop() ?? 'Receipt' : ''));
  const [existingReceiptUrl, setExistingReceiptUrl] = useState(e?.receiptUrl ?? b?.receiptUrl ?? '');
  const [showAll, setShowAll] = useState(false);
  const [later, setLater] = useState(false);
  const [groupId, setGroupId] = useState(initialGroupId);
  const [lastExtSeq, setLastExtSeq] = useState(0);
  const group = data.groups.find((g) => g.id === groupId) ?? data.groups[0];
  const activeGroupId = group?.id ?? groupId;
  const [paidBy, setPaidBy] = useState(b?.paidBy ?? 'me');
  const [split, setSplit] = useState<SplitMethod>(b ? b.split : initialGroup?.defaultSplit ?? 'equal');
  if (externalGroupSelection && externalGroupSelection.seq !== lastExtSeq) {
    setLastExtSeq(externalGroupSelection.seq);
    setGroupId(externalGroupSelection.id);
    setMode('group');
    setPaidBy('me');
    const createdGroup = data.groups.find((g) => g.id === externalGroupSelection.id);
    if (createdGroup?.defaultSplit) setSplit(createdGroup.defaultSplit);
    if (createdGroup?.defaultMethod) setMethod(createdGroup.defaultMethod);
  }
  const [out, setOut] = useState<ID[]>(
    b?.amount ? (group?.members ?? []).map((m) => m.id).filter((id) => !b.shares[id]) : []
  );
  const [values, setValues] = useState<Record<ID, string>>(
    b && b.split !== 'equal'
      ? Object.fromEntries(Object.entries(b.shares).map(([id, v]) => [id, amountText(v)]))
      : {}
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dupResult, setDupResult] = useState<DuplicateCheckResult | null>(null);
  const [idemKey] = useState(() => makeIdempotencyKey('fm'));
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!e && !b) amountRef.current?.setAttribute('autofocus', '');
  }, [e, b]);

  const n = parseAmount(amount);
  const people = (group?.members ?? []).map((m) => m.id).filter((id) => split !== 'equal' || !out.includes(id));
  const nums = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v) || 0]));
  const result = splitBill(n ?? 0, split, people, nums);
  const name = (id: ID) => (id === 'me' ? 'You' : group?.members.find((m) => m.id === id)?.name ?? '');
  const splitText =
    split === 'equal'
      ? `Split equally between ${people.length} ${people.length === 1 ? 'person' : 'people'}${n && result.ok ? `, ${money(result.shares[people[0]])} each` : ''}`
      : 'Split in your own way';

  const check = () => {
    const x: Record<string, string> = {};
    if (!n && !(mode === 'group' && later)) {
      x.amount = mode === 'income' ? 'Enter how much you got.' : 'Enter how much it cost.';
    }
    if (mode !== 'income' && !category) x.category = 'Pick what it was for.';
    if (mode === 'group' && !group) x.group = 'Create a group first, then add a bill to it.';
    if (mode === 'group' && n && !later && !result.ok) x.split = result.message;
    if (errors.file) x.file = errors.file;
    return x;
  };

  const commitSave = async () => {
    const label = title.trim() || (mode === 'income' ? source : category);
    let receiptUrl = existingReceiptUrl || undefined;
    let receiptDisplay = fileName || undefined;

    if (pickedFile) {
      const uploaded = await store.api.uploadReceipt(pickedFile);
      receiptUrl = uploaded.receipt_url;
      receiptDisplay = uploaded.original_filename || uploaded.filename;
    }

    if (mode === 'group') {
      await store.saveGroupBill(
        activeGroupId,
        {
          id: b?.id,
          title: label,
          amount: later ? null : n,
          paidBy,
          shares: later || !result.ok ? {} : result.shares,
          split,
          category,
          date,
          method,
          note,
          receiptUrl,
          wasPending: Boolean(b && b.amount === null),
          participantIds: people,
        },
        idemKey
      );
      await store.reload();
    } else {
      await store.saveTransaction(
        {
          id: e?.id,
          kind: mode,
          title: label,
          amount: n!,
          category: mode === 'income' ? source : category,
          date,
          method: mode === 'income' ? undefined : method,
          note,
          receiptName: receiptDisplay,
          receiptUrl,
        },
        idemKey
      );
    }
  };

  const submit = async (skipDuplicateCheck = false) => {
    const x = check();
    setErrors(x);
    if (Object.keys(x).length) {
      if (x.amount) amountRef.current?.focus();
      return;
    }

    const label = title.trim() || (mode === 'income' ? source : category);
    if (!skipDuplicateCheck && !e && !b && mode !== 'income' && !(mode === 'group' && later) && n) {
      try {
        const dup = await store.api.checkDuplicateExpense({
          scope: mode === 'group' ? 'group' : 'personal',
          groupId: mode === 'group' ? activeGroupId : undefined,
          title: label,
          amount: n,
          category,
          date,
        });
        if (dup?.has_duplicate) {
          setDupResult(dup);
          return;
        }
      } catch (err) {
        console.warn('Duplicate check skipped:', err);
      }
    }

    const ok = await run(commitSave, {
      text:
        e || b
          ? 'Changes saved'
          : mode === 'income'
            ? 'Income added'
            : mode === 'group'
              ? (group?.requiredApprovals ?? 1) > 0 && (group?.members.length ?? 0) > 1 && !later
                ? `Submitted for approval in ${group?.name}`
                : `Added to ${group?.name}`
              : 'Expense added',
    });
    if (ok) onClose();
  };

  const clear = (k: string) => setErrors(({ [k]: _, ...rest }) => rest);
  const cats = data.categories.filter((c) => c.kind === 'expense').map((c) => c.name);
  const picker = (
    <div>
      <CategoryPicker
        names={cats}
        value={category}
        onChange={(c) => {
          setCategory(c);
          clear('category');
        }}
        showAll={showAll}
        onShowAll={() => setShowAll(true)}
      />
      <ErrorText>{errors.category}</ErrorText>
    </div>
  );

  if (dupResult) {
    return (
      <div className="fm-enter flex flex-col gap-4 py-2">
        <div className="rounded-xl bg-warn-soft p-4 text-ink">
          <p className="text-heading font-bold text-warn">Possible duplicate expense</p>
          <p className="mt-1 text-body">
            An expense with similar details already exists. Do you want to continue?
          </p>
          <ul className="mt-3 space-y-2">
            {dupResult.matches.slice(0, 3).map((m) => (
              <li key={m.id} className="flex items-center justify-between rounded-lg bg-surface px-3 py-2 text-label">
                <span className="truncate font-semibold">{m.title || m.description || 'Expense'}</span>
                <span className="font-bold tabular-nums">{money(Number(m.amount || 0))}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-2.5">
          <Button
            full
            loading={busy}
            onClick={() => {
              setDupResult(null);
              void submit(true);
            }}
          >
            Continue anyway
          </Button>
          <Button
            full
            variant="secondary"
            onClick={() => {
              setDupResult(null);
              onClose();
              go(mode === 'group' && activeGroupId ? `group/${activeGroupId}` : 'money');
            }}
          >
            Review existing expense
          </Button>
          <Button full variant="quiet" onClick={() => setDupResult(null)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="contents"
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault();
        void submit(false);
      }}
    >
      <div className="fm-scroll -mx-5 -mb-5 -mt-2 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5 pt-2">
        {!e && !b && !isGuest && mode !== 'income' && (
          <Segmented
            label="What kind of expense?"
            value={mode}
            onChange={(v) => {
              setMode(v);
              setErrors({});
              if (v === 'group' && group) {
                if (group.defaultSplit) setSplit(group.defaultSplit);
                if (group.defaultMethod) setMethod(group.defaultMethod);
              }
            }}
            options={[
              { value: 'expense', label: 'Personal' },
              { value: 'group', label: 'Group' },
            ]}
          />
        )}
        {!(mode === 'group' && later) && (
          <BigAmount
            ref={amountRef}
            label={mode === 'income' ? 'How much did you get?' : 'How much was it?'}
            value={amount}
            error={errors.amount}
            onValue={(v) => {
              setAmount(v);
              clear('amount');
            }}
          />
        )}
        {mode === 'income' ? (
          <div>
            <p className="mb-2 text-label">Where is it from?</p>
            <div className="flex flex-wrap gap-2">
              {INCOME_SOURCES.map((s) => (
                <Chip key={s} selected={s === source} onClick={() => setSource(s)}>
                  {s}
                </Chip>
              ))}
            </div>
          </div>
        ) : (
          mode === 'expense' && picker
        )}
        {mode === 'group' && !group && (
          <div className="rounded-xl bg-sunk p-4 text-center">
            <p className="text-heading">No groups yet</p>
            <p className="mt-1 text-label text-muted">
              Create your first group to split bills and track shared balances.
            </p>
            {!isGuest && onOpenNewGroup && (
              <Button type="button" size="md" icon={Plus} className="mt-3" onClick={onOpenNewGroup}>
                Create group
              </Button>
            )}
            <ErrorText>{errors.group}</ErrorText>
          </div>
        )}
        {mode === 'group' && group && (
          <>
            <div className="flex flex-col gap-1.5">
              <SelectField
                label="Select group"
                value={activeGroupId}
                disabled={!!b}
                hint={
                  data.groups.length === 1
                    ? 'You are in 1 group. You can create more groups anytime.'
                    : `${data.groups.length} groups available`
                }
                onValue={(v) => {
                  setGroupId(v);
                  setPaidBy('me');
                  setOut([]);
                  const nextG = data.groups.find((x) => x.id === v);
                  if (nextG?.defaultSplit) setSplit(nextG.defaultSplit);
                  if (nextG?.defaultMethod) setMethod(nextG.defaultMethod);
                }}
                options={data.groups.map((g) => ({
                  value: g.id,
                  label: g.name,
                  note: `${g.type} • ${g.members.map((m) => (m.id === 'me' ? 'You' : m.name)).join(', ')}`,
                }))}
              />
              {!b && !isGuest && onOpenNewGroup && (
                <div className="flex justify-end">
                  <Button type="button" size="md" variant="quiet" icon={Plus} onClick={onOpenNewGroup}>
                    New group
                  </Button>
                </div>
              )}
            </div>
            <PeoplePicker
              label="Who paid?"
              value={paidBy}
              onValue={setPaidBy}
              people={group.members.map((m) => ({ id: m.id, name: name(m.id) }))}
            />
            {picker}
            {!b && (
              <Checkbox
                checked={later}
                onChange={(v) => {
                  setLater(v);
                  setErrors({});
                }}
              >
                I don&apos;t remember the exact amount
              </Checkbox>
            )}
            {!later && (
              <MoreDetails summary={splitText} open={!!errors.split || undefined}>
                <Segmented
                  label="How to split"
                  value={split}
                  onChange={(v) => {
                    setSplit(v);
                    clear('split');
                  }}
                  options={[
                    { value: 'equal', label: 'Equal' },
                    { value: 'percent', label: '%' },
                    { value: 'exact', label: '₹' },
                    { value: 'parts', label: 'Parts' },
                  ]}
                />
                {group.members.map((m) =>
                  split === 'equal' ? (
                    <Checkbox
                      key={m.id}
                      checked={!out.includes(m.id)}
                      onChange={(v) => {
                        setOut(v ? out.filter((x) => x !== m.id) : [...out, m.id]);
                        clear('split');
                      }}
                    >
                      <span className="flex-1">{name(m.id)}</span>
                      <span className="tabular-nums">{result.ok ? money(result.shares[m.id] ?? 0) : ''}</span>
                    </Checkbox>
                  ) : split === 'exact' ? (
                    <MoneyField
                      key={m.id}
                      label={name(m.id)}
                      value={values[m.id] ?? ''}
                      onValue={(v) => {
                        setValues({ ...values, [m.id]: v });
                        clear('split');
                      }}
                    />
                  ) : (
                    <TextField
                      key={m.id}
                      label={`${name(m.id)}, ${split === 'percent' ? 'percent' : 'number of parts'}`}
                      inputMode="decimal"
                      placeholder="0"
                      value={values[m.id] ?? ''}
                      hint={result.ok && n ? `Pays ${money(result.shares[m.id])}` : undefined}
                      onChange={(ev) => {
                        setValues({ ...values, [m.id]: ev.target.value.replace(/[^\d.]/g, '') });
                        clear('split');
                      }}
                    />
                  )
                )}
                <ErrorText>{errors.split}</ErrorText>
              </MoreDetails>
            )}
          </>
        )}
        <TextField
          label="Title"
          placeholder={mode === 'income' ? 'Monthly salary' : 'Dinner with friends'}
          value={title}
          onChange={(ev) => setTitle(ev.target.value)}
        />
        <TextField
          label="Note"
          placeholder="Add a short note for this entry"
          value={note}
          onChange={(ev) => setNote(ev.target.value)}
        />
        {mode !== 'income' && (
          <div>
            <UploadField
              label="Attach receipt (JPG, PNG, WEBP, PDF)"
              name={fileName}
              onFile={(f, errMsg) => {
                if (errMsg) {
                  setErrors((prev) => ({ ...prev, file: errMsg }));
                  return;
                }
                clear('file');
                setPickedFile(f);
                setFileName(f ? f.name : '');
              }}
              onClear={() => {
                setPickedFile(null);
                setFileName('');
                setExistingReceiptUrl('');
              }}
            />
            {existingReceiptUrl && !pickedFile && (
              <p className="mt-1.5 flex items-center gap-1.5 text-caption text-accent">
                <Paperclip size={13} aria-hidden />
                <span>Receipt attached</span>
                <FileText size={13} aria-hidden />
              </p>
            )}
            <ErrorText>{errors.file}</ErrorText>
          </div>
        )}
        <MoreDetails summary={mode === 'income' ? niceDate(date) : `${niceDate(date)}, ${method}`} open={!!e || !!b || undefined}>
          <TextField
            label="Date"
            type="date"
            max={today()}
            value={date}
            onChange={(ev) => setDate(ev.target.value || today())}
          />
          {mode !== 'income' && (
            <SelectField
              label="Paid with"
              value={method}
              onValue={setMethod}
              options={METHODS.map((m) => ({ value: m, label: m }))}
            />
          )}
        </MoreDetails>
      </div>
      <div className="-mx-5 -mb-5 shrink-0 border-t border-line px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
        <Button type="submit" full loading={busy}>
          {busy ? 'Saving' : n && !(mode === 'group' && later) ? `Save ${money(n)}` : 'Save'}
        </Button>
      </div>
    </form>
  );
}

export function AddSheet({
  request,
  onClose,
  isGuest = false,
}: {
  request: AddRequest | null;
  onClose: () => void;
  isGuest?: boolean;
}) {
  const [last, setLast] = useState<{ req: AddRequest; seq: number } | null>(() =>
    request ? { req: request, seq: 1 } : null
  );
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [pickedNewGroup, setPickedNewGroup] = useState<{ seq: number; id: string } | null>(null);
  if (request && request !== last?.req) {
    setLast({ req: request, seq: (last?.seq ?? 0) + 1 });
  }
  const active = last?.req;
  return (
    <>
      <Sheet
        open={!!request}
        onClose={onClose}
        title={
          active?.bill
            ? active.bill.amount === null
              ? 'Confirm bill amount'
              : 'Edit bill'
            : active?.edit
              ? active.edit.kind === 'income'
                ? 'Edit money received'
                : 'Edit expense'
              : active?.mode === 'income'
                ? 'Add money received'
                : 'Add expense'
        }
      >
        {last && (
          <Form
            key={last.seq}
            request={last.req}
            onClose={onClose}
            isGuest={isGuest}
            onOpenNewGroup={() => setNewGroupOpen(true)}
            externalGroupSelection={pickedNewGroup}
          />
        )}
      </Sheet>
      {!isGuest && (
        <NewGroupSheet
          open={newGroupOpen}
          onClose={() => setNewGroupOpen(false)}
          onCreated={(gid) => {
            setNewGroupOpen(false);
            setPickedNewGroup((prev) => ({ seq: (prev?.seq ?? 0) + 1, id: gid }));
          }}
        />
      )}
    </>
  );
}
