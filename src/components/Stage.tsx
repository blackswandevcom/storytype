import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ClipboardText } from '@phosphor-icons/react'
import { $getRoot } from 'lexical'
import { useAppStore } from '../store/useStore'
import { hexToRgba } from '../utils/color'
import { useT } from '../i18n'
import { SelectionStatePlugin } from '../editor/SelectionStatePlugin'
import { MAX_FONT_SIZE, MIN_FONT_SIZE, setFontSize } from '../editor/styleCommands'
import { useCanvasGestures } from '../hooks/useCanvasGestures'
import { insertText, PastePlugin } from '../editor/PastePlugin'
import { useExport } from './export/ExportProvider'
import { VerticalSlider } from './ui'

const SOLID: Record<string, string> = { dark: '#0b0b0f', light: '#e9e9ee' }

/**
 * A line box reserves far more room above the glyphs than below them — fonts
 * declare a tall ascent to leave space for Persian/Arabic diacritics — so a box
 * with symmetric padding looks noticeably top-heavy (measured 8–29px of skew at
 * 72px). Measure that dead space above and below the ink so it can be cancelled
 * out with negative margins, leaving the padding the user chose as the padding
 * they actually see on all four sides.
 */
function useInkOffset(
  family: string,
  size: number,
  weight: number,
  lineHeight: number,
  text: string
) {
  const [ink, setInk] = useState({ top: 0, bottom: 0 })
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        await document.fonts.ready
      } catch {
        /* metrics are still worth measuring */
      }
      // Let the new text/size lay out before reading rects back.
      await new Promise((r) => requestAnimationFrame(() => r(null)))
      if (!alive) return
      const ctx = document.createElement('canvas').getContext('2d')
      if (!ctx) return
      ctx.font = `${weight} ${size}px '${family}', 'Vazirmatn', sans-serif`

      // Measure the real glyphs: Persian text sits well below the font's
      // declared ascent, so a generic sample badly under-reads the gap.
      const lines = (text || 'س').split('\n')
      const first = ctx.measureText(lines[0] || 'س')
      const last = ctx.measureText(lines[lines.length - 1] || 'س')
      const fontAsc = first.fontBoundingBoxAscent
      const fontDesc = last.fontBoundingBoxDescent
      if (!fontAsc || !Number.isFinite(fontAsc)) return

      // Where the browser actually put the inline boxes. Reading this from the
      // DOM rather than recomputing half-leading keeps us honest — the two
      // disagreed by ~30px in testing. Both rects are border-box based, so this
      // is independent of the margins we then apply (no feedback loop).
      const editable = document.querySelector<HTMLElement>('.editable')
      if (!editable) return
      const range = document.createRange()
      range.selectNodeContents(editable)
      const rr = range.getBoundingClientRect()
      const er = editable.getBoundingClientRect()
      if (!rr.height || !er.height) return

      setInk({
        top: rr.top - er.top + (fontAsc - first.actualBoundingBoxAscent),
        bottom: er.bottom - rr.bottom + (fontDesc - last.actualBoundingBoxDescent)
      })
    })()
    return () => {
      alive = false
    }
  }, [family, size, weight, lineHeight, text])
  return ink
}

/**
 * While typing, shift the text just enough to keep the caret on the visible part
 * of the canvas (long text, or a canvas made small by the keyboard).
 */
