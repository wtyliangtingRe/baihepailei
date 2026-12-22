'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'

const preferenceKey = 'baihepailei-adsterra-v1'
const promptKey = 'baihepailei-adsterra-prompt-seen'
// The original "allow" was explicitly limited to the homepage.
type Choice = 'allow' | 'decline' | 'home' | 'site'
type Placement = 'home' | 'verdict'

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

export default function AdPreferences({ placement, children }: { placement?: Placement; children?: ReactNode }) {
  const [choice, setChoice] = useState<Choice | null>()
  const [temporary, setTemporary] = useState(false)
  const prompt = useRef<HTMLDivElement>(null)
  const extension = placement === 'verdict' && choice === 'allow'
  const offer = Boolean(placement && (choice === null || extension))

  useEffect(() => {
    function sync() {
      const saved = savedChoice()
      const needsPrompt = !saved || (placement === 'verdict' && saved === 'allow')
      setChoice(placement && needsPrompt && promptedInThisTab() ? undefined : saved)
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
  }, [placement])

  // Suppress repeated questions only after the prompt actually came into view.
  // Skipping it never grants permission. Privacy settings stay available.
  useEffect(() => {
    if (!offer || !prompt.current || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.5) return
      observer.disconnect()
      try {
        window.sessionStorage.setItem(promptKey, '1')
      } catch {
        // Storage is optional for browsing.
      }
    }, { threshold: 0.5 })
    observer.observe(prompt.current)
    return () => observer.disconnect()
  }, [offer])

  function save(next: Choice) {
    try {
      window.localStorage.setItem(preferenceKey, next)
      setTemporary(false)
    } catch {
      setTemporary(true)
    }
    setChoice(next)
  }

  if (choice === undefined) return null
  if (placement && !offer) {
    return choice === 'site' || (placement === 'home' && (choice === 'home' || choice === 'allow')) ? children : null
  }

  return (
    <div className="banner-choice" ref={prompt}>
      <div>
        {placement ? (
          <>
            <strong>{extension ? '已允许首页广告，作品页也允许吗？' : '允许首页和作品页展示横幅广告吗？'}</strong>
            <p>Adsterra 及合作方可能使用 Cookie、IP 地址和设备信息投放广告并统计效果。<Link href="/privacy#advertising">隐私设置</Link></p>
          </>
        ) : (
          <p role="status">
            当前选择为{choice === 'site' ? '允许首页和作品页广告' : choice === 'home' || choice === 'allow' ? '仅允许首页广告' : choice === 'decline' ? '不允许广告' : '尚未选择，广告关闭'}。
            {temporary && '浏览器无法保存选择，本次更改只在当前页面生效。'}
          </p>
        )}
      </div>
      <div className="banner-actions" role="group" aria-label="广告设置">
        {!extension && <button type="button" aria-pressed={choice === 'decline'} onClick={() => save('decline')}>不允许</button>}
        {(!placement || extension) && <button type="button" aria-pressed={choice === 'home' || choice === 'allow'} onClick={() => save('home')}>仅首页</button>}
        <button type="button" aria-pressed={choice === 'site'} onClick={() => save('site')}>{placement ? '允许' : '首页和作品页'}</button>
      </div>
    </div>
  )
}
