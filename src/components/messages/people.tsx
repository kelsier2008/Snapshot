/* Starting chats, building groups, and running a group (name, picture, invites, members, roles). */
import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { useNavigate } from 'react-router-dom'
import { Check, Copy, Crown, ImagePlus, LogOut, RefreshCw, Search, Shield, Trash2, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { Avatar, Button, ConfirmModal, Modal, Segmented, Toggle, useToast } from '../ui'
import { avatarUrl } from '../../lib/api'
import { errorMessage } from '../../lib/supabase'
import {
  createGroup, findPerson, groupInviteUrl, inviteToGroup, leaveConversation, myContacts, personName, removeMember, renameGroup,
  resetGroupInvite, setGroupPicture, setMemberRole, setMuted, startDirect, clearHistory, setDailyQuestion,
  type Conversation, type Member, type PersonLite,
} from '../../lib/messages'
import { MediaImage } from './parts'
import { profilePath, sendFriendRequest } from '../../lib/friends'

function PersonRow({ p, right, onClick }: { p: PersonLite; right?: React.ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={clsx('flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left', onClick && 'hover:bg-paper-2')}>
      <Avatar url={avatarUrl(p.avatar_path)} name={personName(p)} size={36} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{personName(p)}</span>
        <span className="block truncate text-xs text-ink-3">@{p.username}</span>
      </span>
      {right}
    </Tag>
  )
}

/** Exact-username lookup — there is deliberately no browsing of other people. */
function FindByUsername({ onFound, exclude = [] }: { onFound: (p: PersonLite) => void; exclude?: string[] }) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [miss, setMiss] = useState(false)
  const toast = useToast()
  return (
    <form className="flex gap-2" onSubmit={async (e) => {
      e.preventDefault()
      if (!q.trim()) return
      setBusy(true); setMiss(false)
      try {
        const p = await findPerson(q)
        if (!p) setMiss(true)
        else if (exclude.includes(p.id)) toast('info', `${personName(p)} is already here`)
        else { onFound(p); setQ('') }
      } catch (err) { toast('error', errorMessage(err)) } finally { setBusy(false) }
    }}>
      <div className="relative flex-1">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3">@</span>
        <input className="field !pl-7" value={q} onChange={(e) => { setQ(e.target.value); setMiss(false) }} placeholder="exact username" aria-label="Username" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        {miss && <p className="mt-1 text-xs text-ink-3">No one with that username — or they’ve chosen not to be found.</p>}
      </div>
      <Button type="submit" variant="ink" loading={busy}><Search className="h-4 w-4" /> Find</Button>
    </form>
  )
}

