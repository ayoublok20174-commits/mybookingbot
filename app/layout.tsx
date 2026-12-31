import type { Metadata } from 'next';
import './globals.css';
import Providers from '@/components/providers';
export const metadata: Metadata = {
  title: 'Siyola — WhatsApp bookings & sales for your business',
  description: 'Siyola answers your customers on WhatsApp, takes bookings and orders, and replies in each customer’s own language or dialect.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <body className="min-h-screen antialiased"><Providers>{children}</Providers></body>
    </html>
  );
}
