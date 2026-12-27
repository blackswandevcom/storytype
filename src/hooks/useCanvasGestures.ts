import { useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import type { LexicalEditor } from 'lexical'
import { useAppStore } from '../store/useStore'
import { clearSelection, readFontSizes, scaleFontSizes } from '../editor/styleCommands'
import type { FontSizes } from '../editor/styleCommands'

const TAP_SLOP = 6
const SNAP = 7

interface Gesture {
  mode: 'move' | 'resize' | 'pinch'
  started: boolean
  startX: number
  startY: number
  posX: number
  posY: number
  /** Distance to the text's centre (resize) or between the fingers (pinch). */
  dist: number
  centerX: number
  centerY: number
  sizes: FontSizes
  time: number
  onText: boolean
}

const isControl = (t: Element) => !!t.closest('.vslider, .paste-btn')
const inText = (t: Element) => !!t.closest('.editable')

/** Put the caret where the user tapped, or at the end when they tapped beside the text. */
function startTyping(x: number, y: number, onBox: boolean): void {
  const editable = document.querySelector<HTMLElement>('.editable')
  if (!editable) return
  // The text ignores the pointer until it is being edited; make it hit-testable now.
  editable.style.pointerEvents = 'auto'
  let range: Range | null = onBox ? (document.caretRangeFromPoint?.(x, y) ?? null) : null
  editable.style.pointerEvents = ''
  if (!range || !editable.contains(range.startContainer)) {
    range = document.createRange()
    range.selectNodeContents(editable)
    range.collapse(false)
  }
  editable.focus({ preventScroll: true })
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

/**
 * Touch and mouse handling of the canvas:
 * drag = move the text, corner or pinch = resize it, tap = type / stop typing /
 * close the open settings panel.
 */
export function useCanvasGestures(
  editor: LexicalEditor,
  stageRef: RefObject<HTMLDivElement | null>,
  editing: boolean
) {
  const [guides, setGuides] = useState({ x: false, y: false })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<Gesture | null>(null)
  const moved = useRef(false)

  function begin(mode: Gesture['mode'], x: number, y: number, onText = false) {
    const { pos } = useAppStore.getState()
    const r = stageRef.current?.querySelector('.text-box')?.getBoundingClientRect()
    const centerX = r ? r.left + r.width / 2 : x
    const centerY = r ? r.top + r.height / 2 : y
    const pts = [...pointers.current.values()]
    gesture.current = {
      mode,
      started: false,
      startX: x,
      startY: y,
      posX: pos.x,
      posY: pos.y,
      centerX,
      centerY,
      dist: Math.max(
        8,
        mode === 'pinch'
          ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
          : Math.hypot(x - centerX, y - centerY)
      ),
      sizes: mode === 'move' ? [] : readFontSizes(editor),
      time: performance.now(),
      onText
    }
  }

  function onPointerDown(e: ReactPointerEvent) {
    const target = e.target as Element
    if (isControl(target) || (e.pointerType === 'mouse' && e.button !== 0)) return
    if (e.isPrimary) {
      pointers.current.clear()
      moved.current = false
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      moved.current = true
      begin('pinch', (a.x + b.x) / 2, (a.y + b.y) / 2)
      return
    }
    if (pointers.current.size > 2) return
    if (target.closest('.handle')) {
      begin('resize', e.clientX, e.clientY)
      return
    }
    // While typing, a mouse drag inside the text selects words as usual.
    const onText = editing && inText(target)
    if (onText && e.pointerType === 'mouse') return
    begin('move', e.clientX, e.clientY, onText)
  }

  function onPointerMove(e: ReactPointerEvent) {
    const g = gesture.current
    if (!g || !pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    let { clientX: x, clientY: y } = e
    const pts = [...pointers.current.values()]
    if (g.mode === 'pinch') {
      if (pts.length < 2) return
      x = (pts[0].x + pts[1].x) / 2
      y = (pts[0].y + pts[1].y) / 2
    } else if (!g.started) {
      if (Math.hypot(x - g.startX, y - g.startY) < TAP_SLOP) return
      // A long press inside the text is the system's own select / caret gesture.
      if (g.onText && performance.now() - g.time > 350) {
        gesture.current = null
        return
      }
    }
    if (!g.started) {
      g.started = true
      moved.current = true
      try {
        stageRef.current?.setPointerCapture(e.pointerId)
      } catch {
        /* the pointer is already gone */
      }
    }

    if (g.mode === 'resize') {
      scaleFontSizes(editor, g.sizes, Math.hypot(x - g.centerX, y - g.centerY) / g.dist)
      return
    }
    if (g.mode === 'pinch') {
      scaleFontSizes(editor, g.sizes, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) / g.dist)
    }
    const stage = stageRef.current?.getBoundingClientRect()
    if (!stage) return
    const limit = (v: number, half: number) => Math.max(-half, Math.min(half, v))
    let nx = limit(g.posX + x - g.startX, stage.width / 2 - 16)
    let ny = limit(g.posY + y - g.startY, stage.height / 2 - 16)
    const snapX = Math.abs(nx) < SNAP
    const snapY = Math.abs(ny) < SNAP
    if (snapX) nx = 0
    if (snapY) ny = 0
    setGuides({ x: snapX, y: snapY })
    useAppStore.getState().setPos({ x: Math.round(nx), y: Math.round(ny) })
  }

  function onPointerEnd(e: ReactPointerEvent) {
    pointers.current.delete(e.pointerId)
    gesture.current = null
    setGuides({ x: false, y: false })
  }

  // Keep the browser from selecting text or moving the focus on press.
  function onMouseDown(e: ReactMouseEvent) {
    const target = e.target as Element
    if (isControl(target) || (editing && inText(target))) return
    e.preventDefault()
  }

  function onClick(e: ReactMouseEvent) {
    const target = e.target as Element
    if (isControl(target)) return
    if (moved.current) {
      moved.current = false
      return
    }
    const { panel, setPanel } = useAppStore.getState()
    if (panel) {
      setPanel(null)
      clearSelection(editor)
      return
    }
    if (editing) {
      if (!inText(target)) {
        ;(document.activeElement as HTMLElement | null)?.blur()
        clearSelection(editor)
      }
      return
    }
    startTyping(e.clientX, e.clientY, !!target.closest('.text-box'))
  }

  return {
    guides,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onMouseDown,
      onClick
    }
  }
}
