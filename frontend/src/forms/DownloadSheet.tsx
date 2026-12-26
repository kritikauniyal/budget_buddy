import { Download, FileCode, FileSpreadsheet, FileText, Printer, Rows3, Share2, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from '../lib/cn';
import { monthKey, monthRange, monthTitle, rangeFor, today, type Period, type Range } from '../lib/dates';
import { buildReport, PERIOD_LABEL, reportCsv, type Report, type Scope } from '../lib/report';
import { useData, useStore } from '../lib/store';
import type { Group } from '../lib/types';
import { Button, Chip, SelectField, Sheet, TextField, useToast, type Choice } from '../ui';

export const REPORT_PERIODS: Period[] = ['month', 'last', 'quarter', 'year', 'lastyear', 'custom', 'all'];
export const scopeChoices = (groups: Group[]): Choice<Scope>[] => [
  { value: 'all', label: 'Everything', note: 'Personal and all groups' },
  { value: 'mine', label: 'Personal only', note: 'No group bills' },
  ...groups.map((g) => ({ value: `group:${g.id}` as Scope, label: g.name, note: `Group of ${g.members.length}` })),
];

type Kind = 'pdf' | 'html' | 'excel' | 'csv';
const KINDS: { value: Kind; label: string; note: string; button: string; icon: LucideIcon }[] = [
  { value: 'pdf', label: 'PDF', note: 'To print or send', button: 'PDF', icon: FileText },
  { value: 'html', label: 'Web page', note: 'Easy to read on a phone', button: 'web page', icon: FileCode },
  { value: 'excel', label: 'Excel', note: 'To edit in a spreadsheet', button: 'Excel file', icon: FileSpreadsheet },
  { value: 'csv', label: 'CSV', note: 'A plain list of entries', button: 'CSV', icon: Rows3 },
];

function save(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function useReportFile() {
  const { api, data } = useStore();
  const toast = useToast();
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);

  const make = async (kind: Kind, r: Report) => {
    const slug = r.who.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-');
    const name = `finmate-${slug}-${r.range.from}-to-${r.range.to}`;
    const person = data?.profile.name ?? '';
    if (kind === 'pdf') {
      return new File([await (await import('../pdf/ReportPdf')).reportPdf(r, person)], `${name}.pdf`, {
        type: 'application/pdf',
      });
    }
    if (kind === 'html') {
      return new File([(await import('../pdf/reportHtml')).reportHtml(r, person)], `${name}.html`, {
        type: 'text/html',
      });
    }
    if (kind === 'csv') {
      return new File([reportCsv(r)], `${name}.csv`, { type: 'text/csv' });
    }
    const blob = await api.exportReport('excel', r.scope, r.range);
    return new File([blob], `${name}.xlsx`, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  };

  const run = async (how: 'save' | 'share', kind: Kind, r: Report) => {
    setBusy(how);
    try {
      const file = await make(kind, r);
      if (how === 'share' && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: r.who });
          return true;
        } catch (e) {
          if ((e as Error).name === 'AbortError') return false;
        }
      }
      save(file);
      toast({ text: how === 'share' ? 'Saved. You can share it from your files.' : 'Report downloaded' });
      return true;
    } catch {
      toast({ tone: 'bad', text: "That file couldn't be made. Please try again." });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

export interface DownloadStart {
  scope: Scope;
  period: Period;
  custom: Range;
  month?: string;
}

function Body({ start, open, onClose }: { start: DownloadStart; open: boolean; onClose: () => void }) {
  const data = useData();
  const { busy, run } = useReportFile();
  const month = start.month && start.month !== monthKey(today()) ? start.month : undefined;
  const [scope, setScope] = useState(start.scope);
  const [period, setPeriod] = useState<Period | 'picked'>(month ? 'picked' : start.month ? 'month' : start.period);
  const [custom, setCustom] = useState<Range>(start.month ? rangeFor('month', { from: '', to: '' }) : start.custom);
  const [kind, setKind] = useState<Kind>('pdf');
  const bad = period === 'custom' && custom.to < custom.from;
  const r = useMemo(
    () =>
      buildReport(
        data,
        period === 'picked' ? 'custom' : period,
        period === 'picked' && month ? monthRange(month) : bad ? { from: custom.from, to: custom.from } : custom,
        scope
      ),
    [data, period, month, custom, bad, scope]
  );
  const now = KINDS.find((k) => k.value === kind)!;
  const exec = async (how: 'save' | 'share') => {
    if (!bad && (await run(how, kind, r))) onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={!!busy}
      title="Download report"
      footer={
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <Button
            className="col-span-2 sm:flex-[2]"
            icon={Download}
            disabled={bad || busy === 'share'}
            loading={busy === 'save'}
            onClick={() => exec('save')}
          >
            {busy === 'save' ? 'Preparing' : `Download ${now.button}`}
          </Button>
          <Button
            className="w-full sm:w-auto sm:flex-1"
            variant="secondary"
            icon={Share2}
            disabled={bad || busy === 'save'}
            loading={busy === 'share'}
            onClick={() => exec('share')}
          >
            Share
          </Button>
          <Button
            className="w-full sm:w-auto"
            variant="quiet"
            icon={Printer}
            aria-label="Print report"
            onClick={() => {
              onClose();
              setTimeout(() => window.print(), 150);
            }}
          >
            Print
          </Button>
        </div>
      }
    >
      <SelectField label="Report for" value={scope} onValue={setScope} options={scopeChoices(data.groups)} />
      <div>
        <p className="mb-2 text-label">Which dates?</p>
        <div role="group" aria-label="Which dates?" className="flex flex-wrap gap-2">
          {month && (
            <Chip selected={period === 'picked'} onClick={() => setPeriod('picked')}>
              {monthTitle(month)}
            </Chip>
          )}
          {REPORT_PERIODS.map((x) => (
            <Chip key={x} selected={period === x} onClick={() => setPeriod(x)}>
              {PERIOD_LABEL[x]}
            </Chip>
          ))}
        </div>
        {period === 'custom' && (
          <div className="fm-enter mt-3 grid grid-cols-2 gap-3">
            <TextField
              label="From"
              type="date"
              max={today()}
              value={custom.from}
              onChange={(e) => setCustom({ ...custom, from: e.target.value || custom.from })}
            />
            <TextField
              label="To"
              type="date"
              max={today()}
              value={custom.to > today() ? today() : custom.to}
              error={bad ? 'Pick a date after the first one.' : undefined}
              onChange={(e) => setCustom({ ...custom, to: e.target.value || custom.to })}
            />
          </div>
        )}
        {!bad && (
          <p aria-live="polite" className="mt-2 text-label font-medium text-muted">
            {r.rangeText}, {r.count} {r.count === 1 ? 'expense' : 'expenses'}
          </p>
        )}
      </div>
      <fieldset>
        <legend className="mb-2 text-label">What kind of file?</legend>
        <div className="grid grid-cols-2 gap-2">
          {KINDS.map((k) => (
            <label
              key={k.value}
              className={cn(
                'relative flex cursor-pointer flex-col rounded-lg border-2 p-3 transition-colors duration-(--duration-fast) has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus',
                kind === k.value ? 'border-accent bg-accent-soft' : 'border-transparent bg-surface hover:bg-surface-hover'
              )}
            >
              <input
                type="radio"
                name="kind"
                className="absolute inset-0 cursor-pointer opacity-0"
                checked={kind === k.value}
                onChange={() => setKind(k.value)}
                aria-label={k.label}
              />
              <span className="flex items-center gap-2 text-body font-bold">
                <k.icon size={20} className="text-accent" aria-hidden />
                {k.label}
              </span>
              <span className="mt-0.5 text-label font-medium text-muted">{k.note}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </Sheet>
  );
}

export function DownloadSheet({ start, onClose }: { start: DownloadStart | null; onClose: () => void }) {
  const [last, setLast] = useState(start);
  const [n, setN] = useState(0);
  if (start && start !== last) {
    setLast(start);
    setN(n + 1);
  }
  return last && <Body key={n} start={last} open={!!start} onClose={onClose} />;
}