function useCaretFollow(
  stageRef: RefObject<HTMLDivElement | null>,
  editing: boolean,
  deps: unknown[]
) {
  const [shift, setShift] = useState({ x: 0, y: 0 })
  const current = useRef(shift)
  current.current = shift
  useLayoutEffect(() => {
    if (!editing) {
      setShift({ x: 0, y: 0 })
      return
    }
    const follow = () => {
      const stage = stageRef.current?.getBoundingClientRect()
      const sel = window.getSelection()
      if (!stage || !sel?.focusNode || !stageRef.current?.contains(sel.focusNode)) return
      const range = document.createRange()
      range.setStart(sel.focusNode, sel.focusOffset)
      let r = range.getBoundingClientRect()
      if (!r.height) {
        const el = sel.focusNode instanceof Element ? sel.focusNode : sel.focusNode.parentElement
        if (!el) return
        r = el.getBoundingClientRect()
      }
      const old = current.current
      // How far the caret, without the present shift, is outside the canvas.
      const fit = (from: number, to: number, lo: number, hi: number) =>
        to - from > hi - lo || to > hi ? hi - to : from < lo ? lo - from : 0
      const M = 14
      const x = fit(r.left - old.x, r.right - old.x, stage.left + M, stage.right - M)
      const y = fit(r.top - old.y, r.bottom - old.y, stage.top + M, stage.bottom - M)
      if (Math.abs(x - old.x) > 1 || Math.abs(y - old.y) > 1) setShift({ x, y })
    }
    const frame = requestAnimationFrame(follow)
    document.addEventListener('selectionchange', follow)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', follow)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, ...deps])
  return shift
}

export function Stage({ captureRef }: { captureRef: RefObject<HTMLDivElement | null> }) {
  const block = useAppStore((s) => s.block)
  const base = useAppStore((s) => s.base)
  const stage = useAppStore((s) => s.stage)
  const [editor] = useLexicalComposerContext()
  const selection = useAppStore((s) => s.selection)
  const setSelection = useAppStore((s) => s.setSelection)
  const pos = useAppStore((s) => s.pos)
  const panel = useAppStore((s) => s.panel)
  const t = useT()
  const stageRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const { guides, handlers } = useCanvasGestures(editor, stageRef, editing)

  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const bgColor =
    stage.bg === 'custom' ? stage.color : stage.bg === 'checker' ? undefined : SOLID[stage.bg]

  // Track the live text so the ink measurement follows what is really drawn.
  const [text, setText] = useState('')
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState }) => {
        editorState.read(() => setText($getRoot().getTextContent()))
      }),
    [editor]
  )

  const ink = useInkOffset(
    selection.fontFamily,
    selection.fontSize,
    selection.fontWeight,
    block.lineHeight,
    text
  )

  const shift = useCaretFollow(stageRef, editing, [text, size, pos, ink, selection.fontSize])
  // The canvas shrinks for the keyboard or a panel; keep the text's centre on it.
  const clamp = (v: number, half: number) => Math.max(-half, Math.min(half, v))
  const empty = !text
  const x = (empty ? 0 : clamp(pos.x, Math.max(0, size.w / 2 - 16))) + shift.x
  const y = (empty ? 0 : clamp(pos.y, Math.max(0, size.h / 2 - 28))) + shift.y

  const { notify } = useExport()
  async function onPaste() {
    try {
      const clip = await navigator.clipboard.readText()
      if (clip.trim()) insertText(editor, clip)
      else notify(t('paste.empty'))
    } catch {
      // The browser refused, or the user dismissed its own Paste prompt.
      notify(t('paste.fail'))
    }
  }

  const boxStyle: CSSProperties = {
    // On the box, not the editable: Lexical clears the editable's own text-align.
    textAlign: block.textAlign,
    background: block.boxEnabled ? hexToRgba(block.boxColor, block.boxAlpha) : 'transparent',
    padding: block.boxEnabled ? block.boxPadding : 0,
    borderRadius: block.boxRadius,
    border:
      block.boxEnabled && block.borderWidth > 0
        ? `${block.borderWidth}px solid ${block.borderColor}`
        : undefined,
    filter: block.dropEnabled
      ? `drop-shadow(${block.dropX}px ${block.dropY}px ${block.dropBlur}px ${hexToRgba(
          block.dropColor,
          block.dropAlpha
        )})`
      : undefined
  }

  const editableStyle: CSSProperties = {
    // Cancel the line box's dead space so the box hugs the glyphs evenly.
    // (Empty: just cancel the padding of `.stage.empty .editable`.)
    marginTop: empty ? -28 : -ink.top,
    marginBottom: empty ? -28 : -ink.bottom,
    fontFamily: `'${base.fontFamily}', 'Vazirmatn', sans-serif`,
    fontSize: base.fontSize,
    color: base.color,
    lineHeight: block.lineHeight,
    letterSpacing: block.letterSpacing,
    ...(block.gradientEnabled
      ? {
          backgroundImage: `linear-gradient(${block.gradientAngle}deg, ${block.gradientFrom}, ${block.gradientTo})`,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          color: 'transparent'
        }
      : {})
  }

  const dirClass =
    block.direction === 'rtl' ? 'dir-rtl' : block.direction === 'ltr' ? 'dir-ltr' : 'dir-auto'

  return (
    <div className={`stage${editing ? ' editing' : ''}${empty ? ' empty' : ''}`} ref={stageRef} {...handlers}>
      <div
        className={stage.bg === 'checker' ? 'stage-bg checker' : 'stage-bg'}
        style={bgColor ? { backgroundColor: bgColor } : undefined}
        aria-hidden="true"
      />
      {guides.x && <div className="guide guide-x" />}
      {guides.y && <div className="guide guide-y" />}
      <div
        className="mover"
        style={{ transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))` }}
      >
        <div className="capture" ref={captureRef}>
          <div className="text-box" style={boxStyle}>
            <RichTextPlugin
              contentEditable={
                <ContentEditable
                  className={`editable ${dirClass}${block.gradientEnabled ? ' has-gradient' : ''}`}
                  style={editableStyle}
                  aria-label="Story text"
                  onFocus={() => setEditing(true)}
                  onBlur={() => setEditing(false)}
                />
              }
              placeholder={<div className="editable-placeholder">{t('placeholder')}</div>}
              ErrorBoundary={LexicalErrorBoundary}
            />
          </div>
        </div>
        {empty && !panel && (
          <button
            type="button"
            className="paste-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onPaste}
          >
            <ClipboardText size={18} />
            {t('paste')}
          </button>
        )}
        {/* Outside .capture, so the frame is never part of the exported image. */}
        {text.trim() && !editing && !panel && (
          <div className="frame" aria-hidden="true">
            {['nw', 'ne', 'sw', 'se'].map((c) => (
              <span key={c} className={`handle handle-${c}`} />
            ))}
          </div>
        )}
      </div>
      <HistoryPlugin />
      <PastePlugin />
      <SelectionStatePlugin />
      <VerticalSlider
        value={selection.fontSize}
        min={MIN_FONT_SIZE}
        max={MAX_FONT_SIZE}
        suffix="px"
        onChange={(v) => {
          setFontSize(editor, v)
          setSelection({ fontSize: v })
        }}
      />
    </div>
  )
}
