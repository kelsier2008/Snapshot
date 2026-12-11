import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, LogOut, Trash2, Link2, HardDrive, ShieldCheck, Bell, Heart, Copy } from 'lucide-react'
import { Avatar, Button, ButtonLink, ConfirmModal, Modal, PageHeader, Segmented, Toggle, timeAgo, useToast } from '../components/ui'
import { avatarUrl, deleteAccount, deleteUnusedPhotos, storageStats, uploadAvatar } from '../lib/api'
import { forgetEmail } from '../lib/remember'
import {
  DEFAULT_PREFS, deleteOrphanMessageMedia, getNotificationPrefs, saveNotificationPrefs,
  type NotificationPrefs,
} from '../lib/messages'
import {
  DEFAULT_PRIVACY, formatSnapId, getPrivacy, myBlocked, nameOf, profilePath, savePrivacy, unblockUser,
  type BlockedPerson, type PrivacySettings,
} from '../lib/friends'
import { supabase, errorMessage } from '../lib/supabase'
import { useAuth, displayName } from '../lib/auth'

function Card({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-3xl bg-card p-6 shadow-print sm:p-8">
      <h2 className="mb-5 flex items-center gap-2 font-display text-xl font-semibold">{icon}{title}</h2>
      {children}
    </section>
  )
}

const PREF_ROWS: { key: keyof NotificationPrefs; label: string; hint: string }[] = [
  { key: 'messages', label: 'New messages', hint: 'Chatter in one conversation collapses into a single notification.' },
  { key: 'photo_replies', label: 'Photo replies', hint: 'Someone answers your message with a photo.' },
  { key: 'letters', label: 'Letters', hint: 'A sealed letter arrives for you.' },
  { key: 'capsules', label: 'Time capsules', hint: 'Told once, when a capsule unlocks.' },
  { key: 'group_invites', label: 'Group invitations', hint: 'Someone invites you to a group.' },
  { key: 'memories', label: 'Memory wall', hint: 'Photos added to or pinned on a shared wall.' },
  { key: 'friend_requests', label: 'Friend requests', hint: 'Someone would like to be your friend.' },
  { key: 'friend_accepted', label: 'Accepted requests', hint: 'Someone said yes to your friend request.' },
  { key: 'invite_joins', label: 'Invitation link', hint: 'Someone used your invitation link to send you a request.' },
  { key: 'room_invites', label: 'Shared booth invitations', hint: 'A friend invites you into a shared booth.' },
]

/** Notifications from the Message Booth and Friends. */
function MessagingSettings() {
  const toast = useToast()
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null)
  useEffect(() => {
    getNotificationPrefs().then(setPrefs).catch(() => setPrefs(DEFAULT_PREFS))
  }, [])
  const update = async (patch: Partial<NotificationPrefs>) => {
    if (!prefs) return
    const next = { ...prefs, ...patch }
    setPrefs(next)
    try { await saveNotificationPrefs(next) } catch (e) { setPrefs(prefs); toast('error', errorMessage(e)) }
  }
  return (
    <Card title="Messages & notifications" icon={<Bell className="h-5 w-5" />}>
      <div id="notifications" className="scroll-mt-24 space-y-3">
        <p className="label-mono">Notify me about</p>
        {prefs && PREF_ROWS.map((r) => <Toggle key={r.key} checked={prefs[r.key]} onChange={(v) => update({ [r.key]: v })} label={r.label} hint={r.hint} />)}
        <p className="pt-1 text-xs text-ink-3">You can also mute a single conversation from its menu. Photo streaks never send reminders. Removing a friend never sends a notification.</p>
      </div>
    </Card>
  )
}

function Choice<T extends string>({ label, hint, value, options, onChange }: { label: string; hint: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="py-2" role="group" aria-label={label}>
      <p className="text-[15px] font-medium">{label}</p>
      <p className="mb-2 text-sm text-ink-3">{hint}</p>
      <Segmented value={value} onChange={onChange} options={options} />
    </div>
  )
}

