import { createContext, useContext, useMemo, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { canvasToBlob, exportPng, renderToCanvas, trimTransparent } from '../../services/export'
import { collectFontUsage, embedBundledFont, embedGoogleFont } from '../../services/fonts'
import { copyImage, downloadImage, isIOS, shareImage } from '../../services/share'
import { useT } from '../../i18n'
import { useAppStore } from '../../store/useStore'
import { blurActiveEditable } from '../../utils/dom'
import { playDing } from '../../utils/sound'

// Read the export scale lazily at call time so it always reflects the latest store value.
function getScale(): number {
  return useAppStore.getState().export.scale
}

/**
 * Make sure every font used in the capture is inlined as data: URIs before we
 * rasterize. This is required on iOS Safari, which ignores fonts referenced by
 * url() inside the capture SVG — even same-origin bundled ones — and falls back
 * to Times New Roman otherwise. Bundled/private fonts get their local woff2
 * inlined; Google fonts (loaded via a cross-origin <link>) get fetched and
 * inlined the same way.
 */
async function ensureFontsEmbeddable(node: HTMLElement): Promise<void> {
  const { fonts, googleFonts } = useAppStore.getState()
  const bundled = new Map(fonts.map((f) => [f.family, f]))
  const jobs: Promise<void>[] = []
  for (const [family, weights] of collectFontUsage(node)) {
    const local = bundled.get(family)
    if (local) {
      jobs.push(embedBundledFont(local, [...weights]))
      continue
    }
    const meta = googleFonts.find((g) => g.family === family)
    const available = meta
      ? meta.variants.map((v) => parseInt(v, 10)).filter((n) => !Number.isNaN(n))
      : []
    const used = [...weights].filter((w) => !available.length || available.includes(w))
    const finalWeights = used.length
      ? used
      : available.length
        ? [available.includes(400) ? 400 : available[0]]
        : [400]
    jobs.push(embedGoogleFont(family, finalWeights))
  }
  await Promise.all(jobs)
}

interface ExportApi {
  busy: boolean
  ios: boolean
  onCopy: () => void
  onSave: () => void
  /** Show a short message in the shared toast. */
  notify: (msg: string) => void
}

const ExportCtx = createContext<ExportApi | null>(null)

export function useExport(): ExportApi {
  const ctx = useContext(ExportCtx)
  if (!ctx) throw new Error('useExport must be used inside <ExportProvider>')
  return ctx
}

/** Owns export state (busy + a single small toast) so Copy/Save can be triggered
 * from anywhere and share one toast. No preview modal — the toast is enough. */
export function ExportProvider({
  captureRef,
  children
}: {
  captureRef: RefObject<HTMLDivElement | null>
  children: ReactNode
}) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  const ios = isIOS()

  function flash(msg: string) {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2400)
  }

  async function onSave() {
    const node = captureRef.current
    if (!node || busy) return
    setBusy(true)
    setToast(t('export.rendering')) // persistent loading toast — iOS can lag before the save/share panel
    try {
      blurActiveEditable()
      await ensureFontsEmbeddable(node)
      const { blob } = await exportPng(node, { scale: getScale() })
      if (ios) {
        const shared = await shareImage(blob)
        if (!shared) {
          downloadImage(blob)
          flash(t('export.downloaded'))
          playDing()
        } else {
          setToast('') // native share sheet is now up
        }
      } else {
        downloadImage(blob)
        flash(t('export.downloaded'))
        playDing()
      }
    } catch (err) {
      console.error(err)
      flash(t('export.failed'))
    } finally {
      setBusy(false)
    }
  }

  // Copy must build the ClipboardItem synchronously inside the gesture (Safari).
  function onCopy() {
    const node = captureRef.current
    if (!node || busy) return
    setBusy(true)
    setToast(t('export.rendering')) // persistent loading toast until the copy resolves
    const scale = getScale()
    copyImage(async () => {
      blurActiveEditable()
      await ensureFontsEmbeddable(node)
      let canvas = await renderToCanvas(node, scale)
      canvas = trimTransparent(canvas, Math.round(scale))
      return canvasToBlob(canvas)
    })
      .then((ok) => {
        flash(ok ? t('export.copied') : t('export.copyFail'))
        if (ok) playDing()
      })
      .finally(() => setBusy(false))
  }

  const api = useMemo<ExportApi>(() => ({ busy, ios, onCopy, onSave, notify: flash }), [busy, ios])

  return (
    <ExportCtx.Provider value={api}>
      {children}
      {toast &&
        createPortal(
          <div className="export-overlay">
            <div className="toast">{toast}</div>
          </div>,
          document.body
        )}
    </ExportCtx.Provider>
  )
}
