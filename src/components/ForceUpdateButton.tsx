import { useState } from 'react'
import { ArrowClockwise } from '@phosphor-icons/react'
import { useT } from '../i18n'

/**
 * Drop the service worker and every cached asset, then reload from the network.
 * The PWA normally self-updates on next launch; this is the manual escape hatch
 * when a device is stuck on an old build.
 */
async function forceUpdate(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map((r) => r.unregister()))
    }
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
    }
  } catch (err) {
    console.warn('[update] force refresh cleanup failed', err)
  }
  // Cache-bust the document itself so iOS doesn't serve it from the HTTP cache.
  const url = new URL(window.location.href)
  url.searchParams.set('v', String(Date.now()))
  window.location.replace(url.toString())
}

export function ForceUpdateButton() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  return (
    <div className="update-block">
      <button
        type="button"
        className="btn-wide"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void forceUpdate()
        }}
      >
        <ArrowClockwise size={16} weight="bold" />
        <span>{busy ? t('update.working') : t('update.force')}</span>
      </button>
      <span className="update-version">
        v{__APP_VERSION__} · {__BUILD_ID__}
      </span>
    </div>
  )
}
