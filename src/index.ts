import { defineWebApplication, useUserStore } from '@opencloud-eu/web-pkg'
import { watch } from 'vue'

// The Euro-Office desktop shell only lists a connected portal in its "Clouds"
// panel when the portal page itself announces the login via
// AscDesktopEditor.execCommand('portal:login', ...) — on Nextcloud a connector
// app does this. OpenCloud has no connector, so this extension fills that
// role. Outside the desktop shell (no window.AscDesktopEditor) it does nothing.

// Euro-Office takes an `icon` with portal:login only as an inline base64 image
// of these types and up to 64 KiB, see Euro-Office/desktop-apps (portal icon).
const ICON_TYPES = /^image\/(png|jpeg|gif|webp|svg\+xml)$/
const ICON_MAX_BYTES = 46 * 1024 // stays under 64 KiB once base64-encoded

// The page's favicon (the theme's, once the runtime has applied it) as a data URI
const faviconDataUri = async (): Promise<string | undefined> => {
  const href = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href
  if (!href) {
    return undefined
  }
  try {
    const res = await fetch(href, { credentials: 'same-origin' })
    const blob = await res.blob()
    // drop parameters such as "; charset=utf-8": Euro-Office expects the bare type
    const type = blob.type.split(';')[0].trim().toLowerCase()
    if (!res.ok || !ICON_TYPES.test(type) || blob.size > ICON_MAX_BYTES) {
      return undefined
    }
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined)
      reader.onerror = () => resolve(undefined)
      reader.readAsDataURL(new Blob([blob], { type }))
    })
  } catch {
    return undefined
  }
}

declare global {
  interface Window {
    AscDesktopEditor?: { execCommand: (command: string, arg: string) => void }
    __ocEuroOfficeDesktopAnnounced?: boolean
  }
}

export default defineWebApplication({
  setup() {
    if (window.AscDesktopEditor) {
      const userStore = useUserStore()

      const announce = (): boolean => {
        if (window.__ocEuroOfficeDesktopAnnounced) {
          return true
        }
        const user = userStore.user
        // Prefer the human-readable name: deployments that autoprovision from the
        // OIDC `sub` claim have opaque UUIDs as account names.
        const displayName = user?.displayName || user?.onPremisesSamAccountName
        if (!displayName) {
          return false
        }
        // Mirror the Nextcloud connector's payload exactly: displayName,
        // domain, provider — and nothing more. The start page's portal:login
        // handler compares an `email` field against the session's portal
        // model with no fallback on mismatch, so sending a real email
        // silently drops the event.
        const payload = { displayName, domain: window.location.origin, provider: 'opencloud' }
        window.AscDesktopEditor.execCommand('portal:login', JSON.stringify(payload))
        window.__ocEuroOfficeDesktopAnnounced = true

        // Then the server's own icon for the Clouds list. Desktop builds that
        // don't know the field ignore this second announcement.
        void faviconDataUri().then((icon) => {
          if (icon) {
            window.AscDesktopEditor?.execCommand(
              'portal:login',
              JSON.stringify({ ...payload, icon })
            )
          }
        })
        return true
      }

      // The user lands in the store shortly after the OIDC callback, so watch
      // for it instead of assuming it is present at app boot.
      if (!announce()) {
        const stop = watch(
          () => userStore.user,
          () => {
            if (announce()) {
              stop()
            }
          }
        )
      }
    }

    return {
      appInfo: {
        id: 'euro-office-desktop',
        name: 'Euro-Office Desktop'
      }
    }
  }
})
