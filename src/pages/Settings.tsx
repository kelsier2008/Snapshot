import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, LogOut, Trash2, Link2, HardDrive, ShieldCheck, Bell } from 'lucide-react'
import { Avatar, Button, ButtonLink, ConfirmModal, Modal, PageHeader, Toggle, useToast } from '../components/ui'
import { avatarUrl, deleteAccount, deleteUnusedPhotos, storageStats, uploadAvatar } from '../lib/api'
import { forgetEmail } from '../lib/remember'
import {
  DEFAULT_PREFS, deleteOrphanMessageMedia, getNotificationPrefs, myPresenceSharing, saveNotificationPrefs, setPresenceSharing,
  type NotificationPrefs,
} from '../lib/messages'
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
]

/** Message Booth notifications and privacy. */
function MessagingSettings() {
  const toast = useToast()
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null)
  const [presence, setPresence] = useState(true)
  useEffect(() => {
    getNotificationPrefs().then(setPrefs).catch(() => setPrefs(DEFAULT_PREFS))
    myPresenceSharing().then(setPresence).catch(() => {})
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
        <p className="pt-1 text-xs text-ink-3">You can also mute a single conversation from its menu. Photo streaks never send reminders.</p>
      </div>
      <div className="mt-6 space-y-3 border-t border-line pt-5">
        <p className="label-mono">Privacy</p>
        {prefs && <Toggle checked={prefs.discoverable} onChange={(v) => update({ discoverable: v })} label="Let people find me by username"
          hint="When off, only people who already share a chat or a room with you can start a conversation or invite you." />}
        <Toggle checked={presence} onChange={async (v) => { setPresence(v); try { await setPresenceSharing(v) } catch (e) { setPresence(!v); toast('error', errorMessage(e)) } }}
          label="Show when I’m online" hint="When off, nobody sees your online status or when you were last seen." />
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
              <p className="mt-2 text-xs text-ink-3">JPEG, PNG or WebP. Profile pictures are visible to people you share rooms or templates with.</p>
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

        <MessagingSettings />

        <Card title="Privacy" icon={<ShieldCheck className="h-5 w-5 text-sage" />}>
          <ul className="space-y-2 text-[15px] text-ink-2">
            <li>• Your photos, creations and templates are private. Only you can see them.</li>
            <li>• Camera shots stay on your device until you choose to save them.</li>
            <li>• Share links never expose storage addresses, and you can turn them off at any time.</li>
            <li>• Shared booth photos are visible only to members of that room.</li>
            <li>• Messages, voice notes and memory walls are visible only to the people in that conversation.</li>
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
            try { await deleteAccount(); forgetEmail(); navigate('/', { replace: true }); toast('success', 'Your account has been deleted') }
            catch (e) { toast('error', errorMessage(e)); setDeleteBusy(false) }
          }}>Delete forever</Button>
        </div>
      </Modal>
    </div>
  )
}
