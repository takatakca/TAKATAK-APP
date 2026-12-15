import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { getLang } from '@/lib/lang';
import PrivacyShell from './privacy-shell';
import './globals.css';

export const metadata: Metadata = {
  title: 'TAKATAK — tableau de bord Clover',
  description: 'Tableau de bord Clover en lecture seule pour commerçants et groupes multi-établissements.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang}>
      <body>
        <PrivacyShell initialLang={lang}>{children}</PrivacyShell>
      </body>
    </html>
  );
}
