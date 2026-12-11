/**
 * The Message Booth, end to end, with real accounts talking to each other through the
 * local Supabase stack (auth, Postgres + RLS, storage, realtime).
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { failOnPageErrors, makeJpeg, run, signUp } from './helpers'

failOnPageErrors()

function viteEnv(name: string) {
  if (process.env[name]) return process.env[name]!
  const file = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  return file.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1].trim() ?? ''
}

/** Run SQL as the database owner on the local stack (used only to fast-forward a capsule's clock). */
function sql(query: string) {
  return execSync(`docker exec -i supabase_db_snaproom psql -U postgres -d postgres -v ON_ERROR_STOP=1 -tA`, { input: query, encoding: 'utf8' })
}

async function person(browser: Browser, name: string, tag: string) {
  const context = await browser.newContext({ permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const email = `${tag}-${run}@example.com`
  await signUp(page, name, email)
  const username = `${tag}_${run}`.slice(0, 24)
  await page.goto('/settings')
  await page.getByRole('textbox', { name: 'Username' }).fill(username)
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Profile saved')).toBeVisible()
  return { context, page, username, email, name, errors }
}

async function startChatWith(page: Page, username: string) {
  await page.goto('/messages')
  await page.getByRole('button', { name: 'New conversation' }).first().click()
  await page.getByRole('textbox', { name: 'Username' }).fill(username)
  await page.getByRole('button', { name: 'Find' }).click()
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)
  return page.url().split('/').pop()!
}

async function send(page: Page, text: string) {
  await page.getByLabel('Message', { exact: true }).fill(text)
  await page.getByLabel('Message', { exact: true }).press('Enter')
}

/** A message bubble by its own text (not a reply quote that repeats it). */
const bubble = (page: Page, text: string) =>
  page.locator('[data-message-id]').filter({ has: page.locator('p').filter({ hasText: text }) }).last()

test.describe.configure({ mode: 'serial' })

test('two people chat in real time: unread, receipts, typing, reactions, replies, edits, deletes, two devices', async ({ browser }) => {
  const ana = await person(browser, 'Ana Lumen', 'ana')
  const ben = await person(browser, 'Ben Okafor', 'ben')

  const id = await startChatWith(ana.page, ben.username)
  await expect(ana.page.getByTestId('conversation-title')).toHaveText('Ben Okafor')
  await ben.page.goto('/dashboard')

  await send(ana.page, 'hello from the booth')
  await expect(bubble(ana.page, 'hello from the booth')).toBeVisible()
  await expect(bubble(ana.page, 'hello from the booth').getByTestId('receipt')).toHaveText(/Sent/)

  // Ben is somewhere else in the app: the nav shows an unread chat without reloading
  await expect(ben.page.getByTestId('nav-unread').first()).toHaveText('1')
  await expect(ben.page.getByRole('button', { name: /Notifications, 1 unread/ })).toBeVisible()
  await ben.page.getByRole('link', { name: /^Messages/ }).first().click()
  const row = ben.page.getByTestId('conversation-row').filter({ hasText: 'Ana Lumen' })
  await expect(row.getByTestId('unread-badge')).toHaveText('1')
  await row.click()
  await expect(bubble(ben.page, 'hello from the booth')).toBeVisible()

  // read receipt reaches Ana live; reading the chat also clears Ben's bell
  await expect(bubble(ana.page, 'hello from the booth').getByTestId('receipt')).toHaveText(/Seen/)
  await expect(ben.page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible()

  // typing indicator
  await ben.page.getByLabel('Message', { exact: true }).pressSequentially('typing something', { delay: 30 })
  await expect(ana.page.getByText(/Ben Okafor is writing/).first()).toBeVisible()
  await ben.page.getByLabel('Message', { exact: true }).fill('')

  // reply
  await bubble(ben.page, 'hello from the booth').hover()
  await bubble(ben.page, 'hello from the booth').getByRole('button', { name: 'Reply' }).click()
  await send(ben.page, 'hi Ana! replying to you')
  const reply = bubble(ana.page, 'hi Ana! replying to you')
  await expect(reply).toBeVisible()
  await expect(reply.getByRole('button', { name: /hello from the booth/ })).toBeVisible()

  // reactions: a sticker and a custom stamp
  await reply.hover()
  await reply.getByRole('button', { name: 'React', exact: true }).click()
  await ana.page.getByRole('button', { name: 'React with Red heart' }).click()
  await reply.hover()
  await reply.getByRole('button', { name: 'React', exact: true }).click()
  await ana.page.getByRole('tab', { name: 'Stamps' }).click()
  await ana.page.getByLabel('Custom stamp text').fill('so good!')
  await ana.page.getByRole('button', { name: 'Stamp', exact: true }).click()
  const benReply = bubble(ben.page, 'hi Ana! replying to you')
  await expect(benReply.getByRole('button', { name: /^heart reaction, 1/ })).toBeVisible()
  await expect(benReply.getByRole('button', { name: /^stamp:SO GOOD! reaction/ })).toBeVisible()

  // edit + delete, seen on the other side
  await bubble(ana.page, 'hello from the booth').hover()
  await bubble(ana.page, 'hello from the booth').getByRole('button', { name: 'More actions' }).click()
  await ana.page.getByRole('menuitem', { name: 'Edit' }).click()
  await ana.page.getByLabel('Message', { exact: true }).fill('hello from the photo booth')
  await ana.page.getByLabel('Message', { exact: true }).press('Enter')
  await expect(bubble(ben.page, 'hello from the photo booth')).toContainText('edited')

  await send(ana.page, 'oops, wrong chat')
  await expect(bubble(ben.page, 'oops, wrong chat')).toBeVisible()
  await bubble(ana.page, 'oops, wrong chat').hover()
  await bubble(ana.page, 'oops, wrong chat').getByRole('button', { name: 'More actions' }).click()
  await ana.page.getByRole('menuitem', { name: 'Delete for everyone' }).click()
  await ana.page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(ben.page.getByText('This message was deleted')).toBeVisible()
  await expect(ben.page.getByText('oops, wrong chat')).toHaveCount(0)

  // Ana on a second device (same account, separate tab): history is there and stays in sync
  const tablet = await ana.context.newPage()
  await tablet.goto(`/messages/${id}`)
  await expect(bubble(tablet, 'hi Ana! replying to you')).toBeVisible()
  await send(tablet, 'sent from my tablet')
  await expect(bubble(ana.page, 'sent from my tablet')).toBeVisible()
  await expect(bubble(ben.page, 'sent from my tablet')).toBeVisible()

  // search finds a message and jumps to it
  await ben.page.getByLabel('Search chats and messages').fill('photo booth')
  await ben.page.getByRole('button', { name: /hello from the photo booth/ }).click()
  await expect(bubble(ben.page, 'hello from the photo booth')).toBeInViewport()

  expect([...ana.errors, ...ben.errors]).toEqual([])
  await ana.context.close(); await ben.context.close()
})

const tray = async (page: Page, item: RegExp) => {
  await page.getByRole('button', { name: 'Creative messages' }).click()
  await page.getByRole('button', { name: item }).click()
}
const jpeg = (buffer: Buffer, name = 'photo.jpg') => ({ name, mimeType: 'image/jpeg', buffer })
const ofKind = (page: Page, kind: string) => page.locator(`[data-message-id][data-kind="${kind}"]`)

test('creative messages: photo reply, Polaroid with voice, voice note, sealed letter, time capsule', async ({ browser }) => {
  test.setTimeout(180_000)
  const ana = await person(browser, 'Ana Lumen', 'ana2')
  const ben = await person(browser, 'Ben Okafor', 'ben2')
  const id = await startChatWith(ana.page, ben.username)
  await send(ana.page, 'what are you up to?')
  await ben.page.goto(`/messages/${id}`)
  await expect(bubble(ben.page, 'what are you up to?')).toBeVisible()

  // D. photo reply with the camera (turned on only by the tap)
  await bubble(ben.page, 'what are you up to?').hover()
  await bubble(ben.page, 'what are you up to?').getByRole('button', { name: 'More actions' }).click()
  await ben.page.getByRole('menuitem', { name: 'Reply with a photo' }).click()
  const benDialog = ben.page.getByRole('dialog')
  await expect(benDialog.getByText('Replying to:')).toBeVisible()
  await benDialog.getByRole('button', { name: 'Turn on camera' }).click()
  await benDialog.getByRole('button', { name: /Snap \(3s\)/ }).click()
  await benDialog.getByRole('button', { name: 'Film strip' }).or(benDialog.getByRole('button', { name: /Film/ })).first().click()
  await benDialog.getByLabel('Caption').fill('at the beach')
  await benDialog.getByRole('button', { name: 'Send photo' }).click()
  const photoReply = ofKind(ana.page, 'photo').filter({ hasText: 'at the beach' })
  await expect(photoReply).toContainText('Photo reply')
  await expect(photoReply.getByRole('button', { name: /what are you up to\?/ })).toBeVisible()
  await expect(photoReply.locator('img')).toHaveCount(1)
  await expect(photoReply.locator('img')).toHaveJSProperty('complete', true)

  // B + K. a designed Polaroid with a voice note
  await tray(ana.page, /^Polaroid/)
  const dialog = ana.page.getByRole('dialog')
  await dialog.locator('input[type=file]').setInputFiles(jpeg(await makeJpeg(ana.page, '#2b6cd9')))
  await dialog.getByRole('button', { name: 'Blush border' }).click()
  await dialog.getByRole('radio', { name: 'Words' }).click()
  await dialog.getByPlaceholder(/summer/).fill('hello summer')
  await dialog.getByRole('radio', { name: 'Stickers' }).click()
  await dialog.locator('button[aria-label^="Add "][aria-label$=" sticker"]').first().click()
  await dialog.getByRole('radio', { name: 'Sign' }).click()
  await dialog.getByLabel('Signature text').fill('Ana')
  await dialog.getByRole('radio', { name: 'Voice' }).click()
  await dialog.getByRole('button', { name: 'Start recording' }).click()
  await ana.page.waitForTimeout(1500)
  await dialog.getByRole('button', { name: 'Stop recording' }).click()
  await expect(dialog.getByRole('button', { name: 'Delete recording' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Send Polaroid' }).click()
  const polaroid = ofKind(ben.page, 'polaroid')
  await expect(polaroid.getByRole('img', { name: 'Polaroid: hello summer' })).toBeVisible()
  const card = await polaroid.getByRole('img', { name: 'Polaroid: hello summer' }).evaluate((img: HTMLImageElement) => new Promise<[number, number]>((r) => {
    const done = () => r([img.naturalWidth, img.naturalHeight]); if (img.complete) done(); else img.onload = done
  }))
  expect(card).toEqual([1000, 1220])
  await expect(polaroid.getByRole('group', { name: 'Voice Polaroid' }).getByRole('button', { name: 'Play' })).toBeEnabled()

  // K. a plain voice note: the mic starts only after the tap
  await ana.page.getByRole('button', { name: 'Record a voice note' }).click()
  await ana.page.waitForTimeout(1500)
  await ana.page.getByRole('button', { name: 'Stop recording' }).click()
  await ana.page.getByRole('button', { name: 'Send voice note' }).click()
  const voice = ofKind(ben.page, 'voice')
  await expect(voice.getByRole('button', { name: 'Play' })).toBeEnabled()
  await expect(voice).not.toContainText('0:00')
  await voice.getByRole('button', { name: 'Play' }).click()
  await expect(voice.getByRole('button', { name: 'Pause' })).toBeVisible()
  await voice.getByRole('button', { name: 'Pause' }).click()

  // C. a sealed letter, opened with the envelope animation
  await tray(ana.page, /^Letter/)
  await dialog.getByLabel('Letter text').fill('Dear Ben,\nthe booth misses you.\nlove, Ana')
  await dialog.getByRole('radio', { name: 'Paper' }).click()
  await dialog.getByRole('button', { name: 'Airmail envelope' }).click()
  await dialog.getByRole('button', { name: /Seal & send/ }).click()
  await expect(ben.page.getByRole('button', { name: 'Open letter from Ana Lumen' })).toBeVisible()
  await expect(ben.page.getByText('the booth misses you')).toHaveCount(0)
  await ben.page.getByRole('button', { name: 'Open letter from Ana Lumen' }).click()
  const letter = ben.page.getByRole('dialog', { name: 'Letter from Ana Lumen' })
  await expect(letter.getByText(/the booth misses you/)).toBeVisible()
  await letter.getByRole('button', { name: 'Close letter' }).click()
  await expect(ana.page.getByText(/opened by Ben Okafor/)).toBeVisible()

  // G. a time capsule stays sealed for Ben until the server's clock says otherwise
  await tray(ana.page, /^Capsule/)
  const soon = new Date(Date.now() + 10 * 60_000)
  const p = (n: number) => String(n).padStart(2, '0')
  await dialog.getByLabel('Unlock date and time').fill(`${soon.getFullYear()}-${p(soon.getMonth() + 1)}-${p(soon.getDate())}T${p(soon.getHours())}:${p(soon.getMinutes())}`)
  await dialog.getByLabel('Capsule message').fill('open me in the future')
  await dialog.locator('input[type=file]').setInputFiles(jpeg(await makeJpeg(ana.page, '#3a9d5d'), 'capsule.jpg'))
  await dialog.getByRole('button', { name: 'Seal capsule' }).click()
  const benCapsule = ofKind(ben.page, 'capsule')
  await expect(benCapsule).toContainText('Time capsule · sealed')
  await expect(benCapsule).toContainText(/\d+m/)
  await expect(benCapsule).not.toContainText('open me in the future')
  await expect(benCapsule.locator('img[alt="Photo from the time capsule"]')).toHaveCount(0)
  // Ben's own session can't fetch the sealed content from the API either (RLS)
  const capsuleId = await benCapsule.getAttribute('data-message-id')
  const leaked = await ben.page.evaluate(async ({ url, anon, capsuleId }) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))!
    const token = JSON.parse(localStorage.getItem(key)!).access_token as string
    const h = { apikey: anon, Authorization: `Bearer ${token}` }
    const caps = await fetch(`${url}/rest/v1/time_capsules?select=body&message_id=eq.${capsuleId}`, { headers: h })
    const atts = await fetch(`${url}/rest/v1/message_attachments?select=path&message_id=eq.${capsuleId}`, { headers: h })
    return { caps: [caps.status, await caps.json()], atts: [atts.status, await atts.json()] }
  }, { url: viteEnv('VITE_SUPABASE_URL'), anon: viteEnv('VITE_SUPABASE_ANON_KEY'), capsuleId })
  expect(leaked).toEqual({ caps: [200, []], atts: [200, []] })
  // the sender can peek
  const anaCapsule = ofKind(ana.page, 'capsule')
  await anaCapsule.getByRole('button', { name: 'Peek (only you)' }).click()
  await expect(anaCapsule).toContainText('open me in the future')

  // fast-forward the database clock for this capsule, then Ben comes back to it
  sql(`update public.time_capsules set unlock_at = now() - interval '1 second' where conversation_id = '${id}';
       update public.messages set meta = jsonb_set(meta, '{unlock_at}', to_jsonb(now() - interval '1 second')) where conversation_id = '${id}' and kind = 'capsule';
       update public.notifications set visible_at = now() - interval '1 second' where conversation_id = '${id}' and kind = 'capsule';`)
  await ben.page.reload()
  await expect(benCapsule).toContainText('Time capsule · opened', { timeout: 20_000 })
  await expect(benCapsule).toContainText('open me in the future')
  await expect(benCapsule.locator('img[alt="Photo from the time capsule"]')).toHaveCount(1)
  await expect(ben.page.getByRole('button', { name: /Notifications/ })).toBeVisible()

  expect([...ana.errors, ...ben.errors]).toEqual([])
  await ana.context.close(); await ben.context.close()
})

const options = async (page: Page) => page.getByRole('button', { name: 'Conversation options' }).click()
const groupSettings = async (page: Page) => {
  await options(page)
  await page.getByRole('button', { name: 'Group settings' }).click()
  return page.getByRole('dialog', { name: 'Group settings' })
}

test('groups: invitations, invite links, roles, group strip, memory wall, daily question, removal and privacy', async ({ browser }) => {
  test.setTimeout(240_000)
  const ana = await person(browser, 'Ana Lumen', 'ana3')
  const ben = await person(browser, 'Ben Okafor', 'ben3')
  const cara = await person(browser, 'Cara Diaz', 'cara3')

  // J. Ana creates a group and invites Ben by username; Ben has to accept
  await ana.page.goto('/messages')
  await ana.page.getByRole('button', { name: 'New group' }).first().click()
  const create = ana.page.getByRole('dialog', { name: 'New group' })
  await create.getByLabel('Group name').fill('Weekend crew')
  await create.getByRole('textbox', { name: 'Username' }).fill(ben.username)
  await create.getByRole('button', { name: 'Find' }).click()
  await expect(create.getByText('Ben Okafor')).toBeVisible()
  await create.getByRole('button', { name: 'Create group' }).click()
  await expect(ana.page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)
  const gid = ana.page.url().split('/').pop()!
  await expect(ana.page.getByTestId('conversation-title')).toHaveText('Weekend crew')

  await ben.page.goto('/messages')
  await ben.page.getByTestId('conversation-row').filter({ hasText: 'Weekend crew' }).click()
  await ben.page.getByRole('button', { name: 'Join group' }).click()
  await expect(ana.page.getByText('Ben Okafor joined')).toBeVisible()

  // an outsider sees nothing: not the chat, not the wall, not the rows through the API
  await cara.page.goto(`/messages/${gid}`)
  await expect(cara.page.getByText('This conversation isn’t available')).toBeVisible()
  await cara.page.goto(`/messages/${gid}/wall`)
  await expect(cara.page.getByText('This memory wall isn’t available')).toBeVisible()

  // invite link → Cara joins herself
  let dialog = await groupSettings(ana.page)
  const createLink = dialog.getByRole('button', { name: 'Create invite link' })
  if (await createLink.isVisible()) await createLink.click()
  const link = await dialog.getByRole('textbox', { name: 'Invite link' }).inputValue()
  expect(link).toMatch(/\/messages\/join\/[A-Za-z0-9_-]+$/)
  await ana.page.keyboard.press('Escape')
  await cara.page.goto(new URL(link).pathname)
  await expect(cara.page.getByText('You’re invited to')).toBeVisible()
  await cara.page.getByRole('button', { name: 'Join group' }).click()
  await expect(cara.page.getByTestId('conversation-title')).toHaveText('Weekend crew')
  await expect(ana.page.getByText('Cara Diaz joined')).toBeVisible()

  // a message to three people: "Seen by N"
  await send(ana.page, 'who is in for saturday?')
  await expect(bubble(ben.page, 'who is in for saturday?')).toBeVisible()
  await expect(bubble(cara.page, 'who is in for saturday?')).toBeVisible()
  await expect(bubble(ana.page, 'who is in for saturday?').getByTestId('receipt')).toHaveText(/Seen by 2/)

  // J. a group photo strip, filled from three places
  await tray(ana.page, /^Group strip/)
  dialog = ana.page.getByRole('dialog', { name: 'Start a group photo strip' })
  await dialog.getByPlaceholder('Friday night, all of us').fill('saturday strip')
  await dialog.getByRole('button', { name: '3', exact: true }).click()
  await dialog.getByRole('button', { name: 'Start strip' }).click()
  for (const [who, slot, color] of [[ben, 2, '#e0a020'], [cara, 3, '#20a0e0'], [ana, 1, '#a020e0']] as const) {
    const strip = ofKind(who.page, 'strip')
    await strip.getByRole('button', { name: `Fill frame ${slot}` }).click()
    const fill = who.page.getByRole('dialog', { name: `Fill frame ${slot}` })
    await fill.locator('input[type=file]').setInputFiles(jpeg(await makeJpeg(who.page, color)))
    await expect(fill).toHaveCount(0)
  }
  await expect(ofKind(ben.page, 'strip')).toContainText('3/3')
  await expect(ofKind(ben.page, 'strip')).toContainText('complete')

  // F. the memory wall collects the strip's photos; manual add, pin
  await ana.page.getByRole('link', { name: 'Memory wall' }).click()
  await expect(ana.page.getByTestId('wall-item')).toHaveCount(3)
  await ben.page.goto(`/messages/${gid}/wall`)
  await expect(ben.page.getByTestId('wall-item')).toHaveCount(3)
  await ana.page.locator('input[type=file]').setInputFiles(jpeg(await makeJpeg(ana.page, '#55aa55'), 'picnic.jpg'))
  const add = ana.page.getByRole('dialog', { name: 'Add 1 photo to the wall' })
  await add.getByLabel('Caption for the new photos').fill('picnic in the park')
  await add.getByRole('button', { name: 'Add to wall' }).click()
  await expect(ana.page.getByTestId('wall-item')).toHaveCount(4)
  await expect(ben.page.getByTestId('wall-item')).toHaveCount(4) // live
  await ana.page.getByTestId('wall-item').filter({ hasText: 'picnic in the park' }).click()
  const memo = ana.page.getByRole('dialog', { name: 'picnic in the park' })
  await memo.getByRole('button', { name: 'Pin' }).click()
  await expect(memo.getByRole('button', { name: 'Unpin' })).toBeVisible()
  await ana.page.keyboard.press('Escape')
  await ana.page.getByRole('radio', { name: 'Pinned' }).click()
  await expect(ana.page.getByTestId('wall-item')).toHaveCount(1)
  await ana.page.getByRole('link', { name: 'Back to the chat' }).click()
  await ben.page.goto(`/messages/${gid}`)

  // H. the daily question, switched on by an admin; answering is optional
  dialog = await groupSettings(ana.page)
  await dialog.getByRole('switch', { name: /^Daily question/ }).click()
  await expect(dialog.getByRole('switch', { name: /^Daily question/ })).toHaveAttribute('aria-checked', 'true')
  await ana.page.keyboard.press('Escape')
  const benDaily = ben.page.getByTestId('daily-question')
  await expect(benDaily).toBeVisible()
  await benDaily.getByRole('button').first().click()
  await benDaily.getByLabel('Your answer to today’s question').fill('pancakes, obviously')
  await benDaily.getByRole('button', { name: 'Share answer' }).click()
  await expect(benDaily).toContainText('You answered today.')
  const caraDaily = cara.page.getByTestId('daily-question')
  await expect(caraDaily).toBeVisible()
  await caraDaily.getByRole('button').first().click()
  await caraDaily.getByRole('button', { name: 'Skip today' }).click()
  await expect(caraDaily).toContainText('You skipped today')
  const anaDaily = ana.page.getByTestId('daily-question')
  await expect(anaDaily).toContainText('1 answer')
  await anaDaily.getByRole('button').first().click()
  await expect(anaDaily).toContainText('pancakes, obviously')

  // roles: Ben becomes an admin and renames the group; everyone sees it live
  dialog = await groupSettings(ana.page)
  await dialog.getByRole('listitem').filter({ hasText: 'Ben Okafor' }).getByRole('button', { name: 'Make admin' }).click()
  await ana.page.keyboard.press('Escape')
  dialog = await groupSettings(ben.page)
  await dialog.getByRole('textbox', { name: 'Group name' }).fill('Saturday crew')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await ben.page.keyboard.press('Escape')
  await expect(ana.page.getByTestId('conversation-title')).toHaveText('Saturday crew')
  await expect(cara.page.getByTestId('conversation-title')).toHaveText('Saturday crew')

  // removal: Cara loses access to the chat, its wall and its media
  dialog = await groupSettings(ana.page)
  await dialog.getByRole('button', { name: 'Remove Cara Diaz' }).click()
  await ana.page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(ana.page.getByText('You removed Cara Diaz')).toBeVisible()
  await expect(ben.page.getByText('Ana Lumen removed Cara Diaz')).toBeVisible()
  await cara.page.reload()
  await expect(cara.page.getByText('This conversation isn’t available')).toBeVisible()
  await cara.page.goto(`/messages/${gid}/wall`)
  await expect(cara.page.getByText('This memory wall isn’t available')).toBeVisible()
  const after = await cara.page.evaluate(async ({ url, anon, gid }) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))!
    const session = JSON.parse(localStorage.getItem(key)!)
    const token = session.access_token as string
    const h = { apikey: anon, Authorization: `Bearer ${token}` }
    const get = async (path: string) => (await fetch(`${url}/rest/v1/${path}`, { headers: h })).json()
    const files = await (await fetch(`${url}/storage/v1/object/list/message-media`, {
      method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: `${gid}/`, limit: 100 }),
    })).json()
    return {
      messages: await get(`messages?select=id&conversation_id=eq.${gid}`),
      wall: await get(`memory_wall_items?select=id&conversation_id=eq.${gid}`),
      answers: await get(`daily_answers?select=id&conversation_id=eq.${gid}`),
      // her own upload stays hers; nobody else's file is listable any more
      files: (Array.isArray(files) ? files : []).map((f: { name: string }) => f.name).filter((n: string) => n !== session.user.id),
    }
  }, { url: viteEnv('VITE_SUPABASE_URL'), anon: viteEnv('VITE_SUPABASE_ANON_KEY'), gid })
  expect(after).toEqual({ messages: [], wall: [], answers: [], files: [] })

  expect([...ana.errors, ...ben.errors, ...cara.errors]).toEqual([])
  await ana.context.close(); await ben.context.close(); await cara.context.close()
})

