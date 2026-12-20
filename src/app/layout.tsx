import type { Metadata } from 'next';
import { Space_Mono } from 'next/font/google';
import './globals.css';
import Header from '@/components/Header';

const spaceMono = Space_Mono({ subsets: ['latin'], weight: ['400', '700'], variable: '--font-space-mono' });

export const metadata: Metadata = {
  title: 'POLYWATCH // Tech & AI prediction desk',
  description:
    'Advisory dashboard for Polymarket tech and AI markets closing within a month: live odds, watchlists and a paper portfolio. Never places bets.',
  applicationName: 'PolyWatch',
};

// Applies the saved light / dark mode before hydration so there is no flash.
const MODE_INIT = `(function(){try{var d=document.documentElement;if(localStorage.getItem('polywatch-mode')==='light')d.setAttribute('data-mode','light');var t=localStorage.getItem('polywatch-text');if(t==='lg'||t==='xl')d.setAttribute('data-text',t)}catch(e){}})();`;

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
          <span>DATA: POLYMARKET GAMMA API · MARKETS REFRESH 2m · PRICES 1m</span>
          <span>ADVISORY ONLY · POLYWATCH NEVER PLACES BETS · NOT FINANCIAL ADVICE</span>
        </footer>
      </body>
    </html>
  );
}
