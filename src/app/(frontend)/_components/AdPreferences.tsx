'use client'

import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'

const preferenceKey = 'baihepailei-adsterra-v1'
type Choice = 'allow' | 'decline'

function savedChoice() {
  try {
    const value = window.localStorage.getItem(preferenceKey)
    if (value === 'allow' || value === 'decline') return value
  } catch {
    // Storage can be unavailable. Never assume that the visitor opted in.
  }
  return null
}

export default function AdPreferences({ children }: { children?: ReactNode }) {
  const [choice, setChoice] = useState<Choice | null>()
  const [temporary, setTemporary] = useState(false)
  const isPlacement = children !== undefined

  useEffect(() => {
    function sync() {
      setChoice(savedChoice())
      setTemporary(false)
    }
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key === preferenceKey) sync()
    }
    sync()
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', sync)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', sync)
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

  if (choice === undefined) return null
  if (isPlacement && choice) return choice === 'allow' ? children : null

  return (
    <div className="banner-choice">
      <div>
        {isPlacement ? (
          <>
            <strong>允许首页显示横幅广告吗？</strong>
            <p>Adsterra 及其合作方可能使用 Cookie、IP 地址和设备信息来展示广告并统计效果。你可以随时在<Link href="/privacy#advertising">隐私设置</Link>中更改选择。</p>
          </>
        ) : (
          <p role="status">
            当前选择为{choice === 'allow' ? '允许广告' : choice === 'decline' ? '不允许广告' : '尚未选择，广告关闭'}。
            {temporary && '浏览器无法保存选择，本次更改只在当前页面生效。'}
          </p>
        )}
      </div>
      <div className="banner-actions" role="group" aria-label="首页广告设置">
        <button type="button" aria-pressed={choice === 'decline'} onClick={() => save('decline')}>不允许</button>
        <button type="button" aria-pressed={choice === 'allow'} onClick={() => save('allow')}>允许</button>
      </div>
    </div>
  )
}
