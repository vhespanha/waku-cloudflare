import { env } from 'cloudflare:workers';
import { Counter } from '../components/counter';
import { VoteButton } from '../components/vote-button';

export default async function HomePage() {
  const votes = await env.VOTES.getByName('home').count();

  return (
    <div>
      <title>template</title>
      <h1 className="text-4xl font-bold tracking-tight">Waku</h1>
      <Counter />
      <VoteButton initialVotes={votes} />
    </div>
  );
}

export const getConfig = async () => ({ render: 'dynamic' }) as const;
