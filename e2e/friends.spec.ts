/**
 * SNAPROOM Friends, end to end: real accounts in separate browsers, talking to the local
 * Supabase stack. The numbers in the comments are the multi-account tests from the spec.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import { api, befriend, failOnPageErrors, logIn, PASSWORD, person, rpc, run, shootStrip, sql } from './helpers'

failOnPageErrors()
test.describe.configure({ mode: 'serial' })

const bell = async (page: Page) => {
  await page.getByRole('button', { name: /^Notifications/ }).click()
}
const card = (scope: Page | Locator, name: string) => scope.getByTestId('person-card').filter({ hasText: name })
const choice = (page: Page, group: string, option: string) => page.getByRole('group', { name: group }).getByRole('radio', { name: option, exact: true })
/** Pick a privacy option in Settings and wait until the server has it (the switch itself flips at once). */
const setChoice = async (page: Page, group: string, option: string) => {
  await choice(page, group, option).click()
  await expect(choice(page, group, option)).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('Saved', { exact: true }).last()).toBeVisible()
}
const profileId = async (page: Page, handle: string) => {
  const r = await rpc(page, 'get_profile', { p_handle: handle })
  return (r.data as { id: string }[])[0].id
}

test('find people, send, cancel, decline and accept requests, then message a friend (tests 1–6, 10, 13)', async ({ browser }) => {
  test.setTimeout(300_000)
  const ana = await person(browser, 'Ana Lumen', 'fana')
  const ben = await person(browser, 'Ben Okafor', 'fben')
  const cara = await person(browser, 'Cara Diaz', 'fcara')
  // 13. Ana is also signed in on a second device
  const ana2Context = await browser.newContext()
  const ana2 = await ana2Context.newPage()
  await logIn(ana2, ana.email)

  // 1. search by exact username and by SNAPROOM ID; never any account details
  await ben.page.goto('/friends')
  const benId = (await ben.page.getByTestId('my-snap-id').innerText()).match(/[A-Z2-9]{4}-[A-Z2-9]{4}/)![0]
  await ana.page.goto('/friends/find')
  const search = ana.page.getByRole('textbox', { name: 'Search people' })
  const results = ana.page.getByTestId('search-results')
  await search.fill(ben.username)
  await expect(card(results, 'Ben Okafor')).toBeVisible()
  await expect(results).toContainText(`@${ben.username}`)
  await search.fill(benId)
  await expect(results.getByTestId('person-card')).toHaveCount(1)
  await expect(results).toContainText('Ben Okafor')
  await expect(ana.page.locator('body')).not.toContainText(ben.email)
  // names only find people who chose to appear in search: Ben hasn't, Cara opts in
  await search.fill('Okafor')
  await expect(ana.page.getByText('No one found')).toBeVisible()
  await cara.page.goto('/settings#privacy')
  await setChoice(cara.page, 'Who can find me in search', 'Everyone')
  await search.fill('Diaz')
  await expect(card(results, `@${cara.username}`)).toBeVisible() // earlier runs' Caras may appear too

  // 2. Ana sends Ben a request; the button changes straight away
  await search.fill(ben.username)
  const benCard = card(results, 'Ben Okafor')
  await benCard.getByRole('button', { name: 'Add friend' }).click()
  await expect(benCard.getByRole('button', { name: 'Request sent to Ben Okafor. Cancel request' })).toBeVisible()

  // 10. no duplicates: the profile still says "Request sent", and the server refuses a second one
  await ana.page.goto(`/u/${ben.username}`)
  await expect(ana.page.getByTestId('friend-action')).toContainText('Request sent')
  const benUser = await profileId(ana.page, ben.username)
  const again = await rpc(ana.page, 'send_friend_request', { p_user: benUser })
  expect(again.status).toBe(400)
  expect(JSON.stringify(again.data)).toContain('already sent')
  const anaUser = await profileId(ben.page, ana.username)
  const reverse = await rpc(ben.page, 'send_friend_request', { p_user: anaUser })
  expect(JSON.stringify(reverse.data)).toContain('already sent you a friend request')
  const self = await rpc(ana.page, 'send_friend_request', { p_user: anaUser })
  expect(JSON.stringify(self.data)).toContain('yourself')

  // 3. Ben is told live: Friends badge, the bell, and the Requests tab
  await expect(ben.page.getByTestId('nav-requests').first()).toHaveText('1')
  await bell(ben.page)
  await expect(ben.page.getByText('wants to be your friend')).toBeVisible()
  await ben.page.keyboard.press('Escape')
  await ben.page.goto('/friends/requests')
  const request = ben.page.getByTestId('request-received').filter({ hasText: 'Ana Lumen' })
  await expect(request).toBeVisible()
  await expect(request).not.toContainText(ana.email)

  // 13. Ana's other device lists it under Sent, with its status
  await ana2.goto('/friends/requests')
  await expect(ana2.getByTestId('request-sent').filter({ hasText: 'Ben Okafor' })).toContainText(/Pending/i)

  // 4. Ben accepts; Ana is told, and both of her devices update live
  await ana2.goto('/friends')
  await request.getByRole('button', { name: 'Accept Ana Lumen’s request' }).click()
  await expect(ben.page.getByTestId('request-received')).toHaveCount(0)
  await expect(card(ana2, 'Ben Okafor')).toBeVisible()
  await expect(ben.page.getByTestId('nav-requests')).toHaveCount(0)
  await ana.page.goto('/dashboard')
  await bell(ana.page)
  await expect(ana.page.getByText('accepted your friend request')).toBeVisible()
  await ana.page.keyboard.press('Escape')
  await ana.page.goto(`/u/${ben.username}`)
  await expect(ana.page.getByTestId('friend-action')).toHaveText(/Friends/)
  await expect(ana.page.getByTestId('profile-card')).toContainText('Friends since')

  // cancel: Cara asks Ben, then thinks better of it; Ben's list empties again
  await cara.page.goto(`/u/${ben.username}`)
  await cara.page.getByRole('button', { name: 'Add friend' }).click()
  await ben.page.goto('/friends/requests')
  await expect(ben.page.getByTestId('request-received').filter({ hasText: 'Cara Diaz' })).toBeVisible()
  await cara.page.getByRole('button', { name: 'Request sent to Ben Okafor. Cancel request' }).click()
  await cara.page.getByRole('dialog', { name: 'Cancel your request to Ben Okafor?' }).getByRole('button', { name: 'Cancel request' }).click()
  await expect(cara.page.getByRole('button', { name: 'Add friend' })).toBeVisible()
  await expect(ben.page.getByTestId('request-received')).toHaveCount(0)

  // 5. Cara asks Ana; Ana declines. It's quiet, and Cara can't simply ask again at once
  await cara.page.goto(`/u/${ana.username}`)
  await cara.page.getByRole('button', { name: 'Add friend' }).click()
  await expect(cara.page.getByTestId('friend-action')).toContainText('Request sent')
  await ana.page.goto('/friends/requests')
  await ana.page.getByRole('button', { name: 'Decline Cara Diaz’s request' }).click()
  await expect(ana.page.getByTestId('request-received')).toHaveCount(0)
  await cara.page.reload()
  await cara.page.getByRole('button', { name: 'Add friend' }).click()
  await expect(cara.page.getByText(/another request after/)).toBeVisible()

  // 6. friends message each other from the friends list
  await ana.page.goto('/friends')
  await card(ana.page, 'Ben Okafor').getByRole('button', { name: 'Message Ben Okafor' }).click()
  await expect(ana.page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)
  await ana.page.getByLabel('Message', { exact: true }).fill('hello, friend')
  await ana.page.getByLabel('Message', { exact: true }).press('Enter')
  await ben.page.goto(new URL(ana.page.url()).pathname)
  await expect(ben.page.locator('[data-message-id]').filter({ hasText: 'hello, friend' })).toBeVisible()

  // … while a stranger needs the person's permission
  await cara.page.goto(`/u/${ben.username}`)
  await expect(cara.page.getByText('Ben Okafor only takes messages from friends.')).toBeVisible()
  await expect(cara.page.getByRole('button', { name: 'Message' })).toHaveCount(0)
  await cara.page.goto('/messages')
  await cara.page.getByRole('button', { name: 'New conversation' }).first().click()
  await cara.page.getByRole('textbox', { name: 'Username' }).fill(ben.username)
  await cara.page.getByRole('button', { name: 'Find' }).click()
  await expect(cara.page.getByTestId('chat-refusal')).toContainText('only accepts messages from friends')
  await expect(cara.page.getByTestId('chat-refusal').getByRole('button', { name: /Add friend/ })).toBeVisible()
  await cara.page.keyboard.press('Escape')
  // Ben opens his messages to everyone: now Cara can start a chat
  await ben.page.goto('/settings#privacy')
  await setChoice(ben.page, 'Who can message me', 'Everyone')
  await cara.page.getByRole('button', { name: 'New conversation' }).first().click()
  await cara.page.getByRole('textbox', { name: 'Username' }).fill(ben.username)
  await cara.page.getByRole('button', { name: 'Find' }).click()
  await expect(cara.page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)

  expect([...ana.errors, ...ben.errors, ...cara.errors]).toEqual([])
  await ana.context.close(); await ana2Context.close(); await ben.context.close(); await cara.context.close()
})

