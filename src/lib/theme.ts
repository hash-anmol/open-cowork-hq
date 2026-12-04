import { useCallback, useEffect, useState } from 'react'

export type ThemePref = 'light' | 'dark' | 'auto'
export type Theme = 'light' | 'dark'
const KEY = 'hq-theme'

export const getPref = (): ThemePref => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto'
  }
}
const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
export const resolveTheme = (p: ThemePref): Theme => (p === 'auto' ? (systemDark() ? 'dark' : 'light') : p)

export function applyTheme(p: ThemePref) {
  const t = resolveTheme(p)
  document.documentElement.dataset.theme = t
  // the browser bar / installed-app title bar follows the theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#1f2859' : '#4c78ee')
  return t
}

/** The chosen preference (light, dark, or follow the device) and the theme it resolves to right now. */
export function useTheme() {
  const [pref, setPrefState] = useState<ThemePref>(getPref)
  const [theme, setTheme] = useState<Theme>(() => resolveTheme(getPref()))

  useEffect(() => {
    const sync = () => {
      const p = getPref()
      setPrefState(p)
      setTheme(applyTheme(p))
    }
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    mq?.addEventListener('change', sync)
    window.addEventListener('hq-theme', sync)
    window.addEventListener('storage', sync)
    return () => {
      mq?.removeEventListener('change', sync)
      window.removeEventListener('hq-theme', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const setPref = useCallback((p: ThemePref) => {
    try {
      if (p === 'auto') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, p)
    } catch {
      /* private mode: the choice lasts until reload */
    }
    window.dispatchEvent(new Event('hq-theme'))
  }, [])
  const toggle = useCallback(() => setPref(resolveTheme(getPref()) === 'dark' ? 'light' : 'dark'), [setPref])
  return { pref, theme, setPref, toggle }
}
