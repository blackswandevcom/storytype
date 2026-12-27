import { useEffect } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getRoot, $getSelection, $isRangeSelection, COMMAND_PRIORITY_HIGH, PASTE_COMMAND } from 'lexical'
import type { LexicalEditor } from 'lexical'

/** Insert plain text at the caret, or at the end when nothing is being edited. */
export function insertText(editor: LexicalEditor, raw: string): void {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '')
  if (!text) return
  editor.update(() => {
    const sel = $getSelection()
    const target = $isRangeSelection(sel) ? sel : $getRoot().selectEnd()
    target.insertRawText(text)
  })
}

/** Paste as plain text: the look comes from StoryType, never from the page the text was copied from. */
export function PastePlugin() {
  const [editor] = useLexicalComposerContext()
  useEffect(
    () =>
      editor.registerCommand(
        PASTE_COMMAND,
        (event) => {
          const text = 'clipboardData' in event ? event.clipboardData?.getData('text/plain') : ''
          if (!text) return false
          event.preventDefault()
          insertText(editor, text)
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
    [editor]
  )
  return null
}