test('personal invitation links: logged out, sign up, request, already friends, turned off, expired (tests 7–9)', async ({ browser }) => {
  test.setTimeout(240_000)
  const ana = await person(browser, 'Ana Lumen', 'iana')
  const ben = await person(browser, 'Ben Okafor', 'iben')
  // Ana hides from search entirely: her link still works
  await ana.page.goto('/settings#privacy')
  await setChoice(ana.page, 'Who can find me in search', 'Nobody')

  await ana.page.goto('/friends/invite')
  await ana.page.getByRole('button', { name: 'Create my invitation link' }).click()
  const link = await ana.page.getByTestId('invite-url').inputValue()
  expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{24,}$/)
  const path = new URL(link).pathname
  await expect(ana.page.getByTestId('invite-card')).toContainText('Ana Lumen')

  // 7. a logged-out visitor sees who invited them, and nothing happens by itself
  const visitorContext = await browser.newContext()
  const v = await visitorContext.newPage()
  await v.goto(path)
  await expect(v.getByTestId('invite-page')).toContainText('Ana would like to be friends')
  await expect(v.getByTestId('invite-page')).toContainText(`@${ana.username}`)
  await expect(v.locator('body')).not.toContainText(ana.email)
  await v.getByRole('link', { name: 'Sign up to say yes' }).click()
  await expect(v).toHaveURL(/\/signup\?next=%2Finvite%2F/)
  await v.getByLabel('Your name').fill('Dee Visitor')
  await v.getByLabel('Email').fill(`dee-${run}@example.com`)
  await v.getByLabel('Password').fill(PASSWORD)
  await v.getByRole('button', { name: 'Create account' }).click()
  await expect(v).toHaveURL(new RegExp(`${path}$`))
  await ana.page.goto('/friends/requests')
  await expect(ana.page.getByTestId('request-received')).toHaveCount(0) // signing up didn't send anything

  // 8. after signing up, the visitor chooses to send the request; Ana is told and accepts
  await v.getByRole('button', { name: 'Send friend request' }).click()
  await expect(v.getByTestId('invite-result')).toContainText('Request sent')
  await bell(ana.page)
  await expect(ana.page.getByText('opened your invitation link and wants to be friends')).toBeVisible()
  await ana.page.keyboard.press('Escape')
  await ana.page.reload()
  await ana.page.getByRole('button', { name: 'Accept Dee Visitor’s request' }).click()
  await expect(ana.page.getByTestId('request-received')).toHaveCount(0)

  // 9. the link now says they're already friends; Ana's own link is just hers
  await v.reload()
  await expect(v.getByTestId('invite-result')).toContainText('already friends')
  await v.getByRole('button', { name: 'Message Ana' }).click()
  await expect(v).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)
  await ana.page.goto(path)
  await expect(ana.page.getByText('This is your own invitation link.')).toBeVisible()

  // someone who already has an account just sends the request
  await ben.page.goto(path)
  await ben.page.getByRole('button', { name: 'Send friend request' }).click()
  await expect(ben.page.getByTestId('invite-result')).toContainText('Request sent')

  // turned off: visitors see that it no longer works, and nothing about Ana
  await ana.page.goto('/friends/invite')
  await ana.page.getByRole('button', { name: 'Turn off this link' }).click()
  await ana.page.getByRole('dialog', { name: 'Turn off this invitation link?' }).getByRole('button', { name: 'Turn off' }).click()
  await expect(ana.page.getByTestId('invite-row').first()).toContainText('Turned off')
  const stranger = await (await browser.newContext()).newPage()
  await stranger.goto(path)
  await expect(stranger.getByTestId('invite-status')).toContainText('This invitation was turned off')
  await expect(stranger.locator('body')).not.toContainText('Ana Lumen')

  // expired: a fresh link whose time ran out (needs the local database to move the clock)
  if (!process.env.E2E_BASE_URL) {
    await ana.page.getByRole('button', { name: /^(Create my invitation link|New link)$/ }).click()
    const second = new URL(await ana.page.getByTestId('invite-url').inputValue()).pathname
    const token = second.split('/').pop()!
    sql(`update public.friend_invites set expires_at = now() - interval '1 second' where token_hash = public.hash_invite_token('${token}');`)
    await stranger.goto(second)
    await expect(stranger.getByTestId('invite-status')).toContainText('This invitation has expired')
  }

  // a made-up token reveals nothing
  await stranger.goto('/invite/not-a-real-token-at-all-123456')
  await expect(stranger.getByTestId('invite-status')).toContainText(/isn’t valid|isn’t available/)

  expect([...ana.errors, ...ben.errors]).toEqual([])
  await ana.context.close(); await ben.context.close(); await visitorContext.close(); await stranger.context().close()
})

