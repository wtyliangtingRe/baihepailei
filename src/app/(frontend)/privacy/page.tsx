import type { Metadata } from 'next'
import Link from 'next/link'

import AdPreferences from '../_components/AdPreferences'

export const metadata: Metadata = { title: '隐私政策' }

export default function PrivacyPage() {
  return (
    <main className="page collection-page">
      <header className="page-heading collection-heading">
        <h1>隐私政策</h1>
      </header>

      <section className="detail-card">
        <h2>浏览与反馈</h2>
        <p>网站将你选择的日间或夜间主题保存在当前浏览器中。通过邮件或第三方表单提交反馈时，收件方会收到你主动填写的资料。外部服务按各自的隐私政策处理数据。</p>
      </section>

      <section className="detail-card" id="advertising">
        <h2>横幅广告与隐私设置</h2>
        <p>首页和部分已评级的作品页可以显示 Adsterra 横幅。作品页的横幅位于目录和「名称资料」之间。你可以拒绝、仅允许首页，或允许首页和作品页。此前只允许首页的选择仍然有效。跳过或拒绝都不影响阅读、搜索和筛选。</p>
        <p>只有你允许并浏览到广告位附近时，浏览器才会请求广告。如果没有广告或加载受阻，首页会提示当前状态，作品页会收起广告位。为避免正文突然移动，等候超时时，正在阅读的位置会先保留一道花形分隔线，滑远后再收起。</p>
        <p>加载广告时，Adsterra 及其合作方可能接收你的 IP 地址、浏览器和设备信息、本站域名，并使用 Cookie 等技术投放广告、统计展示和识别无效流量。详见 <a href="https://adsterra.com/privacy-policy/">Adsterra 隐私政策</a>和 <a href="https://adsterra.com/cookies/">Cookie 政策</a>。</p>
        <p>首次访问时，屏幕底部会询问你的选择。关闭提示或跳过会保持广告关闭，当前标签页不再询问。选择「允许」或「不允许」后，浏览器会记住你的选择。随时可以通过页脚的「广告设置」修改，改为不允许后，本站将停止请求新广告。你可以通过浏览器设置清除已保存的 Cookie 和网站数据。</p>
        {process.env.NEXT_PUBLIC_ADSTERRA_ENABLED === 'true' ? <AdPreferences /> : <p>本站当前未启用广告。</p>}
      </section>

      <section className="detail-card">
        <h2>联系我们</h2>
        <p>关于本站的数据使用，有问题可通过<Link href="/feedback">反馈页</Link>联系站务。</p>
      </section>
    </main>
  )
}
