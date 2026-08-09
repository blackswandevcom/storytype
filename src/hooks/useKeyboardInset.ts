import { useEffect } from 'react'

/**
 * Publish the on-screen keyboard's height as the `--kb` CSS variable so the
 * bottom-docked bars can sit above it.
 *
 * iOS Safari shrinks only the *visual* viewport when the keyboard opens — the
 * layout viewport (and therefore `100dvh`) stays full height — so a bar pinned
 * to the bottom ends up hidden behind the keyboard. `visualViewport` is the
 * only reliable way to learn the real inset.
 */
export function useKeyboardInset(): void {
  useEffect(() => {
    const vv = window.visualViewport
    const root = document.documentElement
    if (!vv) return

    let frame = 0
    const apply = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // Space hidden below the visual viewport = keyboard (plus any toolbar).
        const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
        // Ignore hairline rounding so the bar doesn't jitter while scrolling.
        const open = inset > 24
        root.style.setProperty('--kb', open ? `${Math.round(inset)}px` : '0px')
        // iOS draws the autocorrect / spell-check bar *above* the keyboard and
        // it is not part of visualViewport, so the bars need extra clearance.
        if (open) root.setAttribute('data-kb', 'open')
        else root.removeAttribute('data-kb')
      })
    }

    apply()
    vv.addEventListener('resize', apply)
    vv.addEventListener('scroll', apply)
    return () => {
      cancelAnimationFrame(frame)
      vv.removeEventListener('resize', apply)
      vv.removeEventListener('scroll', apply)
      root.style.removeProperty('--kb')
      root.removeAttribute('data-kb')
    }
  }, [])
}
