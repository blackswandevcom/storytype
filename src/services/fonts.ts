// Font loading: bundled manifest + Google Fonts catalog + runtime registration.
//
// Golden rules from research:
//  - Declare fonts as real CSS @font-face rules (same-origin) so the rasterizer
//    can embed them; also force-load + await document.fonts.ready before render.
//  - Google-served fonts are cross-origin: they display fine but may not embed
//    cleanly on export (we surface that caveat in the UI).

import type {
  FontEntry,
  FontFileEntry,
  FontManifest,
  GoogleFontMeta,
  GoogleFontsCatalog
} from '../types'

const BASE = import.meta.env.BASE_URL // e.g. "/storytype/"

export async function loadManifest(): Promise<FontEntry[]> {
  const res = await fetch(`${BASE}fonts/fonts.json`)
  if (!res.ok) throw new Error(`fonts.json not found (${res.status})`)
  const data = (await res.json()) as FontManifest
  const fonts = data.fonts ?? []
  // Private/licensed fonts (commercial families) live in a gitignored manifest
  // that only exists in the cPanel build — never in the public GitHub repo.
  // Load it opportunistically; a 404 on the public build is expected and silent.
  const priv = await loadPrivateManifest()
  return priv.length ? [...priv, ...fonts] : fonts
}

async function loadPrivateManifest(): Promise<FontEntry[]> {
  try {
    const res = await fetch(`${BASE}fonts/private.json`)
    if (!res.ok) return []
    const data = (await res.json()) as FontManifest
    return data.fonts ?? []
  } catch {
    return []
  }
}

export async function loadGoogleCatalog(): Promise<GoogleFontMeta[]> {
  try {
    const res = await fetch(`${BASE}data/google-fonts.json`)
    if (!res.ok) return []
    const data = (await res.json()) as GoogleFontsCatalog
    return data.items ?? []
  } catch {
    return []
  }
}

function formatKeyword(f: FontFileEntry['format']): string {
  return f === 'ttf' ? 'truetype' : f === 'woff' ? 'woff' : 'woff2'
}

// Standard unicode-ranges (matching Google Fonts' subset boundaries) so a
// family's Persian and Latin files can coexist and merge for mixed text.
const SUBSET_RANGE: Record<string, string> = {
  arabic:
    'U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE70-FEFF',
  latin:
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2212,U+2215,U+FEFF,U+FFFD'
}

function rangeFor(f: FontFileEntry): string {
  const r = f.unicodeRange ?? (f.subset ? SUBSET_RANGE[f.subset] : '')
  return r ? `unicode-range:${r};` : ''
}

// A variable font's real axis range can be e.g. 100..1000, but the rasterizer's
// @font-face parser only understands 2-3 digit range values and clamps them to
// [100,900]. Given "100 1000" it fails to see a range at all, reads it as the
// single weight 100, and then drops the face from the export because the text
// asks for 700 — so the PNG silently falls back to Vazirmatn. Emitting a
// clamped [100,900] range keeps rendering identical (the app never offers a
// weight outside it) while staying parseable.
const WEIGHT_MIN = 100
const WEIGHT_MAX = 900

function clampWeight(n: number): number {
  return Math.max(WEIGHT_MIN, Math.min(WEIGHT_MAX, Math.round(n)))
}

function faceWeight(font: FontEntry, file: FontFileEntry): string {
  const wght = font.axes?.find((a) => a.tag === 'wght')
  if (!(font.variable && wght)) return String(file.weight)
  const min = clampWeight(wght.min)
  const max = Math.max(min, clampWeight(wght.max))
  return `${min} ${max}`
}

/** Rewrite `font-weight: <a> <b>` ranges in third-party CSS to a parseable form. */
function normalizeFaceWeights(css: string): string {
  return css.replace(/font-weight:\s*(\d+)\s+(\d+)\s*;/gi, (_m, a: string, b: string) => {
    const min = clampWeight(parseInt(a, 10))
    const max = Math.max(min, clampWeight(parseInt(b, 10)))
    return `font-weight:${min} ${max};`
  })
}

