import type { Metadata, Viewport } from 'next';
import { Space_Mono } from 'next/font/google';
import './globals.css';
import Header from '@/components/Header';
import { LogoMark } from '@/components/Logo';

const spaceMono = Space_Mono({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-space-mono' });

// On Vercel the production domain is known at build time; locally, localhost.
const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: 'PolyWatch · AI market desk',
  description:
    "News-backed odds for Polymarket's tech and AI markets closing within a month: live odds, top picks, alerts and a portfolio tracker. Advisory only: never places bets.",
  applicationName: 'PolyWatch',
  openGraph: { title: 'PolyWatch · AI market desk', description: "News-backed odds for Polymarket's tech & AI markets.", siteName: 'PolyWatch', type: 'website' },
  twitter: { card: 'summary_large_image', title: 'PolyWatch · AI market desk', description: "News-backed odds for Polymarket's tech & AI markets." },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0b0e13' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
};

// Applies the saved light / dark mode before hydration so there is no flash.
const MODE_INIT = `(function(){try{var d=document.documentElement;if(localStorage.getItem('polywatch-mode')==='light')d.setAttribute('data-mode','light')}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: MODE_INIT sets data-mode on <html> before React hydrates.
    <html lang="en" className={spaceMono.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MODE_INIT }} />
      </head>
      <body className="antialiased min-h-screen flex flex-col">
        <Header />
        <div className="flex-1 min-h-0">{children}</div>
        <footer className="border-t border-(--border-color) bg-(--bg-secondary) px-4 py-1.5 flex flex-wrap gap-x-4 gap-y-1 items-center justify-between text-[12px] text-(--text-secondary)">
          <span className="flex items-center gap-2">
            <LogoMark size={16} />
            <span>POLYWATCH · DATA: POLYMARKET · MARKETS REFRESH 2m · PRICES 1m</span>
          </span>
          <span>ADVISORY ONLY · POLYWATCH NEVER PLACES BETS · NOT FINANCIAL ADVICE</span>
        </footer>
      </body>
    </html>
  );
}
