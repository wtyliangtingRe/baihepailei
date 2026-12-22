'use client'

import { useEffect, useRef, useState } from 'react'

import { publicOrigin } from '../_lib/discovery'
import AdPreferences from './AdPreferences'

const desktop = { key: '2e3ca42da7c7051f86b8b0c4359be108', format: 'iframe', height: 90, width: 728, params: {} }
const mobile = { key: '4703270898c910a5b5553c23585ef872', format: 'iframe', height: 50, width: 320, params: {} }

const notices = {
  ready: '',
  loading: '正在加载…',
  empty: '暂时没有可显示的广告',
  failed: '广告加载失败',
  narrow: '当前窗口宽度不足，无法显示横幅',
}

function Banner() {
  const slot = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<keyof typeof notices | 'shown'>('ready')

  useEffect(() => {
    const host = slot.current
    if (!host || window.location.origin !== publicOrigin || window.location.pathname !== '/') return

    // Load just one correctly sized banner. Do not refresh ads on scroll or when the
    // window grows. If it shrinks past the current size, never crop the creative.
    let current: typeof desktop | undefined
    let near = !('IntersectionObserver' in window)
    let timer: number | undefined
    let pending: keyof typeof notices = 'ready'

    // The loader can succeed with an empty response. Watch the actual space
    // occupied by the banner, without inspecting the cross-origin frame.
    function measure(container: HTMLElement) {
      const shown = current && container.clientHeight >= current.height
      setStatus(shown ? 'shown' : pending)
    }

    function show(container: HTMLElement) {
      if (!container.isConnected) return
      const width = container.clientWidth
      if (current && width >= current.width) return measure(container)
      const unit = !near || width < mobile.width ? undefined : width >= desktop.width ? desktop : mobile
      window.clearTimeout(timer)
      current = unit
      container.replaceChildren()
      if (!unit) {
        setStatus(width < mobile.width ? 'narrow' : 'ready')
        return
      }

      // Keep both parts of the publisher tag together in the page body. The
      // provider creates its own iframe and uses the current script's parent.
      const options = document.createElement('script')
      options.text = 'atOptions = ' + JSON.stringify(unit) + ';'
      const loader = document.createElement('script')
      loader.async = false
      loader.setAttribute('data-cfasync', 'false')
      loader.src = 'https://bauval.org/22/' + unit.key
      pending = 'loading'
      setStatus(pending)
      // This deadline changes only the notice. Late creatives still render.
      timer = window.setTimeout(() => {
        pending = 'empty'
        measure(container)
      }, 10_000)
      loader.onerror = () => {
        if (loader.parentNode !== container) return
        window.clearTimeout(timer)
        container.replaceChildren()
        pending = 'failed'
        setStatus(pending)
      }
      container.append(options, loader)
    }

    const resize = new ResizeObserver(() => show(host))
    resize.observe(host)
    const viewport = near ? null : new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting
      if (near) show(host)
    }, { rootMargin: '180px 0px' })
    viewport?.observe(host)

    return () => {
      window.clearTimeout(timer)
      resize.disconnect()
      viewport?.disconnect()
      host.replaceChildren()
    }
  }, [])

  return (
    <div className="banner-placement" data-status={status}>
      <div className="banner-notice" role="status" aria-atomic="true">
        {status === 'shown' ? '广告' : (
          <>
            <span>已允许首页广告</span>
            {notices[status] && <span>{notices[status]}</span>}
          </>
        )}
      </div>
      <div className="banner-content" ref={slot} />
    </div>
  )
}

export default function DisplayAd() {
  return (
    <aside aria-label="广告" className="release-display-ad" data-ad-provider="adsterra">
      <AdPreferences><Banner /></AdPreferences>
    </aside>
  )
}
