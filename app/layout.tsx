import {GeistSans} from 'geist/font/sans'
import Script from 'next/script'
import './globals.css'
import type {Metadata} from 'next'
import {ThemeProvider} from '@/components/theme'
import {LAYOUT_BOOT} from '@/lib/layout-state'

export const metadata: Metadata = {
  title: 'MK Gaming Supply | Inventory workspace',
  description: 'Digital inventory, reseller orders and payments.',
}

const themeScript = `(function(){try{var t=localStorage.getItem('stockpulse-theme');var d=t!=='light';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.className} suppressHydrationWarning>
      <body>
        <Script id="stockpulse-theme-init" strategy="beforeInteractive">
          {themeScript}
        </Script>
        <Script id="layout-init" strategy="beforeInteractive">
          {LAYOUT_BOOT}
        </Script>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
