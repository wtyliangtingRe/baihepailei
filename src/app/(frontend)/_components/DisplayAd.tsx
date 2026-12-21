'use client'

import { useEffect, useRef } from 'react'

import { publicOrigin } from '../_lib/discovery'
import AdPreferences from './AdPreferences'

const desktop = { key: '2e3ca42da7c7051f86b8b0c4359be108', format: 'iframe', height: 90, width: 728, params: {} }
const mobile = { key: '4703270898c910a5b5553c23585ef872', format: 'iframe', height: 50, width: 320, params: {} }

function Banner() {
  const slot = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = slot.current
    if (!host || window.location.origin !== publicOrigin || window.location.pathname !== '/') return

    // Load just one correctly sized banner. Do not refresh ads on scroll or when the
    // window grows. If it shrinks past the current size, never crop the creative.
    let current: typeof desktop | undefined
    let near = !('IntersectionObserver' in window)
    function show(container: HTMLElement) {
      if (!container.isConnected) return
      const width = container.clientWidth
      if (current && width >= current.width) return
      const unit = !near || width < mobile.width ? undefined : width >= desktop.width ? desktop : mobile
      if (current === unit) return
      current = unit
      container.replaceChildren()
      if (!unit) return

      // Keep both parts of the publisher tag together in the page body. The
      // provider creates its own iframe and uses the current script's parent.
      const options = document.createElement('script')
      options.text = 'atOptions = ' + JSON.stringify(unit) + ';'
      const loader = document.createElement('script')
      loader.async = false
      loader.setAttribute('data-cfasync', 'false')
      loader.src = 'https://bauval.org/22/' + unit.key
      loader.onerror = () => {
        if (loader.parentNode === container) container.replaceChildren()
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
      resize.disconnect()
      viewport?.disconnect()
      host.replaceChildren()
    }
  }, [])

  return (
    <div className="banner-placement">
      <span>广告</span>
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
