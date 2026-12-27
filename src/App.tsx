import { useEffect, useRef } from 'react'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import type { InitialConfigType } from '@lexical/react/LexicalComposer'
import { theme } from './editor/theme'
import { Stage } from './components/Stage'
import { Controls } from './components/Controls'
import { QualityButton } from './components/QualityButton'
import { AboutButton } from './components/AboutButton'
import { ResetButton } from './components/ResetButton'
import { Logo } from './components/Logo'
import { Seg } from './components/ui'
import { ExportProvider } from './components/export/ExportProvider'
import { ExportBar } from './components/export/ExportActions'
import { MobileControls } from './components/MobileControls'
import { FontStrip } from './components/FontStrip'
import { FontModal } from './components/FontModal'
import { UpdatePrompt } from './components/UpdatePrompt'
import { useAppStore } from './store/useStore'
import type { Lang } from './store/useStore'
import { useT } from './i18n'
import { ensureBundledFont, loadGoogleCatalog, loadManifest } from './services/fonts'
import { useIsMobile } from './hooks/useIsMobile'
import { useKeyboardInset } from './hooks/useKeyboardInset'

const initialConfig: InitialConfigType = {
  namespace: 'StoryType',
  theme,
  onError(error) {
    console.error(error)
  }
}

export default function App() {
  const captureRef = useRef<HTMLDivElement | null>(null)
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const setFonts = useAppStore((s) => s.setFonts)
  const setGoogleFonts = useAppStore((s) => s.setGoogleFonts)
  const setFontsReady = useAppStore((s) => s.setFontsReady)
  const markLoaded = useAppStore((s) => s.markLoaded)
  const setPanel = useAppStore((s) => s.setPanel)
  const isMobile = useIsMobile()
  useKeyboardInset()

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr'
  }, [lang])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const fonts = await loadManifest()
        if (!alive) return
        setFonts(fonts)
        await Promise.all(
          fonts
            .filter((f) => f.source === 'bundled')
            .map(async (f) => {
              await ensureBundledFont(f)
              markLoaded(f.family)
            })
        )
        if (alive) setFontsReady(true)
      } catch (e) {
        console.error('Failed to load bundled fonts', e)
      }
      const catalog = await loadGoogleCatalog()
      if (alive) setGoogleFonts(catalog)
    })()
    return () => {
      alive = false
    }
  }, [setFonts, setGoogleFonts, setFontsReady, markLoaded])

  const langSeg = (
    <Seg<Lang>
      options={[
        { value: 'fa', label: 'فا' },
        { value: 'en', label: 'EN' }
      ]}
      value={lang}
      onChange={setLang}
    />
  )

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div className="app">
        <header className="topbar" onClick={() => setPanel(null)}>
          <div className="brand">
            <Logo />
            <div className="brand-text">
              <h1>StoryType</h1>
            </div>
          </div>
          <div className="topbar-actions">
            <AboutButton />
          </div>
        </header>

        <main className={isMobile ? 'workspace workspace-mobile' : 'workspace'}>
          <ExportProvider captureRef={captureRef}>
            <Stage captureRef={captureRef} />
            {isMobile ? (
              // One bottom stack: settings panel, tool dock, then the font strip.
              // The canvas takes the space that is left, so the text stays in view.
              <div className="mbottom">
                <MobileControls />
                <FontStrip />
              </div>
            ) : (
              <aside className="panel">
                <div className="panel-toolbar">
                  {langSeg}
                  <span className="spacer" />
                  <QualityButton />
                  <ResetButton />
                </div>
                <div className="panel-scroll">
                  <Controls />
                  <div className="app-footer">
                    <a href="https://amirhp.com" target="_blank" rel="noreferrer">
                      Amirhossein Hosseinpour
                    </a>
                    <span>
                      v{__APP_VERSION__} · build {__BUILD_ID__}
                    </span>
                  </div>
                </div>
                <ExportBar />
              </aside>
            )}
          </ExportProvider>
        </main>
        <FontModal />
        <UpdatePrompt />
      </div>
    </LexicalComposer>
  )
}