/** Who can find, message and see you; and who you've blocked. Everything starts private. */
function FriendsPrivacySettings({ snapId, handle }: { snapId: string; handle: { username: string | null; snap_id: string } }) {
  const toast = useToast()
  const [p, setP] = useState<PrivacySettings | null>(null)
  const [blocked, setBlocked] = useState<BlockedPerson[] | null>(null)
  useEffect(() => {
    getPrivacy().then(setP).catch(() => setP(DEFAULT_PRIVACY))
    myBlocked().then(setBlocked).catch(() => setBlocked([]))
  }, [])
  const update = async (patch: Partial<PrivacySettings>) => {
    if (!p) return
    const prev = p
    setP({ ...p, ...patch })
    try { await savePrivacy(patch); toast('success', 'Saved') } catch (e) { setP(prev); toast('error', errorMessage(e)) }
  }
  return (
    <Card title="Friends & privacy" icon={<Heart className="h-5 w-5 text-red" />}>
      <div id="privacy" className="scroll-mt-24">
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-paper-2 px-4 py-3">
          <span className="label-mono">Your SNAPROOM ID</span>
          <span className="font-mono font-bold tracking-wider" data-testid="settings-snap-id">{formatSnapId(snapId)}</span>
          <button type="button" className="rounded-full p-1.5 text-ink-3 hover:bg-ink/5" aria-label="Copy SNAPROOM ID"
            onClick={async () => { try { await navigator.clipboard.writeText(snapId); toast('success', 'SNAPROOM ID copied') } catch { toast('info', snapId) } }}><Copy className="h-4 w-4" /></button>
          <ButtonLink to={profilePath(handle)} variant="outline" size="sm" className="ml-auto">View my profile</ButtonLink>
        </div>
        {p && (
          <div className="divide-y divide-line">
            <Choice label="Who can find me in search" value={p.discoverability} onChange={(v) => update({ discoverability: v })}
              hint={p.discoverability === 'everyone' ? 'Anyone signed in can find you by name, username or ID, and you may appear in friend suggestions.'
                : p.discoverability === 'username' ? 'Only people who type your exact username or SNAPROOM ID can find you.'
                  : 'You don’t appear in search. People can still use your invitation link, and people you already know still see you.'}
              options={[{ value: 'everyone', label: 'Everyone' }, { value: 'username', label: 'Exact username or ID' }, { value: 'nobody', label: 'Nobody' }]} />
            <Choice label="Who can message me" value={p.messaging_permission} onChange={(v) => update({ messaging_permission: v })}
              hint="Who can start a new conversation with you or add you to a group. Chats you already have carry on — block someone to stop them."
              options={[{ value: 'everyone', label: 'Everyone' }, { value: 'friends', label: 'Friends only' }, { value: 'nobody', label: 'Nobody' }]} />
            <Choice label="Who sees when I’m online" value={p.online_status_visibility} onChange={(v) => update({ online_status_visibility: v })}
              hint="Your online dot and “last seen” time."
              options={[{ value: 'contacts', label: 'Friends & people I chat with' }, { value: 'friends', label: 'Friends only' }, { value: 'nobody', label: 'Nobody' }]} />
            <div className="pt-2">
              <Toggle checked={p.activity_visibility === 'friends'} onChange={(v) => update({ activity_visibility: v ? 'friends' : 'nobody' })}
                label="Share my activity with friends" hint="New strips, published templates, creations on your profile and new shared booths. Never photos, chats or private projects." />
            </div>
          </div>
        )}
        <div className="mt-5 border-t border-line pt-5">
          <p className="label-mono mb-2">Blocked people</p>
          {blocked === null ? null : blocked.length === 0 ? <p className="text-sm text-ink-3">You haven’t blocked anyone.</p> : (
            <ul className="space-y-1">
              {blocked.map((b) => (
                <li key={b.id} className="flex items-center gap-3 rounded-xl px-2 py-2" data-testid="blocked-row">
                  <Avatar url={avatarUrl(b.avatar_path)} name={nameOf(b)} size={32} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{nameOf(b)}</span><span className="block text-xs text-ink-3">@{b.username} · blocked {timeAgo(b.blocked_at)}</span></span>
                  <Button size="sm" variant="outline" onClick={async () => {
                    try { await unblockUser(b.id); setBlocked((l) => l?.filter((x) => x.id !== b.id) ?? null); toast('success', `${nameOf(b)} is unblocked`) } catch (e) { toast('error', errorMessage(e)) }
                  }}>Unblock</Button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-ink-3">Blocked people can’t find you, see your profile, send you requests or message you one-to-one. They aren’t told.</p>
        </div>
      </div>
    </Card>
  )
}

export function SettingsPage() {
  const { user, profile, refreshProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [bio, setBio] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [pw, setPw] = useState({ next: '', confirm: '' })
  const [pwBusy, setPwBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)
  const [stats, setStats] = useState<Awaited<ReturnType<typeof storageStats>> | null>(null)
  const [cleanOpen, setCleanOpen] = useState(false)
  const [cleanBusy, setCleanBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteText, setDeleteText] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)

  useEffect(() => {
    if (profile) { setName(profile.display_name); setUsername(profile.username ?? ''); setBio(profile.bio ?? '') }
  }, [profile])
  useEffect(() => { setEmail(user?.email ?? '') }, [user?.email])
  useEffect(() => { storageStats().then(setStats).catch(() => {}) }, [])

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault()
    const u = username.trim().toLowerCase()
    if (!/^[a-z0-9_.]{3,24}$/.test(u)) return toast('error', 'Usernames are 3–24 characters: letters, numbers, dots and underscores.')
    setSaving(true)
    const { error } = await supabase.from('profiles').update({ display_name: name.trim().slice(0, 50), username: u, bio: bio.trim().slice(0, 200) }).eq('id', user!.id)
    setSaving(false)
    if (error?.code === '23505') return toast('error', 'That username is taken.')
    if (error) return toast('error', errorMessage(error))
    await refreshProfile()
    toast('success', 'Profile saved')
  }

  const changePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.next.length < 8) return toast('error', 'Use at least 8 characters.')
    if (pw.next !== pw.confirm) return toast('error', 'The passwords don’t match.')
    setPwBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw.next })
    setPwBusy(false)
    if (error) return toast('error', errorMessage(error))
    setPw({ next: '', confirm: '' })
    toast('success', 'Password changed')
  }

  const changeEmail = async (e: FormEvent) => {
    e.preventDefault()
    if (email.trim() === user?.email) return
    setEmailBusy(true)
    const { error } = await supabase.auth.updateUser({ email: email.trim() }, { emailRedirectTo: `${window.location.origin}/settings` })
    setEmailBusy(false)
    if (error) return toast('error', errorMessage(error))
    toast('success', 'Check both inboxes to confirm the change.')
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Settings" title="Your account" />
      <div className="space-y-6">
        <Card title="Profile">
          <div className="mb-6 flex items-center gap-5">
            <Avatar url={avatarUrl(profile?.avatar_path)} name={displayName(profile)} size={80} />
            <div>
              <Button variant="outline" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}><Camera className="h-4 w-4" /> Change picture</Button>
              <p className="mt-2 text-xs text-ink-3">JPEG, PNG or WebP. Your picture, name, username and bio appear on your profile card to people who can see it (see Friends &amp; privacy).</p>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ''
                if (!f) return
                setUploading(true)
                try { await uploadAvatar(f); await refreshProfile(); toast('success', 'Picture updated') } catch (err) { toast('error', errorMessage(err)) } finally { setUploading(false) }
              }} />
            </div>
          </div>
          <form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="mb-1.5 block text-sm font-medium">Display name</span>
              <input className="field" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium">Username</span>
              <input className="field" value={username} maxLength={24} onChange={(e) => setUsername(e.target.value.toLowerCase())} /></label>
            <label className="block sm:col-span-2"><span className="mb-1.5 block text-sm font-medium">Bio</span>
              <textarea className="field min-h-20" value={bio} maxLength={200} onChange={(e) => setBio(e.target.value)} /></label>
            <div className="sm:col-span-2"><Button type="submit" variant="ink" loading={saving}>Save profile</Button></div>
          </form>
        </Card>

        <Card title="Sign-in">
          <form onSubmit={changeEmail} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block flex-1"><span className="mb-1.5 block text-sm font-medium">Email</span>
              <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <Button type="submit" variant="outline" loading={emailBusy} disabled={email.trim() === user?.email}>Change email</Button>
          </form>
          <form onSubmit={changePassword} className="mt-6 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="block"><span className="mb-1.5 block text-sm font-medium">New password</span>
              <input className="field" type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium">Confirm</span>
              <input className="field" type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></label>
            <Button type="submit" variant="outline" loading={pwBusy} disabled={!pw.next}>Change password</Button>
          </form>
          <div className="mt-6 border-t border-line pt-5">
            <Button variant="ghost" onClick={async () => { await signOut(); navigate('/') }}><LogOut className="h-4 w-4" /> Log out</Button>
          </div>
        </Card>

        {profile && <FriendsPrivacySettings snapId={profile.snap_id} handle={profile} />}

        <MessagingSettings />

        <Card title="Privacy" icon={<ShieldCheck className="h-5 w-5 text-sage" />}>
          <ul className="space-y-2 text-[15px] text-ink-2">
            <li>• Your photos, creations and templates are private. Only you can see them.</li>
            <li>• Camera shots stay on your device until you choose to save them.</li>
            <li>• Share links never expose storage addresses, and you can turn them off at any time.</li>
            <li>• Shared booth photos are visible only to members of that room.</li>
            <li>• Messages, voice notes and memory walls are visible only to the people in that conversation.</li>
            <li>• Your email is never shown to anyone. Only creations you pin to your profile are visible on it.</li>
          </ul>
          <div className="mt-5"><ButtonLink to="/gallery?tab=links" variant="outline" size="sm"><Link2 className="h-4 w-4" /> Manage share links{stats ? ` (${stats.links} active)` : ''}</ButtonLink></div>
        </Card>

        <Card title="Storage" icon={<HardDrive className="h-5 w-5" />}>
          {stats && (
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {([['Creations', stats.projects], ['Photos', stats.photos], ['Templates', stats.templates], ['Live links', stats.links]] as const).map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-paper-2 p-3 text-center"><dd className="font-display text-2xl font-semibold">{v}</dd><dt className="label-mono">{k}</dt></div>
              ))}
            </dl>
          )}
          <Button className="mt-5" variant="outline" size="sm" onClick={() => setCleanOpen(true)}>Remove unused photos</Button>
        </Card>

        <section className="rounded-3xl border border-red/30 p-6 sm:p-8">
          <h2 className="font-display text-xl font-semibold text-red-deep">Delete account</h2>
          <p className="mt-2 text-[15px] text-ink-2">Permanently deletes your profile, photos, creations, templates, published community templates, rooms you own, share links, and every message, voice note and photo you sent in the Message Booth. This cannot be undone.</p>
          <Button className="mt-5" variant="danger" onClick={() => setDeleteOpen(true)}><Trash2 className="h-4 w-4" /> Delete my account</Button>
        </section>
      </div>

      <ConfirmModal open={cleanOpen} onClose={() => setCleanOpen(false)} loading={cleanBusy} title="Remove unused photos?" confirmLabel="Remove"
        body="Deletes saved photos that are not part of any creation or template background, and chat uploads that no message or memory uses any more."
        onConfirm={async () => {
          setCleanBusy(true)
          try {
            const n = (await deleteUnusedPhotos()) + (await deleteOrphanMessageMedia())
            toast('success', n ? `Removed ${n} file${n === 1 ? '' : 's'}` : 'Nothing to remove'); setStats(await storageStats())
          }
          catch (e) { toast('error', errorMessage(e)) } finally { setCleanBusy(false); setCleanOpen(false) }
        }} />
      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete your account">
        <p className="text-[15px] text-ink-2">Type <strong>DELETE</strong> to confirm. Everything you have stored in SNAPROOM will be erased.</p>
        <input className="field mt-4" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} aria-label="Type DELETE to confirm" />
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleteOpen(false)}>Cancel</Button>
          <Button variant="danger" disabled={deleteText !== 'DELETE'} loading={deleteBusy} onClick={async () => {
            setDeleteBusy(true)
            try { await deleteAccount(); forgetEmail(); await signOut(); navigate('/', { replace: true }); toast('success', 'Your account has been deleted') }
            catch (e) { toast('error', errorMessage(e)); setDeleteBusy(false) }
          }}>Delete forever</Button>
        </div>
      </Modal>
    </div>
  )
}
