import { env } from 'cloudflare:workers';

export default async function WorkflowPage() {
  const instance = await env.FLOW.create();
  let result = await instance.status();
  for (let i = 0; i < 50 && !['complete', 'errored'].includes(result.status); i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    result = await instance.status();
  }
  return <p>{`workflow=${result.status}: ${String(result.output)}`}</p>;
}

export const getConfig = async () => ({ render: 'dynamic' }) as const;
