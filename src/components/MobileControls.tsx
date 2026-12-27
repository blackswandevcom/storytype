import { useEffect } from 'react'
import type { ReactNode } from 'react'
import {
  Copy,
  X,
  TextAa,
  Rows,
  PaintBucket,
  Square,
  TextT,
  Stack,
  Circle,
  Checkerboard,
  Bookmarks,
  GearSix,
  Translate,
  DownloadSimple,
  ArrowCounterClockwise
} from '@phosphor-icons/react'
import { useT } from '../i18n'
import { useAppStore } from '../store/useStore'
import type { Lang } from '../store/useStore'
import { Seg } from './ui'
import { QualityContent } from './QualityButton'
import { ForceUpdateButton } from './ForceUpdateButton'
import { useResetStyles } from '../hooks/useResetStyles'
import { blurActiveEditable } from '../utils/dom'
import { useExport } from './export/ExportProvider'
import { TextSection } from './sections/TextSection'
import { LayoutSection } from './sections/LayoutSection'
import { ColorFillSection } from './sections/ColorFillSection'
import { BoxSection } from './sections/BoxSection'
import { ShadowSection } from './sections/ShadowSection'
import { DropShadowSection } from './sections/DropShadowSection'
import { OutlineSection } from './sections/OutlineSection'
import { CanvasSection } from './sections/CanvasSection'
import { PresetsSection } from './sections/PresetsSection'

const SZ = 19

interface DockItem {
  key: string
  icon: ReactNode
  label: string
  content?: ReactNode
  onActivate?: () => void
}

function LanguageContent() {
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  return (
    <div className="quality-content">
      <Seg<Lang>
        options={[
          { value: 'fa', label: 'فارسی' },
          { value: 'en', label: 'English' }
        ]}
        value={lang}
        onChange={setLang}
      />
    </div>
  )
}

/** Quality + app/update maintenance, grouped under the gear. */
function SettingsContent() {
  const t = useT()
  return (
    <div className="settings-content">
      <div className="settings-group">
        <div className="settings-label">{t('export.resolution')}</div>
        <QualityContent />
      </div>
      <div className="settings-group">
        <div className="settings-label">{t('update.title')}</div>
        <ForceUpdateButton />
      </div>
    </div>
  )
}

/**
 * Mobile toolbar: a always-visible horizontal dock of setting groups sitting
 * directly above the font strip. Tapping a group opens a panel between the canvas
 * and the dock, so the artwork stays visible while it is adjusted.
 */
export function MobileControls() {
  const t = useT()
  const { busy, ios, onCopy, onSave } = useExport()
  const resetStyles = useResetStyles()
  const openKey = useAppStore((s) => s.panel)
  const setOpenKey = useAppStore((s) => s.setPanel)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenKey(null)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      setOpenKey(null)
    }
  }, [setOpenKey])

  const items: DockItem[] = [
    { key: 'text', icon: <TextAa size={SZ} />, label: t('section.text'), content: <TextSection /> },
    { key: 'layout', icon: <Rows size={SZ} />, label: t('section.layout'), content: <LayoutSection /> },
    { key: 'colorFill', icon: <PaintBucket size={SZ} />, label: t('section.colorFill'), content: <ColorFillSection /> },
    { key: 'box', icon: <Square size={SZ} />, label: t('section.box'), content: <BoxSection /> },
    { key: 'textShadow', icon: <TextT size={SZ} />, label: t('section.textShadow'), content: <ShadowSection /> },
    { key: 'dropShadow', icon: <Stack size={SZ} />, label: t('section.dropShadow'), content: <DropShadowSection /> },
    { key: 'outline', icon: <Circle size={SZ} />, label: t('section.outline'), content: <OutlineSection /> },
    { key: 'canvas', icon: <Checkerboard size={SZ} />, label: t('section.canvas'), content: <CanvasSection /> },
    { key: 'presets', icon: <Bookmarks size={SZ} />, label: t('section.presets'), content: <PresetsSection /> },
    { key: 'language', icon: <Translate size={SZ} />, label: t('language'), content: <LanguageContent /> },
    { key: 'settings', icon: <GearSix size={SZ} />, label: t('dock.label'), content: <SettingsContent /> },
    { key: 'save', icon: <DownloadSimple size={SZ} />, label: ios ? t('export.saveIos') : t('export.save'), onActivate: onSave },
    { key: 'reset', icon: <ArrowCounterClockwise size={SZ} />, label: t('reset'), onActivate: resetStyles }
  ]

  const active = openKey ? items.find((i) => i.key === openKey) : null

  return (
    <>
      {active?.content && (
        <section className="msheet" aria-label={active.label}>
          <div className="msheet-head">
            <span className="msheet-title">{active.label}</span>
            <button
              type="button"
              className="msheet-close"
              onClick={() => setOpenKey(null)}
              aria-label={t('export.close')}
            >
              <X size={14} weight="bold" />
            </button>
          </div>
          <div className="msheet-body">{active.content}</div>
        </section>
      )}

      <nav className="mdock" aria-label={t('dock.label')}>
        <div className="mdock-scroll">
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              className={openKey === it.key ? 'mdock-item active' : 'mdock-item'}
              title={it.label}
              aria-label={it.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (it.onActivate) {
                  it.onActivate()
                  setOpenKey(null)
                } else {
                  // A panel and the keyboard do not fit on a phone together.
                  blurActiveEditable()
                  setOpenKey(openKey === it.key ? null : it.key)
                }
              }}
            >
              {it.icon}
              <span className="mdock-label">{it.label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mdock-copy"
          disabled={busy}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onCopy}
          aria-label={t('export.copy')}
          title={t('export.copy')}
        >
          <Copy size={20} weight="bold" />
        </button>
      </nav>
    </>
  )
}
