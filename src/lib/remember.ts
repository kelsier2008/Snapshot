/**
 * "Keep me signed in on this computer".
 *
 * On (the default): the login session lives in localStorage, so the person stays signed in across
 * tabs and browser restarts until they log out, and their email is pre-filled next time they log in.
 * Off (shared computers): the session lives in sessionStorage, which the browser clears when the tab
 * closes, and no email is remembered.
 *
 * Only the email address is remembered: never the password (the browser's own password manager can
 * offer that, which is why the forms carry proper autocomplete attributes).
 */
const FLAG_KEY = 'snaproom.keepSignedIn'
const EMAIL_KEY = 'snaproom.lastEmail'

type WebStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(kind: 'local' | 'session'): WebStorage | null {
  try {
    return kind === 'local' ? globalThis.localStorage ?? null : globalThis.sessionStorage ?? null
  } catch {
    return null // storage blocked (some privacy modes)
  }
}
function attempt(fn: () => void) {
  try { fn() } catch { /* quota or blocked storage: nothing to remember */ }
}

export function keepsSignedIn(): boolean {
  try { return store('local')?.getItem(FLAG_KEY) !== '0' } catch { return true }
}

export function setKeepSignedIn(on: boolean) {
  attempt(() => (on ? store('local')?.removeItem(FLAG_KEY) : store('local')?.setItem(FLAG_KEY, '0')))
  if (!on) forgetEmail()
}

export function rememberedEmail(): string {
  try { return store('local')?.getItem(EMAIL_KEY) ?? '' } catch { return '' }
}

export function rememberEmail(email: string) {
  if (keepsSignedIn() && email) attempt(() => store('local')?.setItem(EMAIL_KEY, email))
}

export function forgetEmail() {
  attempt(() => store('local')?.removeItem(EMAIL_KEY))
}

/**
 * Storage adapter for the Supabase auth client: writes the session to localStorage or sessionStorage
 * depending on the choice above, and reads from whichever holds it.
 */
export const authStorage: WebStorage = {
  getItem(key) {
    try { return store('local')?.getItem(key) ?? store('session')?.getItem(key) ?? null } catch { return null }
  },
  setItem(key, value) {
    const keep = keepsSignedIn()
    attempt(() => {
      store(keep ? 'local' : 'session')?.setItem(key, value)
      store(keep ? 'session' : 'local')?.removeItem(key)
    })
  },
  removeItem(key) {
    attempt(() => store('local')?.removeItem(key))
    attempt(() => store('session')?.removeItem(key))
  },
}
