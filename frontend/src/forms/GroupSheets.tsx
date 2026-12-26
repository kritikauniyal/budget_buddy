import {
  Check,
  Clock,
  Copy,
  MessageSquare,
  Plus,
  Search,
  Share2,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { EligibleFriend, GroupInvitation } from '../api/client';
import { niceDate } from '../lib/dates';
import { go } from '../lib/hooks';
import { useData, useStore } from '../lib/store';
import type { Group, SplitMethod } from '../lib/types';
import { confirmDelete } from '../utils/swal';
import {
  Avatar,
  Badge,
  Button,
  Chip,
  EmptyState,
  IconButton,
  MoreDetails,
  Segmented,
  SelectField,
  Sheet,
  TextAreaField,
  TextField,
  useSave,
  useToast,
} from '../ui';
import { useKeyed } from './PlanSheets';

type InviteTab = 'guest' | 'friends' | 'pending';

function InviteBody({ group, onClose }: { group: Group; onClose: () => void }) {
  const { api } = useStore();
  const { profile } = useData();
  const { busy, run } = useSave();
  const toast = useToast();

  const [tab, setTab] = useState<InviteTab>('guest');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestErr, setGuestErr] = useState('');
  const [createdInvite, setCreatedInvite] = useState<GroupInvitation | null>(null);
  const [groupLink, setGroupLink] = useState('');

  const [query, setQuery] = useState('');
  const [friends, setFriends] = useState<EligibleFriend[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [invites, setInvites] = useState<GroupInvitation[]>([]);
  const [loadingInvites, setLoadingInvites] = useState(false);

  const loadFriends = useCallback(
    async (q = '') => {
      setLoadingFriends(true);
      try {
        setFriends(await api.getEligibleFriends(group.id, q));
      } catch {
        setFriends([]);
      } finally {
        setLoadingFriends(false);
      }
    },
    [api, group.id]
  );

  const loadInvites = useCallback(async () => {
    setLoadingInvites(true);
    try {
      setInvites(await api.getGroupInvitations(group.id));
    } catch {
      setInvites([]);
    } finally {
      setLoadingInvites(false);
    }
  }, [api, group.id]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadFriends(query);
    }, 250);
    return () => clearTimeout(t);
  }, [query, loadFriends]);

  const tokenUrl = (token: string) => `${window.location.origin}/invite/${token}`;

  const copyText = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ text: 'Invitation link copied' });
    } catch {
      toast({ tone: 'bad', text: 'Could not copy automatically. Copy the link shown.' });
    }
  };

  const openWhatsApp = (url: string, phoneVal?: string | null, inviteeName?: string | null) => {
    const cleanPhone = (phoneVal || '').replace(/[^0-9]/g, '');
    const greeting = inviteeName ? `Hi ${inviteeName}! ` : 'Hey! ';
    const msg = `${greeting}${profile.name} invited you to join "${group.name}" on FinMate to share expenses and split balances.\n\nJoin our group:\n${url}`;
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank', 'noopener');
  };

  const makeGroupLink = async () => {
    let url = groupLink;
    if (!url) {
      const ok = await run(async () => {
        url = await api.createInviteLink(group.id);
        setGroupLink(url);
      });
      if (!ok) return '';
    }
    return url;
  };

  const createTargetedGuestInvite = async () => {
    if (!guestName.trim() && !guestPhone.trim() && !guestEmail.trim()) {
      setGuestErr("Enter your friend's name, phone, or email.");
      return;
    }
    setGuestErr('');
    await run(async () => {
      const created = await api.inviteContacts(group.id, [
        {
          name: guestName.trim() || guestEmail.trim().split('@')[0] || guestPhone.trim(),
          phone: guestPhone.trim() || null,
          email: guestEmail.trim() || null,
        },
      ]);
      if (created.length > 0) {
        setCreatedInvite(created[0]);
        toast({ text: `Invite created for ${created[0].invitee_name || guestName.trim()}` });
      } else {
        toast({ text: 'This person is already a group member.' });
      }
      setGuestName('');
      setGuestPhone('');
      setGuestEmail('');
      await loadInvites();
    });
  };

  const inviteRegistered = async (friend: EligibleFriend) => {
    await run(
      async () => {
        await api.inviteContacts(group.id, [
          { name: friend.full_name, email: friend.email, phone: friend.phone || null },
        ]);
        setFriends((prev) => prev.filter((x) => x.id !== friend.id));
        await loadInvites();
      },
      { text: `Invitation sent to ${friend.full_name}` }
    );
  };

  const revoke = async (inv: GroupInvitation) => {
    const ok = await confirmDelete({
      title: 'Cancel invitation?',
      text: `Cancel the pending invitation for ${inv.invitee_name || inv.invitee_email || 'this friend'}?`,
      confirmButtonText: 'Cancel invite',
    });
    if (!ok) return;
    await run(
      async () => {
        await api.revokeInvitation(inv.id);
        await loadInvites();
        await loadFriends(query);
      },
      { text: 'Invitation cancelled' }
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label="Invitation options"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'guest', label: 'Guest / Link' },
          { value: 'friends', label: 'Friends' },
          { value: 'pending', label: `Pending (${invites.filter((i) => i.status === 'pending').length})` },
        ]}
      />

      {tab === 'guest' && (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl bg-surface p-4">
            <h3 className="text-heading">Invite by name (Guest access)</h3>
            <p className="mt-1 text-label text-muted">
              Send a private link. Your friend can view expenses and add bills without creating an account.
            </p>
            <div className="mt-3 flex flex-col gap-3">
              <TextField
                label="Friend's name"
                placeholder="Chhotu"
                value={guestName}
                error={guestErr}
                onChange={(e) => {
                  setGuestName(e.target.value);
                  setGuestErr('');
                }}
              />
              <div className="grid grid-cols-2 gap-3 max-[359px]:grid-cols-1">
                <TextField
                  label="Phone (optional)"
                  type="tel"
                  placeholder="+91..."
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                />
                <TextField
                  label="Email (optional)"
                  type="email"
                  placeholder="friend@email.com"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                />
              </div>
              <Button icon={UserPlus} full loading={busy} onClick={createTargetedGuestInvite}>
                Create guest invite link
              </Button>
            </div>
          </div>

          {createdInvite && (
            <div className="fm-enter rounded-xl border-2 border-accent bg-accent-soft p-4">
              <p className="text-body font-bold text-ink">
                Ready for {createdInvite.invitee_name || 'your friend'}
              </p>
              <p className="mt-1 break-all text-label text-muted">{tokenUrl(createdInvite.token)}</p>
              <div className="mt-3 flex gap-2">
                <Button
                  size="md"
                  icon={MessageSquare}
                  className="flex-1"
                  onClick={() =>
                    openWhatsApp(tokenUrl(createdInvite.token), createdInvite.invitee_phone, createdInvite.invitee_name)
                  }
                >
                  WhatsApp
                </Button>
                <Button
                  size="md"
                  variant="secondary"
                  icon={Copy}
                  className="flex-1"
                  onClick={() => copyText(tokenUrl(createdInvite.token))}
                >
                  Copy
                </Button>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-surface p-4">
            <h3 className="text-heading">Quick group share link</h3>
            <p className="mt-1 text-label text-muted">Share an open invite link for anyone joining {group.name}.</p>
            {groupLink && <p className="mt-2 break-all rounded-lg bg-bg px-3 py-2 text-label font-semibold">{groupLink}</p>}
            <div className="mt-3 flex gap-2">
              <Button
                size="md"
                variant="secondary"
                icon={Share2}
                className="flex-1"
                loading={busy}
                onClick={async () => {
                  const url = await makeGroupLink();
                  if (!url) return;
                  if (navigator.share) {
                    try {
                      await navigator.share({ title: `Join ${group.name} on FinMate`, url });
                    } catch {
                      return;
                    }
                  } else {
                    openWhatsApp(url);
                  }
                }}
              >
                Share
              </Button>
              <Button
                size="md"
                variant="quiet"
                icon={Copy}
                className="flex-1"
                onClick={async () => {
                  const url = await makeGroupLink();
                  if (url) await copyText(url);
                }}
              >
                Copy link
              </Button>
            </div>
          </div>
        </div>
      )}

      {tab === 'friends' && (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search size={18} className="pointer-events-none absolute left-3.5 top-3.5 text-muted" aria-hidden />
            <input
              type="search"
              aria-label="Search registered friends"
              placeholder="Search by name, email or phone"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-11 w-full rounded-lg border border-field bg-surface pl-10 pr-3 text-body outline-none focus:border-accent"
            />
          </div>
          {loadingFriends ? (
            <p className="py-4 text-center text-body text-muted">Looking up friends…</p>
          ) : friends.length ? (
            <div className="divide-y divide-line rounded-xl bg-surface">
              {friends.map((f, i) => (
                <div key={f.id} className="flex items-center gap-3 p-3">
                  <Avatar name={f.full_name} index={i} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body font-bold">{f.full_name}</p>
                    <p className="truncate text-label text-muted">{f.email || f.phone || ''}</p>
                  </div>
                  <Button size="md" loading={busy} onClick={() => inviteRegistered(f)}>
                    Invite
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Users}
              title="No friends found"
              body="Share an invitation link to invite someone."
              action="Use link instead"
              onAction={() => setTab('guest')}
            />
          )}
        </div>
      )}

      {tab === 'pending' && (
        <div className="flex flex-col gap-3">
          {loadingInvites ? (
            <p className="py-4 text-center text-body text-muted">Loading invitations…</p>
          ) : invites.length ? (
            <div className="flex flex-col gap-2.5">
              {invites.map((inv) => {
                const isPending = inv.status === 'pending';
                return (
                  <div key={inv.id} className="rounded-xl bg-surface p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-body font-bold">
                          {inv.invitee_name || inv.invitee_email || inv.invitee_phone || 'Invite link'}
                        </p>
                        <p className="text-label text-muted">
                          {inv.invitee_email || inv.invitee_phone || 'Shareable link'}
                          {inv.created_at ? ` • ${niceDate(inv.created_at)}` : ''}
                        </p>
                      </div>
                      <Badge tone={inv.status === 'accepted' ? 'good' : inv.status === 'pending' ? 'warn' : 'bad'}>
                        {inv.status}
                      </Badge>
                    </div>
                    {isPending && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="md"
                          variant="secondary"
                          icon={MessageSquare}
                          onClick={() => openWhatsApp(tokenUrl(inv.token), inv.invitee_phone, inv.invitee_name)}
                        >
                          WhatsApp
                        </Button>
                        <Button
                          size="md"
                          variant="quiet"
                          icon={Copy}
                          onClick={() => copyText(tokenUrl(inv.token))}
                        >
                          Copy
                        </Button>
                        <Button
                          size="md"
                          variant="dangerSoft"
                          icon={Trash2}
                          onClick={() => revoke(inv)}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={Clock}
              title="No invitations yet"
              body="Invite friends or send a WhatsApp link to get started."
              action="Create invite"
              onAction={() => setTab('guest')}
            />
          )}
        </div>
      )}

      <div className="pt-1">
        <Button variant="quiet" full onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}

export function InviteSheet({ group, open, onClose }: { group: Group; open: boolean; onClose: () => void }) {
  const keyed = useKeyed(open);
  return (
    <Sheet open={open} onClose={onClose} title={`Invite to ${group.name}`}>
      {open && <InviteBody key={`${group.id}-${keyed}`} group={group} onClose={onClose} />}
    </Sheet>
  );
}

function NewGroupForm({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (groupId: string) => void;
}) {
  const store = useStore();
  const { busy, run } = useSave();
  const toast = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [friendName, setFriendName] = useState('');
  const [friendPhone, setFriendPhone] = useState('');
  const [friendEmail, setFriendEmail] = useState('');
  const [reqApprovals, setReqApprovals] = useState('1');
  const [defaultSplit, setDefaultSplit] = useState<SplitMethod>('equal');
  const [contacts, setContacts] = useState<Array<{ name: string; email?: string | null; phone?: string | null }>>([]);
  const [type, setType] = useState('Friends');
  const [error, setError] = useState('');

  const addFriend = () => {
    const cleanName = friendName.trim();
    const cleanEmail = friendEmail.trim();
    const cleanPhone = friendPhone.trim();
    if (!cleanName && !cleanEmail && !cleanPhone) return;
    setContacts((prev) => [
      ...prev,
      {
        name: cleanName || cleanEmail.split('@')[0] || cleanPhone,
        email: cleanEmail || null,
        phone: cleanPhone || null,
      },
    ]);
    setFriendName('');
    setFriendPhone('');
    setFriendEmail('');
  };

  const importContacts = async () => {
    if ('contacts' in navigator && 'ContactsManager' in window) {
      try {
        const nav = navigator as unknown as {
          contacts: { select: (p: string[], o: { multiple: boolean }) => Promise<Array<{ name?: string[]; email?: string[]; tel?: string[] }>> };
        };
        const selected = await nav.contacts.select(['name', 'email', 'tel'], { multiple: true });
        if (selected?.length) {
          const imported = selected
            .map((c) => ({
              name: c.name?.[0] || c.email?.[0] || c.tel?.[0] || '',
              email: c.email?.[0] || null,
              phone: c.tel?.[0] || null,
            }))
            .filter((c) => c.name);
          setContacts((prev) => [...prev, ...imported]);
          toast({ text: `Imported ${imported.length} contact(s)` });
        }
      } catch {
        toast({ text: 'Contact picker cancelled.' });
      }
    } else {
      toast({ text: "Enter your friend's name below." });
    }
  };

  const submit = async () => {
    if (!name.trim()) return setError('Give the group a name.');
    const finalContacts = [...contacts];
    if (friendName.trim() || friendEmail.trim() || friendPhone.trim()) {
      finalContacts.push({
        name: friendName.trim() || friendEmail.trim().split('@')[0] || friendPhone.trim(),
        email: friendEmail.trim() || null,
        phone: friendPhone.trim() || null,
      });
    }
    let id = '';
    if (
      await run(
        async () => {
          id = await store.createGroup({
            name: name.trim(),
            type,
            description: description.trim() || undefined,
            requiredApprovals: Number(reqApprovals),
            defaultSplit,
            friends: finalContacts.map((c) => c.name),
            contacts: finalContacts,
          });
        },
        { text: 'Group created' }
      )
    ) {
      if (onCreated) {
        onCreated(id);
      } else {
        onClose();
        go(`group/${id}`);
      }
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={busy}
      title="New group"
      footer={
        <Button full loading={busy} onClick={submit}>
          {busy ? 'Saving' : 'Create group'}
        </Button>
      }
    >
      <TextField
        label="Group name"
        placeholder="Goa trip"
        value={name}
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError('');
        }}
      />
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-label">Add friends (optional)</span>
          <Button type="button" size="md" variant="quiet" icon={Smartphone} onClick={importContacts}>
            Phone contacts
          </Button>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <TextField
                label="Friend's name"
                placeholder="Friend's name"
                value={friendName}
                onChange={(e) => setFriendName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addFriend();
                  }
                }}
              />
            </div>
            <Button type="button" variant="quiet" icon={Plus} onClick={addFriend}>
              Add
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2 max-[359px]:grid-cols-1">
            <TextField
              label="Phone (optional)"
              placeholder="Phone (optional)"
              type="tel"
              value={friendPhone}
              onChange={(e) => setFriendPhone(e.target.value)}
            />
            <TextField
              label="Email (optional)"
              placeholder="Email (optional)"
              type="email"
              value={friendEmail}
              onChange={(e) => setFriendEmail(e.target.value)}
            />
          </div>
        </div>
        {!!contacts.length && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {contacts.map((c, idx) => (
              <li
                key={`${c.name}-${idx}`}
                className="fm-enter flex items-center gap-1 rounded-full bg-surface pl-3.5 pr-1 text-body font-semibold"
              >
                <Check size={14} className="text-accent" aria-hidden />
                <span>{c.name}</span>
                <IconButton
                  icon={X}
                  label={`Remove ${c.name}`}
                  onClick={() => setContacts((prev) => prev.filter((_, i) => i !== idx))}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <MoreDetails summary={`Type: ${type}`}>
        <div className="flex flex-wrap gap-2">
          {['Friends', 'Trip', 'Roommates', 'Family', 'Office', 'Other'].map((t) => (
            <Chip key={t} selected={t === type} onClick={() => setType(t)}>
              {t}
            </Chip>
          ))}
        </div>
        <TextAreaField
          label="Group description note (optional)"
          placeholder="Shared rent, food rules, or trip notes"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <SelectField
          label="Default split nature"
          value={defaultSplit}
          onValue={(v) => setDefaultSplit(v as SplitMethod)}
          options={[
            { value: 'equal', label: 'Equal — Split evenly (default)' },
            { value: 'percent', label: 'Percentage (%) — Custom % per member' },
            { value: 'exact', label: 'Exact amount (₹) — Specific amounts' },
            { value: 'parts', label: 'Parts / Shares — Proportional weights' },
          ]}
        />
        <SelectField
          label="Approvals needed to confirm a bill"
          value={reqApprovals}
          onValue={setReqApprovals}
          options={[
            { value: '1', label: 'Any 1 group member (default)', note: 'Stays pending until 1 other member approves' },
            { value: '2', label: '2 group members', note: 'Needs 2 member approvals' },
            { value: '3', label: '3 group members', note: 'Needs 3 member approvals' },
            { value: '0', label: 'No approval needed (instant)', note: 'Updates balances immediately' },
          ]}
        />
      </MoreDetails>
    </Sheet>
  );
}

export const NewGroupSheet = (p: { open: boolean; onClose: () => void; onCreated?: (groupId: string) => void }) => (
  <NewGroupForm key={useKeyed(p.open)} {...p} />
);
