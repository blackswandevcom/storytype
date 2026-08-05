import { useEffect, useMemo } from 'react'
import { DotsThreeOutline } from '@phosphor-icons/react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { useAppStore } from '../store/useStore'
import { ensureBundledFont, ensureGoogleFont } from '../services/fonts'
import { setFontFamily } from '../editor/styleCommands'
import { useT } from '../i18n'
import type { FontEntry } from '../types'

interface Chip {
  family: string
  label: string
  source: 'bundled' | 'google'
  entry?: FontEntry
}

/** Mobile-only horizontal strip of font chips docked at the bottom. Each chip
 *  renders its own name in its own typeface; tapping applies it instantly with
 *  no menu. The ••• chip opens the full font browser. */
export function FontStrip() {
  const [editor] = useLexicalComposerContext()
  const lang = useAppStore((s) => s.lang)
  const fonts = useAppStore((s) => s.fonts)
  const favorites = useAppStore((s) => s.favorites)
  const current = useAppStore((s) => s.selection.fontFamily)
  const setSelection = useAppStore((s) => s.setSelection)
  const markLoaded = useAppStore((s) => s.markLoaded)
  const setFontModalOpen = useAppStore((s) => s.setFontModalOpen)
  const t = useT()

  const chips = useMemo<Chip[]>(() => {
    const bundled = new Set(fonts.map((f) => f.family))
    const list: Chip[] = fonts.map((f) => ({
      family: f.family,
      label: (lang === 'fa' && f.displayName.fa) || f.displayName.en,
      source: 'bundled',
      entry: f
    }))
    // Starred Google fonts the user pinned — append after the curated set.
    for (const fam of favorites) {
      if (bundled.has(fam)) continue
      list.push({ family: fam, label: fam, source: 'google' })
    }
    return list
  }, [fonts, favorites, lang])

  // Warm up any starred Google fonts so their chip previews render in-face.
  useEffect(() => {
    for (const c of chips) {
      if (c.source === 'google') ensureGoogleFont(c.family).catch(() => {})
    }
  }, [chips])

  function pick(c: Chip) {
    setFontFamily(editor, c.family)
    setSelection({ fontFamily: c.family })
    const ensure = c.source === 'bundled' && c.entry ? ensureBundledFont(c.entry) : ensureGoogleFont(c.family)
    ensure.then(() => markLoaded(c.family)).catch(() => {})
  }

  return (
    <div className="fontstrip" role="tablist" aria-label={t('text.font')}>
      <div className="fontstrip-scroll">
        {chips.map((c) => (
          <button
            key={c.source + '-' + c.family}
            type="button"
            className={c.family === current ? 'fchip active' : 'fchip'}
            style={{ fontFamily: `'${c.family}', 'Vazirmatn', sans-serif` }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(c)}
            title={c.label}
          >
            {c.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="fchip fchip-more"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setFontModalOpen(true)}
        aria-label={t('font.all2')}
      >
        <DotsThreeOutline size={20} weight="fill" />
      </button>
    </div>
  )
}
