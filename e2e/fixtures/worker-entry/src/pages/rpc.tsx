import { env } from 'cloudflare:workers';

export default async function RpcPage() {
  return <p>{`rpc=${await env.RPC.hello('waku')}`}</p>;
}

export const getConfig = async () => ({ render: 'dynamic' }) as const;
