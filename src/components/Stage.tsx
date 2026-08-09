import { useEffect, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getRoot } from 'lexical'
import { useAppStore } from '../store/useStore'
import { hexToRgba } from '../utils/color'
import { useT } from '../i18n'
import { SelectionStatePlugin } from '../editor/SelectionStatePlugin'
import { setFontSize } from '../editor/styleCommands'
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

export function Stage({ captureRef }: { captureRef: RefObject<HTMLDivElement | null> }) {
  const block = useAppStore((s) => s.block)
  const base = useAppStore((s) => s.base)
  const stage = useAppStore((s) => s.stage)
  const [editor] = useLexicalComposerContext()
  const selection = useAppStore((s) => s.selection)
  const setSelection = useAppStore((s) => s.setSelection)
  const t = useT()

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

  const boxStyle: CSSProperties = {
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
    marginTop: -ink.top,
    marginBottom: -ink.bottom,
    fontFamily: `'${base.fontFamily}', 'Vazirmatn', sans-serif`,
    fontSize: base.fontSize,
    color: base.color,
    lineHeight: block.lineHeight,
    letterSpacing: block.letterSpacing,
    textAlign: block.textAlign,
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
    <div className="stage">
      <div className="stage-scroll">
        <div
          className={stage.bg === 'checker' ? 'stage-bg checker' : 'stage-bg'}
          style={bgColor ? { backgroundColor: bgColor } : undefined}
          aria-hidden="true"
        />
        <div className="capture" ref={captureRef}>
          <div className="text-box" style={boxStyle}>
            <RichTextPlugin
              contentEditable={
                <ContentEditable
                  className={`editable ${dirClass}${block.gradientEnabled ? ' has-gradient' : ''}`}
                  style={editableStyle}
                  aria-label="Story text"
                />
              }
              placeholder={<div className="editable-placeholder">{t('placeholder')}</div>}
              ErrorBoundary={LexicalErrorBoundary}
            />
          </div>
        </div>
      </div>
      <HistoryPlugin />
      <SelectionStatePlugin />
      <VerticalSlider
        value={selection.fontSize}
        min={3}
        max={280}
        suffix="px"
        onChange={(v) => {
          setFontSize(editor, v)
          setSelection({ fontSize: v })
        }}
      />
    </div>
  )
}