const injected = new Set<string>()

/** Inlined (data: URI) faces per family, replayed straight into the capture. */
const embeddedCss = new Map<string, string>()

function injectFaceCss(key: string, css: string) {
  const el = document.createElement('style')
  el.setAttribute('data-font', key)
  el.textContent = css
  document.head.appendChild(el)
  if (key.startsWith('embed:')) embeddedCss.set(key.slice('embed:'.length), css)
}

/**
 * The inlined @font-face rules for `families`.
 *
 * The rasterizer finds fonts by scanning stylesheets and filtering them, and
 * that filtering has silently dropped faces more than once — the PNG then falls
 * back to a default font even though the page looks right. Handing it these
 * rules directly makes the capture deterministic instead.
 */
export function embeddedFaceCssFor(families: Iterable<string>): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const family of families) {
    if (seen.has(family)) continue
    seen.add(family)
    const css = embeddedCss.get(family)
    if (css) out.push(css)
  }
  return out.join('\n')
}

/** Register a bundled/url font via @font-face and force-load it. Idempotent. */
export async function ensureBundledFont(font: FontEntry): Promise<void> {
  if (!injected.has(font.family)) {
    const css = font.files
      .map((f) => {
        const url = /^https?:/.test(f.src) ? f.src : `${BASE}${f.src}`
        const range = rangeFor(f)
        return `@font-face{font-family:'${font.family}';src:url('${url}') format('${formatKeyword(
          f.format
        )}');font-weight:${faceWeight(font, f)};font-style:${f.style};font-display:swap;${range}}`
      })
      .join('\n')
    injectFaceCss(font.family, css)
    injected.add(font.family)
  }
  await Promise.all(
    font.files.map((f) =>
      document.fonts.load(
        `${f.style === 'italic' ? 'italic ' : ''}${f.weight} 48px '${font.family}'`
      )
    )
  ).catch(() => {})
  await document.fonts.ready
}

/** Load a Google font family at runtime via the keyless css2 endpoint. */
export async function ensureGoogleFont(
  family: string,
  weights: number[] = [400, 700]
): Promise<void> {
  const id = 'gf-' + family.replace(/\s+/g, '-')
  if (!document.getElementById(id)) {
    const link = document.createElement('link')
    link.id = id
    link.rel = 'stylesheet'
    link.href = `https://fonts.googleapis.com/css2?family=${family.replace(
      /\s+/g,
      '+'
    )}:wght@${weights.join(';')}&display=swap`
    document.head.appendChild(link)
  }
  await Promise.all(
    weights.map((w) => document.fonts.load(`${w} 48px '${family}'`))
  ).catch(() => {})
  await document.fonts.ready
}

// --- Export embedding ------------------------------------------------------
// The rasterizer (snapdom / html-to-image) captures by serializing the DOM into
// an SVG <foreignObject> and drawing that to a canvas. Two problems:
//
//  1. Google fonts load via a CROSS-ORIGIN <link> to fonts.googleapis.com, whose
//     @font-face rules the rasterizer can't read.
//  2. iOS Safari does NOT apply fonts referenced by url() inside the SVG image —
//     even SAME-ORIGIN bundled ones — so the PNG falls back to Times New Roman.
//
// Fix for both: fetch the woff2 binaries and inject a same-origin <style> with
// the fonts inlined as data: URIs. Once the bytes live in the @font-face rule
// itself, every rasterizer on every platform bakes them in. So we embed BOTH
// Google fonts (CORS-enabled fetch) and bundled/private fonts (local fetch).

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

const embedded = new Map<string, Promise<void>>()

/**
 * Inline a bundled/private/url font as data: URIs so it embeds on export even on
 * iOS Safari (which ignores url()-referenced fonts inside the capture SVG).
 * Embeds every file whose weight is used (both Arabic + Latin subsets so mixed
 * text keeps working), falling back to the whole family if nothing matches.
 */
