import type { ReactNode } from 'react';
import './layout.css';
export default function Layout({ children }: { children: ReactNode }) {
  return <main><p>static-layout={String(Date.now())}</p>{children}</main>;
}
export const getConfig = async () => ({ render: 'static' }) as const;