test('privacy and calm defaults: discoverability, presence, notification preferences, photo streaks', async ({ browser }) => {
  test.setTimeout(180_000)
  const ana = await person(browser, 'Ana Lumen', 'ana4')
  const ben = await person(browser, 'Ben Okafor', 'ben4')
  const cara = await person(browser, 'Cara Diaz', 'cara4')

  const id = await startChatWith(ana.page, ben.username)
  await send(ana.page, 'hey ben')

  // Ben: no message notifications, not findable, not showing online
  await ben.page.goto('/settings#notifications')
  for (const name of [/^New messages/, /^Let people find me by username/, /^Show when I’m online/]) {
    const sw = ben.page.getByRole('switch', { name })
    await expect(sw).toHaveAttribute('aria-checked', 'true')
    await sw.click()
    await expect(sw).toHaveAttribute('aria-checked', 'false')
  }
  await ben.page.reload()
  await expect(ben.page.getByRole('switch', { name: /^New messages/ })).toHaveAttribute('aria-checked', 'false')

  // the bell stays quiet for new messages, but the chat still shows as unread
  await ben.page.goto('/dashboard')
  await expect(ben.page.getByTestId('nav-unread').first()).toHaveText('1')
  await ben.page.getByRole('button', { name: /^Notifications/ }).click()
  await ben.page.getByRole('button', { name: /Mark all read/i }).click().catch(() => {})
  await ben.page.keyboard.press('Escape')
  await send(ana.page, 'second message')
  await expect(ben.page.getByTestId('nav-unread').first()).toHaveText('1')
  await ben.page.waitForTimeout(1500)
  await expect(ben.page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible()

  // Cara can't find Ben by username any more; Ana, who already talks to him, still can
  await cara.page.goto('/messages')
  await cara.page.getByRole('button', { name: 'New conversation' }).first().click()
  await cara.page.getByRole('textbox', { name: 'Username' }).fill(ben.username)
  await cara.page.getByRole('button', { name: 'Find' }).click()
  await expect(cara.page.getByText(/No one with that username/)).toBeVisible()

  // presence: Ben is active, but Ana doesn't see "Online"
  await ben.page.goto(`/messages/${id}`)
  await ana.page.reload()
  await expect(ana.page.getByTestId('conversation-title')).toHaveText('Ben Okafor')
  await ana.page.waitForTimeout(1000)
  await expect(ana.page.getByText('Online', { exact: true })).toHaveCount(0)

  // I. photo streak: opt-in, both share a photo today → 1 day
  await options(ana.page)
  await ana.page.getByRole('switch', { name: /^Photo streak/ }).click()
  await ana.page.keyboard.press('Escape')
  await expect(ben.page.getByText('Ana Lumen started a photo streak')).toBeVisible()
  for (const [who, color] of [[ana, '#cc3333'], [ben, '#3333cc']] as const) {
    const chooser = who.page.waitForEvent('filechooser')
    await tray(who.page, /^Photos/)
    await (await chooser).setFiles(jpeg(await makeJpeg(who.page, color)))
    await who.page.getByRole('dialog', { name: 'Send photos' }).getByRole('button', { name: 'Send photo' }).click()
    await expect(who.page.getByRole('dialog', { name: 'Send photos' })).toHaveCount(0)
  }
  await expect(ana.page.getByTestId('streak-chip')).toContainText('1 day')
  await expect(ben.page.getByTestId('streak-chip')).toContainText('1 day')

  expect([...ana.errors, ...ben.errors, ...cara.errors]).toEqual([])
  await ana.context.close(); await ben.context.close(); await cara.context.close()
})

test('booth shortcut: make a strip in the booth and send it straight into the chat', async ({ browser }) => {
  test.setTimeout(180_000)
  const ana = await person(browser, 'Ana Lumen', 'ana5')
  const ben = await person(browser, 'Ben Okafor', 'ben5')
  const id = await startChatWith(ana.page, ben.username)
  await ben.page.goto(`/messages/${id}`)

  await tray(ana.page, /^Booth/)
  await expect(ana.page).toHaveURL(/\/booth\?for=chat/)
  await expect(ana.page.getByText(/Making a strip for/)).toContainText('Ben Okafor')
  const page = ana.page
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Fewer' }).click()
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Choose layout' }).click()
  await page.getByRole('button', { name: 'Choose theme' }).click()
  await page.getByRole('button', { name: 'Enter the booth' }).click()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByRole('radio', { name: 'Now' }).click()
  await page.getByRole('button', { name: 'Start capturing' }).click()
  await page.getByRole('button', { name: 'Decorate my strip' }).click({ timeout: 30_000 })
  await expect(page).toHaveURL(/\/edit\/new/)
  await page.getByRole('button', { name: 'Send this to Ben Okafor' }).click()
  await expect(page).toHaveURL(new RegExp(`/messages/${id}$`))
  await expect(ofKind(ben.page, 'photo').locator('img')).toHaveCount(1)
  await expect(ofKind(ben.page, 'photo').locator('img')).toHaveJSProperty('complete', true)

  // a plain trip to the booth afterwards isn't tied to the chat any more
  await page.goto('/booth')
  await expect(page.getByText(/Making a strip for/)).toHaveCount(0)

  expect([...ana.errors, ...ben.errors]).toEqual([])
  await ana.context.close(); await ben.context.close()
})
