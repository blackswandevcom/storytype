import { CaretDown } from '@phosphor-icons/react'
import { useAppStore } from '../store/useStore'

/** The font control shown in the panel: a button that opens the shared, app-level
 *  <FontModal>. The modal itself is mounted once (see App) and driven by store
 *  state, so the mobile quick-switch strip can open the same browser. */
export function FontPicker() {
  const current = useAppStore((s) => s.selection.fontFamily)
  const setOpen = useAppStore((s) => s.setFontModalOpen)

  return (
    <div className="fontpicker">
      <button
        type="button"
        className="font-trigger"
        style={{ fontFamily: `'${current}', 'Vazirmatn', sans-serif` }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(true)}
      >
        <span className="font-trigger-name">{current}</span>
        <span className="font-trigger-caret">
          <CaretDown size={14} />
        </span>
      </button>
    </div>
  )
}
