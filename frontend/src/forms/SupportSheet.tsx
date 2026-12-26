import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { Button, ErrorText, SelectField, Sheet, TextField, inputClass, useSave } from '../ui';

export function SupportSheet({
  open,
  onClose,
  defaultCategory = 'general',
  defaultSubject = '',
  entityType,
  entityId,
  groupId,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  defaultCategory?: string;
  defaultSubject?: string;
  entityType?: string;
  entityId?: number;
  groupId?: number;
  onSubmitted?: () => void;
}) {
  const { api } = useStore();
  const { busy, run } = useSave();
  const [category, setCategory] = useState(defaultCategory);
  const [subject, setSubject] = useState(defaultSubject);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setCategory(defaultCategory);
      setSubject(defaultSubject);
      setError('');
    }
  }, [open, defaultCategory, defaultSubject]);

  const submit = async () => {
    if (!subject.trim() || !message.trim()) {
      setError('Enter both a summary and details of your issue or privacy request.');
      return;
    }
    const ok = await run(
      () =>
        api.createSupportTicket({
          category,
          subject: subject.trim(),
          message: message.trim(),
          entity_type: entityType,
          entity_id: entityId,
          group_id: groupId,
        }),
      { text: 'Support request sent' }
    );
    if (ok) {
      setMessage('');
      onSubmitted?.();
      onClose();
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={busy}
      title="Report an issue or privacy request"
      footer={
        <Button full loading={busy} onClick={() => void submit()}>
          {busy ? 'Sending' : 'Send request'}
        </Button>
      }
    >
      <SelectField
        label="Topic"
        value={category}
        onValue={setCategory}
        options={[
          { value: 'general', label: 'General help' },
          { value: 'ledger_dispute', label: 'Expense or settlement issue' },
          { value: 'group_split', label: 'Group split question' },
          { value: 'sync_issue', label: 'Offline sync issue' },
          { value: 'privacy_dsr', label: 'Privacy / Data export or deletion (DPDP/GDPR)' },
        ]}
      />
      <TextField
        label="Summary"
        placeholder="e.g. Split amount needs correction"
        value={subject}
        onChange={(e) => {
          setSubject(e.target.value);
          setError('');
        }}
      />
      <div>
        <label htmlFor="support-msg" className="mb-1.5 block text-label">
          Details
        </label>
        <textarea
          id="support-msg"
          rows={4}
          placeholder="Tell us what happened. Sensitive payment credentials are never needed."
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            setError('');
          }}
          className={`${inputClass(error)} h-auto resize-none py-3`}
        />
        <ErrorText>{error}</ErrorText>
      </div>
    </Sheet>
  );
}
