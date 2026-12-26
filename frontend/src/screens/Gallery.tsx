import { Bell, Plus, ReceiptIndianRupee as Receipt } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import tokens from '../../tokens/tokens.json';
import {
  Badge,
  BigAmount,
  Button,
  Card,
  CategoryIcon,
  Checkbox,
  Chip,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  MoneyField,
  PageSkeleton,
  PasswordField,
  Progress,
  Row,
  Segmented,
  Sheet,
  Switch,
  TextField,
  ToastView,
  useToast,
  type ButtonVariant,
} from '../ui';
import { PageHeader } from './Shell';

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3">
    <h2 className="text-title">{title}</h2>
    {children}
  </section>
);

export function Gallery() {
  const [seg, setSeg] = useState<'a' | 'b'>('a');
  const [on, setOn] = useState(true);
  const [box, setBox] = useState(true);
  const [text, setText] = useState('');
  const [open, setOpen] = useState<'sheet' | 'confirm' | null>(null);
  const toast = useToast();
  const variants: ButtonVariant[] = ['primary', 'secondary', 'quiet', 'danger', 'dangerSoft', 'link'];

  return (
    <div className="flex flex-col gap-10">
      <PageHeader title="Design system" back="account" />
      <Block title="Colour">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Object.entries(tokens.color).map(([k, v]) => (
            <div key={k} className="overflow-hidden rounded-lg bg-surface">
              <div className="h-14 border-b border-line" style={{ background: `var(--fm-${k})` }} />
              <div className="p-3">
                <p className="text-label">{k}</p>
                <p className="text-caption font-medium text-muted">{v.use}</p>
              </div>
            </div>
          ))}
        </div>
      </Block>
      <Block title="Type">
        <Card className="flex flex-col gap-3">
          {Object.entries(tokens.type).map(([k, v]) => (
            <p
              key={k}
              style={{
                fontSize: v.size,
                lineHeight: `${v.line}px`,
                fontWeight: v.weight,
                letterSpacing: `${v.tracking}em`,
              }}
            >
              {k} {v.size}/{v.line}
            </p>
          ))}
        </Card>
      </Block>
      <Block title="Buttons">
        {variants.map((v) => (
          <div key={v} className="flex flex-wrap items-center gap-3">
            <Button variant={v}>{v}</Button>
            <Button variant={v} loading>
              Saving
            </Button>
            <Button variant={v} disabled>
              Off
            </Button>
            <Button variant={v} size="md" icon={Plus}>
              Small
            </Button>
          </div>
        ))}
        <div>
          <IconButton icon={Bell} label="Alerts" badge={3} />
        </div>
      </Block>
      <Block title="Fields">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Default" placeholder="Goa trip" value={text} onChange={(e) => setText(e.target.value)} />
          <TextField label="With hint" hint="You can change this later." defaultValue="Goa trip" />
          <TextField label="Error" error="Give your goal a name." />
          <TextField label="Disabled" disabled value="you@example.com" />
          <MoneyField label="Money" value={text.replace(/\D/g, '')} onValue={setText} />
          <PasswordField label="Password" />
        </div>
        <Card>
          <BigAmount label="How much was it?" value="" error="Enter how much it cost." onValue={() => undefined} />
        </Card>
      </Block>
      <Block title="Choices">
        <Segmented
          label="Example"
          value={seg}
          onChange={setSeg}
          options={[
            { value: 'a', label: 'Personal' },
            { value: 'b', label: 'Group' },
          ]}
        />
        <div className="flex gap-2">
          <Chip selected onClick={() => undefined}>
            Selected
          </Chip>
          <Chip selected={false} onClick={() => undefined}>
            Not selected
          </Chip>
        </div>
        <Card className="py-1">
          <Switch label="Groups" hint="New bills and payments" checked={on} onChange={setOn} />
          <Checkbox checked={box} onChange={setBox}>
            Split with chhotu
          </Checkbox>
        </Card>
      </Block>
      <Block title="Rows and progress">
        <Card className="p-1">
          <Row
            lead={<CategoryIcon name="Food" />}
            title="Lunch thali"
            note="Yesterday, UPI"
            end="₹180"
            onClick={() => undefined}
            chevron
          />
        </Card>
        <Card className="flex flex-col gap-4">
          <Progress label="ok" percent={40} />
          <Progress label="close" percent={88} tone="close" />
          <Progress label="over" percent={100} tone="over" />
        </Card>
        <div className="flex gap-2">
          <Badge tone="good">All paid</Badge>
          <Badge tone="warn">Needs an amount</Badge>
          <Badge tone="bad">You owe</Badge>
        </div>
      </Block>
      <Block title="Messages">
        <ToastView text="Expense added" onClose={() => undefined} />
        <ToastView text="Lunch deleted" action="Undo" onClose={() => undefined} />
        <ToastView tone="bad" text="That didn't save. Check your internet and try again." onClose={() => undefined} />
        <div className="flex flex-wrap gap-3">
          <Button variant="quiet" onClick={() => toast({ text: 'Expense added' })}>
            Show toast
          </Button>
          <Button variant="quiet" onClick={() => setOpen('sheet')}>
            Open sheet
          </Button>
          <Button variant="quiet" onClick={() => setOpen('confirm')}>
            Open confirm
          </Button>
        </div>
      </Block>
      <Block title="Whole-page states">
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <PageSkeleton />
          </Card>
          <Card>
            <EmptyState
              icon={Receipt}
              title="Nothing here yet"
              body="Add your first expense. It takes a few seconds."
              action="Add expense"
            />
          </Card>
          <Card>
            <ErrorState onRetry={() => undefined} />
          </Card>
        </div>
      </Block>
      <Sheet
        open={open === 'sheet'}
        onClose={() => setOpen(null)}
        title="A sheet"
        footer={
          <Button full onClick={() => setOpen(null)}>
            Done
          </Button>
        }
      >
        <p className="text-body text-muted">
          Slides up on phones. Opens in the middle on wider screens. Drag it down, tap outside or press Escape to close.
        </p>
      </Sheet>
      <ConfirmDialog
        open={open === 'confirm'}
        onClose={() => setOpen(null)}
        title="Delete yariyaan?"
        body="This removes all its bills and payments for everyone. You can't get them back."
        confirm="Delete group"
        onConfirm={() => setOpen(null)}
      />
    </div>
  );
}
