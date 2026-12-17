import { reactive } from 'vue'

type User = { displayName?: string; onPremisesSamAccountName?: string; mail?: string }

const userStore = reactive({ user: null as User | null })

vi.mock('@opencloud-eu/web-pkg', () => ({
  defineWebApplication: (app: unknown) => app,
  useUserStore: () => userStore
}))

import app from '../../src/index'

const setup = () => (app as { setup: () => { appInfo: { id: string } } }).setup()

describe('euro-office-desktop', () => {
  let execCommand: ReturnType<typeof vi.fn<(command: string, arg: string) => void>>

  beforeEach(() => {
    execCommand = vi.fn<(command: string, arg: string) => void>()
    userStore.user = null
    window.__ocEuroOfficeDesktopAnnounced = undefined
    window.AscDesktopEditor = { execCommand }
  })

  it('registers the app but does nothing outside the desktop shell', () => {
    window.AscDesktopEditor = undefined
    userStore.user = { displayName: 'Alice' } as User

    expect(setup().appInfo.id).toBe('euro-office-desktop')
    expect(execCommand).not.toHaveBeenCalled()
  })

  it('announces the portal once when the user is already known', () => {
    userStore.user = { displayName: 'Alice', onPremisesSamAccountName: 'alice' } as User

    setup()

    expect(execCommand).toHaveBeenCalledTimes(1)
    const [command, payload] = execCommand.mock.calls[0]
    expect(command).toBe('portal:login')
    expect(JSON.parse(payload)).toEqual({
      displayName: 'Alice',
      domain: window.location.origin,
      provider: 'opencloud'
    })
  })

  it('waits for the user to arrive, then announces exactly once', async () => {
    setup()
    expect(execCommand).not.toHaveBeenCalled()

    userStore.user = { displayName: 'Alice' } as User
    await nextTicks()
    expect(execCommand).toHaveBeenCalledTimes(1)

    userStore.user = { displayName: 'Someone Else' } as User
    await nextTicks()
    expect(execCommand).toHaveBeenCalledTimes(1)
  })

  it('falls back to the account name when the display name is missing', () => {
    userStore.user = { onPremisesSamAccountName: 'alice' } as User

    setup()

    expect(JSON.parse(execCommand.mock.calls[0][1]).displayName).toBe('alice')
  })

  it('never includes an email field in the payload', () => {
    userStore.user = { displayName: 'Alice', mail: 'alice@example.org' } as User

    setup()

    expect(JSON.parse(execCommand.mock.calls[0][1])).not.toHaveProperty('email')
  })

  describe('server icon', () => {
    const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>'
    let link: HTMLLinkElement

    beforeEach(() => {
      link = document.createElement('link')
      link.rel = 'icon'
      link.href = '/themes/opencloud/assets/favicon.svg'
      document.head.appendChild(link)
    })

    afterEach(() => {
      link.remove()
      vi.unstubAllGlobals()
    })

    const stubFetch = (body: string, type: string, ok = true) =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok, blob: async () => new Blob([body], { type }) }))
      )

    it('announces again with the favicon as a data URI', async () => {
      stubFetch(SVG, 'image/svg+xml; charset=utf-8')
      userStore.user = { displayName: 'Alice' } as User

      setup()
      await vi.waitFor(() => expect(execCommand).toHaveBeenCalledTimes(2))

      const payload = JSON.parse(execCommand.mock.calls[1][1])
      expect(payload).toMatchObject({ displayName: 'Alice', provider: 'opencloud' })
      expect(payload.icon).toBe('data:image/svg+xml;base64,' + btoa(SVG))
    })

    it('sends no icon for other types, errors or large files', async () => {
      for (const [body, type, ok] of [
        ['<html/>', 'text/html', true],
        [SVG, 'image/svg+xml', false],
        ['x'.repeat(50 * 1024), 'image/png', true]
      ] as const) {
        execCommand.mockClear()
        window.__ocEuroOfficeDesktopAnnounced = undefined
        stubFetch(body, type, ok)
        userStore.user = { displayName: 'Alice' } as User

        setup()
        await nextTicks()
        await nextTicks()

        expect(execCommand).toHaveBeenCalledTimes(1)
      }
    })
  })
})

const nextTicks = () => new Promise((resolve) => setTimeout(resolve, 0))
