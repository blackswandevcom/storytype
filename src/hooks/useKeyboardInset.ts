import { useEffect } from 'react'

/**
 * Keep the app inside the part of the screen the user can see.
 *
 * iOS Safari does not resize the page when the keyboard opens: it shrinks the
 * *visual* viewport and may also pan it (`offsetTop`), which pushed the whole
 * app above the visible area. While the keyboard is open the app is pinned to
 * the visual viewport through `--vvt` (top) and `--vvh` (height), so the canvas
 * and the bars always share the visible space. `--kb` is the hidden strip at
 * the bottom of the layout viewport, for `position: fixed` sheets.
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const vv = window.visualViewport
    const root = document.documentElement
    if (!vv) return

    const clear = () => {
      for (const p of ['--vvt', '--vvh', '--kb']) root.style.removeProperty(p)
      root.removeAttribute('data-kb')
    }
    let frame = 0
    const apply = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // Compare heights only: once iOS has panned, `offsetTop` can equal the
        // keyboard's height, and subtracting it made the keyboard look closed.
        const hidden = root.clientHeight - vv.height
        if (hidden < 120 || vv.scale > 1.01) {
          clear()
          return
        }
        // The page itself never scrolls; undo iOS's scroll-into-view.
        if (window.scrollY) window.scrollTo(0, 0)
        root.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`)
        root.style.setProperty('--vvh', `${Math.round(vv.height)}px`)
        root.style.setProperty('--kb', `${Math.max(0, Math.round(hidden - vv.offsetTop))}px`)
        root.setAttribute('data-kb', 'open')
      })
    }

    apply()
    vv.addEventListener('resize', apply)
    vv.addEventListener('scroll', apply)
    return () => {
      cancelAnimationFrame(frame)
      vv.removeEventListener('resize', apply)
      vv.removeEventListener('scroll', apply)
      clear()
    }
  }, [])
}