export function embedBundledFont(font: FontEntry, weights: number[] = [400, 700]): Promise<void> {
  const uniq = [...new Set(weights)].sort((a, b) => a - b)
  const key = `bundled:${font.family}:${uniq.join(',')}`
  const cached = embedded.get(key)
  if (cached) return cached
  const run = (async () => {
    let files = font.files.filter((f) => uniq.includes(f.weight))
    if (!files.length) files = font.files.filter((f) => f.weight === 400)
    if (!files.length) files = font.files
    const rules = await Promise.all(
      files.map(async (f) => {
        const url = /^https?:/.test(f.src) ? f.src : `${BASE}${f.src}`
        const buf = await fetch(url).then((r) => r.arrayBuffer())
        const data = `data:font/woff2;base64,${arrayBufferToBase64(buf)}`
        return `@font-face{font-family:'${font.family}';src:url('${data}') format('${formatKeyword(
          f.format
        )}');font-weight:${faceWeight(font, f)};font-style:${f.style};font-display:swap;${rangeFor(
          f
        )}}`
      })
    )
    injectFaceCss(`embed:${font.family}`, rules.join('\n'))
    await Promise.all(
      files.map((f) =>
        document.fonts.load(
          `${f.style === 'italic' ? 'italic ' : ''}${f.weight} 48px '${font.family}'`
        )
      )
    ).catch(() => {})
    await document.fonts.ready
  })().catch((err) => {
    embedded.delete(key)
    console.warn('[export] bundled font embed failed for', font.family, err)
  })
  embedded.set(key, run)
  return run
}

/** Inline a Google font same-origin (as data: URIs) so it embeds on export. */
export function embedGoogleFont(family: string, weights: number[] = [400, 700]): Promise<void> {
  const uniq = [...new Set(weights)].sort((a, b) => a - b)
  const key = `${family}:${uniq.join(',')}`
  const cached = embedded.get(key)
  if (cached) return cached
  const run = (async () => {
    const enc = family.replace(/\s+/g, '+')
    const withWeights = `https://fonts.googleapis.com/css2?family=${enc}:wght@${uniq.join(
      ';'
    )}&display=swap`
    const bare = `https://fonts.googleapis.com/css2?family=${enc}&display=swap`
    let css = ''
    try {
      const r = await fetch(withWeights)
      css = r.ok ? await r.text() : await (await fetch(bare)).text()
    } catch {
      css = await (await fetch(bare)).text()
    }
    const urls = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(
      (m) => m[1]
    )
    const pairs = await Promise.all(
      urls.map(async (u) => {
        const buf = await fetch(u).then((r) => r.arrayBuffer())
        return [u, `data:font/woff2;base64,${arrayBufferToBase64(buf)}`] as const
      })
    )
    for (const [u, data] of pairs) css = css.split(u).join(data)
    injectFaceCss(`embed:${family}`, normalizeFaceWeights(css))
    await Promise.all(uniq.map((w) => document.fonts.load(`${w} 48px '${family}'`))).catch(() => {})
    await document.fonts.ready
  })().catch((err) => {
    // Don't cache a failure — allow a later export to retry.
    embedded.delete(key)
    console.warn('[export] font embed failed for', family, err)
  })
  embedded.set(key, run)
  return run
}

/** Map each font-family used inside `node` to the set of font-weights it uses. */
export function collectFontUsage(node: HTMLElement): Map<string, Set<number>> {
  const usage = new Map<string, Set<number>>()
  const add = (el: Element) => {
    const cs = getComputedStyle(el)
    const first = (cs.fontFamily || '').split(',')[0].trim().replace(/^["']|["']$/g, '')
    if (!first) return
    const weight = parseInt(cs.fontWeight, 10) || 400
    if (!usage.has(first)) usage.set(first, new Set())
    usage.get(first)!.add(weight)
  }
  add(node)
  node.querySelectorAll('*').forEach(add)
  return usage
}
