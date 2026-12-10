import type { AssetRef, DesignDoc } from './design'
import type { ProjectKind } from './types'

/**
 * In-memory hand-off between the booth / creator / room and the editor.
 * Deliberately not persisted: unsaved photos never leave this browser tab.
 */
export interface Draft {
  doc: DesignDoc
  title: string
  kind: ProjectKind
  roomId?: string | null
  tray?: AssetRef[]
  backTo?: string
}

let current: Draft | null = null
export const draftStore = {
  set(d: Draft) { current = d },
  get() { return current },
  clear() { current = null },
}
