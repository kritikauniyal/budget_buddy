import { Copy, Plus, Share2, X } from 'lucide-react';
import { useState } from 'react';
import { go } from '../lib/hooks';
import { useStore } from '../lib/store';
import type { Group } from '../lib/types';
import { Button, Chip, IconButton, MoreDetails, Sheet, TextField, useSave, useToast } from '../ui';
import { useKeyed } from './PlanSheets';

export function InviteSheet({ group, open, onClose }: { group: Group; open: boolean; onClose: () => void }) {
  const { api } = useStore();
  const { busy, run } = useSave();
  const toast = useToast();
  const [link, setLink] = useState('');
  const make = async () => { let url = link; if (!url) { const ok = await run(async () => { url = await api.createInviteLink(group.id); setLink(url); }); if (!ok) return ''; } return url; };
  const copy = async () => { const url = await make(); if (!url) return; try { await navigator.clipboard.writeText(url); toast({ text: 'Link copied' }); } catch { toast({ tone: 'bad', text: 'Press and hold the link to copy it.' }); } };
  const share = async () => { const url = await make(); if (!url) return; if (navigator.share) { try { await navigator.share({ title: `Join ${group.name} on FinMate`, url }); } catch { return; } } else window.open(`https://wa.me/?text=${encodeURIComponent(`Join ${group.name} on FinMate: ${url}`)}`, '_blank', 'noopener'); };
  return (
    <Sheet open={open} onClose={onClose} busy={busy} title={`Invite to ${group.name}`}>
      <p className="text-body text-muted">Send this link to a friend. They can join without making an account.</p>
      {link && <p className="fm-enter break-all rounded-lg bg-surface px-4 py-3 text-body font-semibold">{link}</p>}
      <div className="flex flex-col gap-3"><Button icon={Share2} full loading={busy} onClick={share}>Send link</Button><Button variant="secondary" icon={Copy} full onClick={copy}>Copy link</Button></div>
    </Sheet>
  );
}

function NewGroupForm({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const { busy, run } = useSave();
  const [name, setName] = useState('');
  const [friend, setFriend] = useState('');
  const [friends, setFriends] = useState<string[]>([]);
  const [type, setType] = useState('Friends');
  const [error, setError] = useState('');
  const add = () => { const f = friend.trim(); if (f && !friends.includes(f)) setFriends([...friends, f]); setFriend(''); };
  const submit = async () => {
    if (!name.trim()) return setError('Give the group a name.');
    let id = '';
    const list = friend.trim() ? [...friends, friend.trim()] : friends;
    if (await run(async () => { id = await store.createGroup({ name: name.trim(), type, friends: list }); }, { text: 'Group created' })) { onClose(); go(`group/${id}`); }
  };
  return (
    <Sheet open={open} onClose={onClose} busy={busy} title="New group" footer={<Button full loading={busy} onClick={submit}>{busy ? 'Saving' : 'Create group'}</Button>}>
      <TextField label="Group name" placeholder="Goa trip" value={name} error={error} onChange={(e) => { setName(e.target.value); setError(''); }} />
      <div>
        <div className="flex items-end gap-2"><div className="flex-1"><TextField label="Who's in it? (you can add people later)" placeholder="Friend's name" value={friend} onChange={(e) => setFriend(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /></div><Button variant="quiet" icon={Plus} onClick={add}>Add</Button></div>
        {!!friends.length && <ul className="mt-3 flex flex-wrap gap-2">{friends.map((f) => <li key={f} className="fm-enter flex items-center rounded-full bg-surface pl-4 text-body font-semibold">{f}<IconButton icon={X} label={`Remove ${f}`} onClick={() => setFriends(friends.filter((x) => x !== f))} /></li>)}</ul>}
      </div>
      <MoreDetails summary={`Type: ${type}`}><div className="flex flex-wrap gap-2">{['Friends', 'Trip', 'Roommates', 'Family', 'Work', 'Other'].map((t) => <Chip key={t} selected={t === type} onClick={() => setType(t)}>{t}</Chip>)}</div></MoreDetails>
    </Sheet>
  );
}
export const NewGroupSheet = (p: { open: boolean; onClose: () => void }) => <NewGroupForm key={useKeyed(p.open)} {...p} />;
