import type { MetadataRoute } from 'next';

// Lets the dashboard be installed as an app (desktop or phone) once it is deployed.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'PolyWatch: AI market desk',
    short_name: 'PolyWatch',
    description: "News-backed odds for Polymarket's tech and AI markets. Advisory only: never places bets.",
    start_url: '/',
    display: 'standalone',
    background_color: '#05070a',
    theme_color: '#0b0e13',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
