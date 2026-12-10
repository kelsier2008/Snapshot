// Self-hosted fonts (SIL Open Font License, via Fontsource) — no third-party font CDN.
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/fraunces/400.css'
import '@fontsource/fraunces/400-italic.css'
import '@fontsource/fraunces/600.css'
import '@fontsource/fraunces/700.css'
import '@fontsource/fraunces/700-italic.css'
import '@fontsource/fraunces/900.css'
import '@fontsource/space-mono/400.css'
import '@fontsource/space-mono/700.css'
import '@fontsource/caveat/400.css'
import '@fontsource/caveat/700.css'
import '@fontsource/dm-serif-display/400.css'
import '@fontsource/permanent-marker/400.css'
import '@fontsource/pacifico/400.css'
import '@fontsource/homemade-apple/400.css'
import '@fontsource/press-start-2p/400.css'
import '@fontsource/dancing-script/400.css'
import '@fontsource/dancing-script/700.css'

const loaded = new Map<string, Promise<void>>()

/** Make sure a font face is ready before drawing it on a canvas. */
export function ensureFont(family: string, style = 'normal'): Promise<void> {
  const key = `${family}|${style}`
  let p = loaded.get(key)
  if (!p) {
    const weight = style.includes('bold') ? '700' : '400'
    const italic = style.includes('italic') ? 'italic ' : ''
    p = document.fonts.load(`${italic}${weight} 40px "${family}"`).then(() => undefined).catch(() => undefined)
    loaded.set(key, p)
  }
  return p
}
