import { env } from 'cloudflare:workers';

export default async function StaticPage() {
  return <p>{`var=${env.MY_VAR}`}</p>;
}

export const getConfig = async () => ({ render: 'static' }) as const;
