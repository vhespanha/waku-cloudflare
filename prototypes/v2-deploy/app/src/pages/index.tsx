import { env } from 'cloudflare:workers';

export default async function CounterPage() {
  const count = await env.COUNTER.getByName('home').increment();
  return <p>{`count=${count}`}</p>;
}

export const getConfig = async () => ({ render: 'dynamic' }) as const;
