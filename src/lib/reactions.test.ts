import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REACTION_IDS, QUICK_REACTIONS, PRESET_STAMPS, isValidReaction, makeStamp, tallyReactions } from './reactions'
import { STICKER_MAP } from './stickers'

const sql = readFileSync(resolve(__dirname, '../../supabase/migrations/20261211000001_message_booth.sql'), 'utf8')

describe('reactions', () => {
  it('match the allowlist enforced by the database', () => {
    const fn = sql.slice(sql.indexOf('function public.valid_reaction'))
    const list = fn.slice(fn.indexOf('array['), fn.indexOf(']);'))
    const ids = [...list.matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
    expect([...ids].sort()).toEqual([...REACTION_IDS].sort())
  })

  it('every sticker reaction exists in the sticker set', () => {
    for (const id of REACTION_IDS.filter((x) => !x.startsWith('doodle-'))) expect(STICKER_MAP.has(id), id).toBe(true)
  })

  it('quick reactions and preset stamps are all valid', () => {
    for (const id of QUICK_REACTIONS) expect(isValidReaction(id)).toBe(true)
    for (const s of PRESET_STAMPS) expect(isValidReaction(makeStamp(s)!)).toBe(true)
  })

  it('makes stamps the database accepts and refuses junk', () => {
    expect(makeStamp('love you!')).toBe('stamp:LOVE YOU!')
    expect(makeStamp('<script>')).toBe('stamp:SCRIPT')
    expect(makeStamp('ab   cd')).toBe('stamp:AB CD')
    expect(makeStamp('   ')).toBeNull()
    expect(makeStamp('🙂🙂')).toBeNull()
    expect(makeStamp('a very long stamp text')!.length).toBe(16)
    expect(isValidReaction('stamp:   ')).toBe(false)
    expect(isValidReaction('stamp:lower')).toBe(false)
    expect(isValidReaction('unknown')).toBe(false)
  })

  it('tallies reactions per id and marks mine', () => {
    const t = tallyReactions([
      { reaction: 'heart', user_id: 'a' }, { reaction: 'star', user_id: 'b' }, { reaction: 'heart', user_id: 'b' },
    ], 'b')
    expect(t).toEqual([
      { id: 'heart', count: 2, mine: true, users: ['a', 'b'] },
      { id: 'star', count: 1, mine: true, users: ['b'] },
    ])
  })
})
