'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

import { publicOrigin } from '../_lib/discovery'

const preferenceKey = 'baihepailei-adsterra-v1'
const promptKey = 'baihepailei-adsterra-prompt-seen'
// The original "allow" was explicitly limited to the homepage.
type Choice = 'allow' | 'decline' | 'home' | 'site'
type Placement = 'home' | 'verdict'
type Preferences = {
  choice: Choice | null | undefined
  temporary: boolean
  save: (next: Choice) => void
}

const Consent = createContext<Preferences | null>(null)

function savedChoice() {
  try {
    const value = window.localStorage.getItem(preferenceKey)
    if (value === 'allow' || value === 'decline' || value === 'home' || value === 'site') return value
  } catch {
    // Storage can be unavailable. Never assume that the visitor opted in.
  }
  return null
}

function promptedInThisTab() {
  try {
    return window.sessionStorage.getItem(promptKey) === '1'
  } catch {
    return false
  }
}

// A single preference drives the notice, settings and every slot, even during
// client-side navigation and when local storage is unavailable.
export function AdConsentProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState<Choice | null>()
  const [temporary, setTemporary] = useState(false)

  useEffect(() => {
    function sync() {
      setChoice(savedChoice())
      setTemporary(false)
    }
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key === preferenceKey) sync()
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) sync()
    }
    sync()
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [])

  function save(next: Choice) {
    try {
      window.localStorage.setItem(preferenceKey, next)
      setTemporary(false)
    } catch {
      setTemporary(true)
    }
    setChoice(next)
  }

  return (
    <Consent.Provider value={{ choice, temporary, save }}>
      {children}
      {choice === null && <FirstVisitNotice save={save} />}
    </Consent.Provider>
  )
}

function FirstVisitNotice({ save }: Pick<Preferences, 'save'>) {
  const pathname = usePathname()
  const [entry] = useState(pathname)
  const [open, setOpen] = useState(() =>
    typeof window !== 'undefined' && window.location.origin === publicOrigin &&
    pathname !== '/privacy' && !promptedInThisTab()
  )

  // The privacy page already offers all choices. Leaving the first page or
  // closing the notice skips the question for this tab without opting in.
  useEffect(() => {
    if (!open) return
    if (pathname !== entry) {
      setOpen(false)
      return
    }
    try {
      window.sessionStorage.setItem(promptKey, '1')
    } catch {
      // A blocked store must never enable ads.
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) setOpen(false)
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [entry, open, pathname])

  if (!open || pathname !== entry) return null
  return (
    <aside className="banner-choice consent-notice" aria-labelledby="consent-heading">
      <div className="consent-copy">
        <strong id="consent-heading">允许首页和作品页展示横幅广告吗？</strong>
        <p>广告支持本站运营。Adsterra 及合作方可能用 Cookie、IP 地址和设备信息投放和统计广告。</p>
      </div>
      <div className="consent-controls">
        <Link href="/privacy#advertising">隐私设置</Link>
        <div className="banner-actions">
          <button type="button" onClick={() => save('decline')}>不允许</button>
          <button type="button" onClick={() => save('site')}>允许</button>
        </div>
      </div>
      <button type="button" className="consent-close" aria-label="暂时关闭，保持广告关闭" onClick={() => setOpen(false)}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 3l10 10M13 3L3 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </aside>
  )
}

export default function AdPreferences({ placement, children }: { placement?: Placement; children?: ReactNode }) {
  const preferences = useContext(Consent)
  if (!preferences || preferences.choice === undefined) return null
  const { choice, temporary, save } = preferences
  if (placement) {
    return choice === 'site' || (placement === 'home' && (choice === 'home' || choice === 'allow')) ? children : null
  }

  return (
    <div className="banner-choice">
      <p role="status">
        当前选择为{choice === 'site' ? '允许首页和作品页广告' : choice === 'home' || choice === 'allow' ? '仅允许首页广告' : choice === 'decline' ? '不允许广告' : '尚未选择，广告关闭'}。
        {temporary && '浏览器无法保存选择，本次更改只在当前页面生效。'}
      </p>
      <div className="banner-actions" role="group" aria-label="广告设置">
        <button type="button" aria-pressed={choice === 'decline'} onClick={() => save('decline')}>不允许</button>
        <button type="button" aria-pressed={choice === 'home' || choice === 'allow'} onClick={() => save('home')}>仅首页</button>
        <button type="button" aria-pressed={choice === 'site'} onClick={() => save('site')}>首页和作品页</button>
      </div>
    </div>
  )
}
