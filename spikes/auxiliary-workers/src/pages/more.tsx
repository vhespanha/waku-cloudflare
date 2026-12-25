import { env } from 'cloudflare:workers';
export default async function More() { const e = env as any; const i = await e.FLOW.create(); return <p>rpc={await e.RPC.hello()} flow={await (await e.AUX.fetch('http://x/')).text()}</p>; }
export const getConfig = async () => ({ render: 'dynamic' }) as const;