test('blocking ends every way of reaching someone, and private data stays private (tests 11–12)', async ({ browser }) => {
  test.setTimeout(240_000)
  const dan = await person(browser, 'Dan Reyes', 'bdan')
  const eve = await person(browser, 'Eve Stone', 'beve')
  await befriend(eve, dan)

  // they chat
  await eve.page.goto('/friends')
  await card(eve.page, 'Dan Reyes').getByRole('button', { name: 'Message Dan Reyes' }).click()
  await expect(eve.page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)
  const chat = new URL(eve.page.url()).pathname
  await eve.page.getByLabel('Message', { exact: true }).fill('are you around?')
  await eve.page.getByLabel('Message', { exact: true }).press('Enter')
  await dan.page.goto(chat)
  await expect(dan.page.locator('[data-message-id]').filter({ hasText: 'are you around?' })).toBeVisible()

  const danUser = await profileId(dan.page, dan.username)
  const eveUser = await profileId(eve.page, eve.username)

  // 11. Dan blocks Eve from the chat
  await dan.page.getByRole('button', { name: 'Conversation options' }).click()
  await dan.page.getByRole('button', { name: 'Block Eve Stone' }).click()
  await dan.page.getByRole('dialog', { name: 'Block Eve Stone?' }).getByRole('button', { name: 'Block', exact: true }).click()
  await expect(dan.page.getByTestId('chat-blocked')).toContainText('You blocked Eve Stone')
  // Eve's open chat locks live; she can't message, find, view or re-add him
  await expect(eve.page.getByTestId('chat-blocked')).toContainText('You can’t send messages in this chat')
  const sent = await rpc(eve.page, 'send_message', { p_conversation: chat.split('/').pop(), p_kind: 'text', p_body: 'hello?' })
  expect(sent.status).toBe(400)
  expect(JSON.stringify(sent.data)).toContain('send messages in this chat')
  expect((await api(eve.page, '/rest/v1/messages', { conversation_id: chat.split('/').pop(), sender_id: eveUser, kind: 'text', body: 'x' })).status).toBeGreaterThanOrEqual(400)
  await eve.page.goto('/friends')
  await expect(card(eve.page, 'Dan Reyes')).toHaveCount(0)
  await eve.page.goto(`/u/${dan.username}`)
  await expect(eve.page.getByText('This profile isn’t available')).toBeVisible()
  await eve.page.goto('/friends/find')
  await eve.page.getByRole('textbox', { name: 'Search people' }).fill(dan.username)
  await eve.page.waitForTimeout(800)
  await expect(eve.page.getByTestId('person-card')).toHaveCount(0)
  const ask = await rpc(eve.page, 'send_friend_request', { p_user: danUser })
  expect(ask.status).toBe(400)
  expect(await rpc(eve.page, 'start_direct', { p_user: danUser })).toMatchObject({ status: 400 })
  // the blocked person isn't told, and can't see the block
  expect((await api(eve.page, '/rest/v1/user_blocks?select=*')).data).toEqual([])

  // 12. nobody can read anyone else's private rows
  const mine = (rows: unknown, col: string, id: string) => (rows as Record<string, string>[]).every((r) => r[col] === id)
  for (const [table, col] of [['user_privacy_settings', 'user_id'], ['friend_invites', 'creator_id'], ['user_blocks', 'blocker_id'], ['friend_pins', 'user_id']]) {
    const r = await api(eve.page, `/rest/v1/${table}?select=${col}`)
    expect(r.status, table).toBe(200)
    expect(mine(r.data, col, eveUser), table).toBe(true)
  }
  const friendships = (await api(eve.page, '/rest/v1/friendships?select=requester_id,receiver_id')).data as { requester_id: string; receiver_id: string }[]
  expect(friendships.every((f) => f.requester_id === eveUser || f.receiver_id === eveUser)).toBe(true)
  const profiles = (await api(eve.page, '/rest/v1/profiles?select=*')).data as Record<string, unknown>[]
  expect(JSON.stringify(profiles)).not.toContain('@example.com')
  const tokens = await api(eve.page, '/rest/v1/friend_invites?select=token_hash')
  expect(tokens.status).toBeGreaterThanOrEqual(400) // the hash is never readable
  const internal = await rpc(eve.page, 'friend_ids', { u: eveUser })
  expect(internal.status).toBeGreaterThanOrEqual(400)
  // anonymous visitors can't search or open profiles
  const anon = await (await browser.newContext()).newPage()
  await anon.goto('/login')
  expect((await rpc(anon, 'search_people', { p_query: dan.username })).status).toBeGreaterThanOrEqual(400)
  expect((await rpc(anon, 'get_profile', { p_handle: dan.username })).status).toBeGreaterThanOrEqual(400)
  await anon.goto(`/u/${dan.username}`)
  await expect(anon).toHaveURL(/\/login/)

  // Dan unblocks from Settings; they're not friends again until someone asks
  await dan.page.goto('/settings#privacy')
  const row = dan.page.getByTestId('blocked-row').filter({ hasText: 'Eve Stone' })
  await row.getByRole('button', { name: 'Unblock' }).click()
  await expect(dan.page.getByTestId('blocked-row')).toHaveCount(0)
  await dan.page.goto(`/u/${eve.username}`)
  await expect(dan.page.getByRole('button', { name: 'Add friend' })).toBeVisible()

  expect([...dan.errors, ...eve.errors]).toEqual([])
  await dan.context.close(); await eve.context.close(); await anon.context().close()
})

