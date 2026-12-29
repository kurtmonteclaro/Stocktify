import {GeistSans} from 'geist/font/sans'
import './globals.css'
import type {Metadata} from 'next'
export const metadata:Metadata={title:'StockPulse | Inventory workspace',description:'Digital inventory, reseller orders and payments.'}
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en" className={GeistSans.className}><body>{children}</body></html>}