export function NewChatModal({ open, onClose, startMode = 'person' }: { open: boolean; onClose: () => void; startMode?: 'person' | 'group' }) {
  const navigate = useNavigate()
  const toast = useToast()
  const [mode, setMode] = useState<'person' | 'group'>(startMode)
  const [contacts, setContacts] = useState<PersonLite[]>([])
  const [title, setTitle] = useState('')
  const [picked, setPicked] = useState<PersonLite[]>([])
  const [busy, setBusy] = useState(false)
  // someone who doesn't take messages from you (yet): offer a friend request instead
  const [refusal, setRefusal] = useState<{ p: PersonLite; message: string; friendsOnly: boolean } | null>(null)
  useEffect(() => {
    if (!open) { setTitle(''); setPicked([]); setRefusal(null); return }
    setMode(startMode)
    myContacts().then(setContacts).catch(() => {})
  }, [open, startMode])

  const chatWith = async (p: PersonLite) => {
    setBusy(true); setRefusal(null)
    try { const id = await startDirect(p.id); onClose(); navigate(`/messages/${id}`) } catch (e) {
      const message = errorMessage(e)
      if (/friend|accepting/i.test(message)) setRefusal({ p, message, friendsOnly: /friend/i.test(message) })
      else toast('error', message)
    } finally { setBusy(false) }
  }
  const toggle = (p: PersonLite) => setPicked((x) => (x.some((y) => y.id === p.id) ? x.filter((y) => y.id !== p.id) : [...x, p].slice(0, 49)))
  const create = async () => {
    setBusy(true)
    try {
      const id = await createGroup(title.trim(), picked.map((p) => p.id))
      toast('success', picked.length ? `Group created — ${picked.length} invitation${picked.length > 1 ? 's' : ''} sent` : 'Group created')
      onClose(); navigate(`/messages/${id}`)
    } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title={mode === 'person' ? 'New conversation' : 'New group'}>
      <Segmented value={mode} onChange={setMode} className="mb-4" options={[{ value: 'person', label: 'One-to-one' }, { value: 'group', label: 'Group' }]} />
      {mode === 'person' ? (
        <div className="space-y-4">
          <FindByUsername onFound={chatWith} />
          {refusal && (
            <div className="rounded-2xl border border-line bg-paper-2 p-4" role="status" data-testid="chat-refusal">
              <p className="text-sm text-ink-2">{refusal.message}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {refusal.friendsOnly && (
                  <Button size="sm" variant="primary" loading={busy} onClick={async () => {
                    setBusy(true)
                    try { await sendFriendRequest(refusal.p.id); toast('success', `Friend request sent to ${personName(refusal.p)}`); setRefusal(null) } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false) }
                  }}><UserPlus className="h-4 w-4" /> Add friend</Button>
                )}
                <Button size="sm" variant="outline" onClick={() => { onClose(); navigate(profilePath(refusal.p)) }}>View profile</Button>
              </div>
            </div>
          )}
          {contacts.length > 0 && (
            <div>
              <p className="label-mono mb-1">Friends &amp; people you know</p>
              <div className="max-h-72 overflow-y-auto scroll-thin">{contacts.map((p) => <PersonRow key={p.id} p={p} onClick={() => !busy && chatWith(p)} />)}</div>
            </div>
          )}
          <p className="text-xs text-ink-3">Most people only take messages from friends — if so, you’ll be offered to send a friend request. Find more people on the <button type="button" className="underline" onClick={() => { onClose(); navigate('/friends/find') }}>Friends</button> page.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="block">
            <span className="label-mono">Group name</span>
            <input className="field mt-1" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="The Saturday crew" />
          </label>
          <div>
            <p className="label-mono mb-1">Invite people</p>
            <FindByUsername onFound={(p) => setPicked((x) => (x.some((y) => y.id === p.id) ? x : [...x, p]))} exclude={picked.map((p) => p.id)} />
            {picked.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {picked.map((p) => (
                  <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-paper-2 py-0.5 pl-1 pr-2 text-sm">
                    <Avatar url={avatarUrl(p.avatar_path)} name={personName(p)} size={20} />{personName(p)}
                    <button type="button" onClick={() => toggle(p)} aria-label={`Remove ${personName(p)}`}><X className="h-3.5 w-3.5" /></button>
                  </span>
                ))}
              </div>
            )}
          </div>
          {contacts.length > 0 && (
            <div className="max-h-56 overflow-y-auto scroll-thin">
              {contacts.map((p) => {
                const on = picked.some((x) => x.id === p.id)
                return <PersonRow key={p.id} p={p} onClick={() => toggle(p)} right={<span className={clsx('grid h-6 w-6 place-items-center rounded-full border', on ? 'border-ink bg-ink text-paper' : 'border-line')}>{on && <Check className="h-3.5 w-3.5" />}</span>} />
              })}
            </div>
          )}
          <p className="text-xs text-ink-3">People you add get an invitation; they join only if they accept. You can also share an invite link later.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={create}><Users className="h-4 w-4" /> Create group</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function GroupSettingsModal({ open, onClose, conv, members, me, muted, onChanged }: {
  open: boolean; onClose: () => void; conv: Conversation; members: Member[]; me: string; muted: boolean; onChanged: () => void
}) {
  const toast = useToast()
  const navigate = useNavigate()
  const my = members.find((m) => m.user_id === me)
  const isOwner = my?.role === 'owner'
  const isAdmin = isOwner || my?.role === 'admin'
  const [title, setTitle] = useState(conv.title ?? '')
  const [code, setCode] = useState(conv.invite_code)
  const [confirm, setConfirm] = useState<null | { kind: 'remove'; m: Member } | { kind: 'leave' } | { kind: 'clear' } | { kind: 'reset' }>(null)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { setTitle(conv.title ?? ''); setCode(conv.invite_code) }, [conv.title, conv.invite_code, open])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    try { await fn(); if (ok) toast('success', ok); onChanged() } catch (e) { toast('error', errorMessage(e)) } finally { setBusy(false); setConfirm(null) }
  }
  const active = members.filter((m) => m.status === 'active')
  const invited = members.filter((m) => m.status === 'invited')
  const canRemove = (m: Member) => m.user_id !== me && (isOwner || (isAdmin && m.role === 'member'))

  return (
    <Modal open={open} onClose={onClose} title="Group settings" wide>
      <div className="grid gap-6 sm:grid-cols-[160px_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-2">
          {conv.avatar_path ? <MediaImage path={conv.avatar_path} alt="Group picture" className="h-32 w-32 rounded-full" /> : <div className="grid h-32 w-32 place-items-center rounded-full bg-butter font-display text-4xl">{(conv.title ?? '?').slice(0, 1)}</div>}
          {isAdmin && (
            <>
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(() => setGroupPicture(conv.id, f, conv.avatar_path), 'Group picture updated') }} />
              <Button size="sm" variant="outline" onClick={() => file.current?.click()} loading={busy}><ImagePlus className="h-4 w-4" /> Change picture</Button>
              {conv.avatar_path && <button type="button" className="text-xs text-ink-3 underline" onClick={() => run(() => setGroupPicture(conv.id, null, conv.avatar_path), 'Picture removed')}>Remove picture</button>}
            </>
          )}
          <p className="text-center text-xs text-ink-3">Only members can see the group picture.</p>
        </div>
        <div className="min-w-0 space-y-5">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => renameGroup(conv.id, title.trim()), 'Group renamed') }}>
            <input className="field" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} disabled={!isAdmin} aria-label="Group name" />
            {isAdmin && <Button type="submit" variant="ink" disabled={!title.trim() || title.trim() === conv.title}>Save</Button>}
          </form>

          {isAdmin && (
            <div>
              <p className="label-mono mb-1">Invite link</p>
              {code ? (
                <div className="flex gap-2">
                  <input className="field font-mono text-xs" readOnly value={groupInviteUrl(code)} aria-label="Invite link" onFocus={(e) => e.target.select()} />
                  <Button variant="outline" size="icon" aria-label="Copy invite link" onClick={async () => { await navigator.clipboard?.writeText(groupInviteUrl(code)).catch(() => {}); toast('success', 'Invite link copied') }}><Copy className="h-4 w-4" /></Button>
                  <Button variant="outline" size="icon" aria-label="Reset invite link" onClick={() => setConfirm({ kind: 'reset' })}><RefreshCw className="h-4 w-4" /></Button>
                </div>
              ) : (
                <Button variant="outline" size="sm" onClick={() => run(async () => setCode(await resetGroupInvite(conv.id)), 'Invite link created')}>Create invite link</Button>
              )}
              <p className="mt-1 text-xs text-ink-3">Anyone with the link can join. Reset it to stop old links working.</p>
            </div>
          )}

          <div>
            <p className="label-mono mb-1">Invite someone</p>
            <FindByUsername exclude={members.map((m) => m.user_id)} onFound={(p) => run(() => inviteToGroup(conv.id, p.id), `Invitation sent to ${personName(p)}`)} />
          </div>

          <div>
            <p className="label-mono mb-1">Members · {active.length}</p>
            <ul className="divide-y divide-line/60">
              {active.map((m) => (
                <li key={m.user_id}>
                  <PersonRow p={m.profile ?? { id: m.user_id, username: 'member', display_name: null, avatar_path: null }} right={
                    <span className="flex items-center gap-1">
                      {m.role === 'owner' && <span className="inline-flex items-center gap-1 rounded-full bg-butter/60 px-2 py-0.5 text-xs"><Crown className="h-3 w-3" /> Owner</span>}
                      {m.role === 'admin' && <span className="inline-flex items-center gap-1 rounded-full bg-sky/50 px-2 py-0.5 text-xs"><Shield className="h-3 w-3" /> Admin</span>}
                      {isOwner && m.user_id !== me && (
                        <Button size="sm" variant="ghost" onClick={() => run(() => setMemberRole(conv.id, m.user_id, m.role === 'admin' ? 'member' : 'admin'), 'Role updated')}>
                          {m.role === 'admin' ? 'Remove admin' : 'Make admin'}
                        </Button>
                      )}
                      {canRemove(m) && <Button size="icon" variant="ghost" aria-label={`Remove ${personName(m.profile)}`} onClick={() => setConfirm({ kind: 'remove', m })}><UserMinus className="h-4 w-4" /></Button>}
                    </span>
                  } />
                </li>
              ))}
            </ul>
            {invited.length > 0 && (
              <>
                <p className="label-mono mb-1 mt-3">Invited · waiting to accept</p>
                <ul>
                  {invited.map((m) => (
                    <li key={m.user_id}>
                      <PersonRow p={m.profile ?? { id: m.user_id, username: 'invitee', display_name: null, avatar_path: null }} right={
                        canRemove(m) ? <Button size="sm" variant="ghost" onClick={() => run(() => removeMember(conv.id, m.user_id), 'Invitation withdrawn')}>Withdraw</Button> : <UserPlus className="h-4 w-4 text-ink-3" />
                      } />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="space-y-3 border-t border-line pt-4">
            <Toggle checked={muted} onChange={(v) => run(() => setMuted(conv.id, v), v ? 'Muted — no notifications from this group' : 'Unmuted')} label="Mute notifications" hint="Messages still arrive; you just won’t be notified." />
            <Toggle checked={conv.daily_question} onChange={(v) => run(() => setDailyQuestion(conv.id, v))} label="Daily question" hint="One gentle prompt a day for everyone here. Answering is optional." />
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={() => setConfirm({ kind: 'clear' })}><Trash2 className="h-4 w-4" /> Clear my history</Button>
              <Button variant="danger" size="sm" onClick={() => setConfirm({ kind: 'leave' })}><LogOut className="h-4 w-4" /> Leave group</Button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal open={confirm?.kind === 'remove'} onClose={() => setConfirm(null)} loading={busy}
        title="Remove from group?" confirmLabel="Remove"
        body={confirm?.kind === 'remove' ? <>{personName(confirm.m.profile)} will no longer see this group or its memory wall.</> : null}
        onConfirm={() => confirm?.kind === 'remove' && run(() => removeMember(conv.id, confirm.m.user_id), 'Removed from the group')} />
      <ConfirmModal open={confirm?.kind === 'reset'} onClose={() => setConfirm(null)} loading={busy} title="Reset the invite link?" confirmLabel="Reset" danger={false}
        body="The current link stops working straight away. Share the new one with anyone you still want to invite."
        onConfirm={() => run(async () => setCode(await resetGroupInvite(conv.id)), 'New invite link ready')} />
      <ConfirmModal open={confirm?.kind === 'clear'} onClose={() => setConfirm(null)} loading={busy} title="Clear your history?" confirmLabel="Clear"
        body="Messages so far disappear for you only. Everyone else keeps theirs."
        onConfirm={() => run(() => clearHistory(conv.id), 'History cleared for you')} />
      <ConfirmModal open={confirm?.kind === 'leave'} onClose={() => setConfirm(null)} loading={busy} title="Leave this group?" confirmLabel="Leave"
        body={isOwner ? 'You own this group. Ownership passes to an admin (or the longest-standing member). If you are the last one here, the group and its memories are deleted.' : 'You will stop receiving messages and lose access to the memory wall.'}
        onConfirm={() => run(async () => { await leaveConversation(conv.id); onClose(); navigate('/messages') }, 'You left the group')} />
    </Modal>
  )
}