test('friends across SNAPROOM: favourites, shared booth invitations, activity and the profile wall', async ({ browser }) => {
  test.setTimeout(240_000)
  const ana = await person(browser, 'Ana Lumen', 'xana')
  const ben = await person(browser, 'Ben Okafor', 'xben')
  await befriend(ana, ben)

  // favourites are Ana's own
  await ana.page.goto('/friends')
  await card(ana.page, 'Ben Okafor').getByRole('button', { name: 'Pin Ben Okafor to favourites' }).click()
  await expect(ana.page.getByRole('heading', { name: 'Favourites' })).toBeVisible()
  await ana.page.reload()
  await expect(ana.page.getByRole('heading', { name: 'Favourites' })).toBeVisible()

  // Ben shares his activity, starts a shared booth and invites Ana into it
  await ben.page.goto('/friends/activity')
  await ben.page.getByRole('switch', { name: /Share my activity with friends/ }).click()
  await expect(ben.page.getByRole('switch', { name: /Share my activity with friends/ })).toHaveAttribute('aria-checked', 'true')
  await expect(ben.page.getByText('Friends can now see your activity')).toBeVisible() // saved before we leave the page
  await ben.page.goto('/rooms')
  await ben.page.getByPlaceholder(/Name it/).fill(`Goa trip ${run}`)
  await ben.page.getByRole('button', { name: 'Create' }).click()
  await expect(ben.page).toHaveURL(/\/rooms\/[0-9a-f-]{36}/)
  await ben.page.getByRole('button', { name: 'Invite friends' }).click()
  const pick = ben.page.getByRole('dialog', { name: `Invite friends to “Goa trip ${run}”` })
  await pick.getByRole('button', { name: /Ana Lumen/ }).click()
  await pick.getByRole('button', { name: /^Invite 1/ }).click()
  await expect(ben.page.getByText('Invitation sent')).toBeVisible()

  // Ana is told, joins only by accepting, and sees Ben's activity
  await bell(ana.page)
  await expect(ana.page.getByText(`invited you to the shared booth “Goa trip ${run}”`)).toBeVisible()
  await ana.page.keyboard.press('Escape')
  await ana.page.goto('/rooms')
  const invitation = ana.page.getByTestId('room-invitation').filter({ hasText: `Goa trip ${run}` })
  await invitation.getByRole('button', { name: 'Join' }).click()
  await expect(ana.page).toHaveURL(/\/rooms\/[0-9a-f-]{36}/)
  await expect(ana.page.getByText(`Goa trip ${run}`).first()).toBeVisible()
  await ana.page.goto('/friends/activity')
  await expect(ana.page.getByText('Ben Okafor started a shared booth')).toBeVisible()

  // Ben's profile wall only shows what he chooses
  await ana.page.goto(`/u/${ben.username}`)
  await expect(ana.page.getByText('Nothing pinned here yet')).toBeVisible()
  await shootStrip(ben.page, 1)
  await ben.page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(ben.page).toHaveURL(/\/edit\/[0-9a-f-]{36}/, { timeout: 30_000 })
  await ben.page.goto('/gallery')
  await ben.page.getByRole('button', { name: 'More', exact: true }).first().click()
  await ben.page.getByRole('button', { name: 'Show on my profile' }).click()
  await expect(ben.page.getByText('On profile').first()).toBeVisible()
  await ana.page.reload()
  await expect(ana.page.getByTestId('profile-creation')).toHaveCount(1)
  await expect(ana.page.getByTestId('profile-creation').locator('img')).toHaveJSProperty('complete', true)
  // … and sends the strip to Ana: it lands in their one-to-one chat
  await ben.page.getByRole('button', { name: 'More', exact: true }).first().click()
  await ben.page.getByRole('button', { name: 'Send to a friend' }).click()
  await ben.page.getByRole('dialog', { name: /to a friend$/ }).getByRole('button', { name: /Ana Lumen/ }).click()
  await expect(ben.page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/, { timeout: 30_000 })
  await ana.page.goto(new URL(ben.page.url()).pathname)
  await expect(ana.page.locator('[data-message-id] img').first()).toBeVisible()
  // Ana's own activity stays private by default
  await ben.page.goto('/friends/activity')
  await expect(ben.page.locator('main').getByText('Ana Lumen')).toHaveCount(0)

  // removing a friend is quiet and mutual
  await ana.page.goto('/friends')
  await card(ana.page, 'Ben Okafor').getByRole('button', { name: 'More for Ben Okafor' }).click()
  await ana.page.getByRole('menuitem', { name: 'Remove friend' }).click()
  await ana.page.getByRole('dialog', { name: 'Remove Ben Okafor from your friends?' }).getByRole('button', { name: 'Remove friend' }).click()
  await expect(card(ana.page, 'Ben Okafor')).toHaveCount(0)
  await ben.page.goto('/friends')
  await expect(card(ben.page, 'Ana Lumen')).toHaveCount(0)

  expect([...ana.errors, ...ben.errors]).toEqual([])
  await ana.context.close(); await ben.context.close()
})
