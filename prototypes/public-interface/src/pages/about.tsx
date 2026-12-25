import { env } from 'cloudflare:workers';
export default async function About() { return <p>static var={String((env as any).MY_VAR)}</p>; }
export const getConfig = async () => ({ render: 'static' }) as const;
