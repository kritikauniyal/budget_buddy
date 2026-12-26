import { useState } from 'react';
import { METHODS } from '../lib/categories';
import { niceDate, today } from '../lib/dates';
import { amountText, money, parseAmount, type Debt } from '../lib/money';
import { useStore } from '../lib/store';
import type { Group, PaymentMethod } from '../lib/types';
import { BigAmount, Button, MoreDetails, SelectField, Sheet, TextField, useSave } from '../ui';
import { UploadField } from './AddSheet';

export function SettleSheet({ group, debt, onClose }: { group: Group; debt: Debt | null; onClose: () => void }) {
  const store = useStore();
  const { busy, run } = useSave();
  const [last, setLast] = useState(debt);
  const [amount, setAmount] = useState(debt ? amountText(debt.amount) : '');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [proofName, setProofName] = useState('');
  const [error, setError] = useState('');

  if (debt && debt !== last) {
    setLast(debt);
    setAmount(amountText(debt.amount));
    setError('');
  }
  if (!last) return null;
  const name = (id: string) => group.members.find((m) => m.id === id)?.name ?? '';
  const mine = last.from === 'me';
  const n = parseAmount(amount);

  const submit = async () => {
    if (!n) return setError('Enter the amount that was paid.');
    if (n > last.amount) return setError(`That's more than the ${money(last.amount)} owed.`);
    const ok = await run(
      async () => {
        let receiptUrl: string | undefined;
        if (pickedFile) {
          const uploaded = await store.api.uploadReceipt(pickedFile);
          receiptUrl = uploaded.receipt_url;
        }
        await store.savePayment(group.id, {
          from: last.from,
          to: last.to,
          amount: n,
          date,
          method,
          note,
          receiptUrl,
        });
      },
      {
        text: mine
          ? `Pay back sent — waiting for ${name(last.to)} to approve`
          : n === last.amount
            ? `All paid up with ${name(last.from)}`
            : `${money(n)} marked as paid`,
      }
    );
    if (ok) onClose();
  };

  return (
    <Sheet
      open={!!debt}
      onClose={onClose}
      busy={busy}
      title={mine ? `Pay ${name(last.to)} back` : `${name(last.from)} paid ${last.to === 'me' ? 'you' : name(last.to)}`}
      footer={
        <Button full loading={busy} onClick={submit}>
          {busy ? 'Saving' : `Mark ${n ? money(n) : ''} as paid`}
        </Button>
      }
    >
      <BigAmount
        label="Amount"
        value={amount}
        error={error}
        hint={`${money(last.amount)} clears everything. You can also pay part of it.`}
        onValue={(v) => {
          setAmount(v);
          setError('');
        }}
      />
      <p className="rounded-lg bg-surface px-4 py-3 text-body text-muted">
        {mine
          ? `FinMate sends this pay back to ${name(last.to)}. Balances reflect settled once ${name(last.to)} approves receipt.`
          : 'FinMate only keeps the record. Send the money in your usual app first.'}
      </p>
      <MoreDetails summary={`${niceDate(date)}, ${method}`}>
        <SelectField label="Paid with" value={method} onValue={setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} />
        <TextField label="Date" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value || today())} />
        <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <UploadField
          label="Add a payment screenshot"
          name={proofName}
          onFile={(f, errMsg) => {
            if (errMsg) return setError(errMsg);
            setPickedFile(f);
            setProofName(f ? f.name : '');
          }}
          onClear={() => {
            setPickedFile(null);
            setProofName('');
          }}
        />
      </MoreDetails>
    </Sheet>
  );
}
