import { useCallback, useRef, useState } from 'react'
import type { DesignDoc, DesignElement, PhotoEl } from '../../lib/design'

/** Design state with undo/redo. Rapid edits (slider drags) are coalesced into one step. */
export function useDesign(initial: DesignDoc) {
  const [doc, setDoc] = useState(initial)
  const past = useRef<DesignDoc[]>([])
  const future = useRef<DesignDoc[]>([])
  const lastCommit = useRef(0)
  const [, bump] = useState(0)
  const dirty = useRef(false)

  const commit = useCallback((next: DesignDoc | ((d: DesignDoc) => DesignDoc), coalesce = false) => {
    setDoc((cur) => {
      const value = typeof next === 'function' ? next(cur) : next
      if (value === cur) return cur
      const now = Date.now()
      if (!(coalesce && now - lastCommit.current < 600)) {
        past.current.push(cur)
        if (past.current.length > 80) past.current.shift()
      }
      lastCommit.current = now
      future.current = []
      dirty.current = true
      return value
    })
    bump((n) => n + 1)
  }, [])

  const updateElement = useCallback((id: string, patch: Partial<DesignElement>, coalesce = false) => {
    commit((d) => ({ ...d, elements: d.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as DesignElement) : e)) }), coalesce)
  }, [commit])

  const addElement = useCallback((el: DesignElement) => {
    commit((d) => ({ ...d, elements: [...d.elements, el] }))
  }, [commit])

  const removeElement = useCallback((id: string) => {
    commit((d) => {
      const removed = d.elements.find((e) => e.id === id)
      let elements = d.elements.filter((e) => e.id !== id)
      if (removed?.type === 'photo') {
        // keep photo slots numbered 0..n-1 so layouts, duplicates and the booth still line up
        const order = elements.filter((e): e is PhotoEl => e.type === 'photo').sort((a, b) => a.slot - b.slot).map((e) => e.id)
        elements = elements.map((e) => (e.type === 'photo' ? { ...e, slot: order.indexOf(e.id) } : e))
      }
      return { ...d, elements }
    })
  }, [commit])

  const reorder = useCallback((id: string, dir: 'up' | 'down' | 'top' | 'bottom') => {
    commit((d) => {
      const els = [...d.elements]
      const i = els.findIndex((e) => e.id === id)
      if (i < 0) return d
      const [el] = els.splice(i, 1)
      const to = dir === 'top' ? els.length : dir === 'bottom' ? 0 : dir === 'up' ? Math.min(els.length, i + 1) : Math.max(0, i - 1)
      els.splice(to, 0, el)
      return { ...d, elements: els }
    })
  }, [commit])

  const undo = useCallback(() => {
    const prev = past.current.pop()
    if (!prev) return
    setDoc((cur) => { future.current.push(cur); return prev })
    bump((n) => n + 1)
  }, [])
  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next) return
    setDoc((cur) => { past.current.push(cur); return next })
    bump((n) => n + 1)
  }, [])

  return {
    doc, commit, updateElement, addElement, removeElement, reorder, undo, redo,
    canUndo: past.current.length > 0, canRedo: future.current.length > 0,
    isDirty: () => dirty.current, markClean: () => { dirty.current = false },
    reset: (d: DesignDoc) => { past.current = []; future.current = []; setDoc(d); dirty.current = false },
  }
}
