import type { ReactNode } from 'react';
import PrivacyShell from './privacy-shell';
export default function RootLayout({ children }: { children: ReactNode }) {
 return <html lang="fr"><body><PrivacyShell>{children}</PrivacyShell></body></html>;
}
