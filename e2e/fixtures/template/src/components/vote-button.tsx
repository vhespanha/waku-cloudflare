'use client';

import { useState, useTransition } from 'react';
import { vote } from '../actions';

export function VoteButton({ initialVotes }: { initialVotes: number }) {
  const [votes, setVotes] = useState(initialVotes);
  const [isPending, startTransition] = useTransition();

  return (
    <section className="mt-4">
      <div>Votes: {votes}</div>
      <button
        type="button"
        disabled={isPending}
        onClick={() => startTransition(async () => setVotes(await vote()))}
      >
        Vote
      </button>
    </section>
  );
}
