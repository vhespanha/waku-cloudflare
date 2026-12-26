'use client';

import { useState } from 'react';

export function Counter() {
  const [count, setCount] = useState(0);

  return (
    <section className="mt-4 rounded-sm border border-dashed border-blue-400 p-4">
      <div>Count: {count}</div>
      <button
        type="button"
        onClick={() => setCount((c) => c + 1)}
        className="rounded-xs bg-black px-2 py-0.5 text-sm text-white"
      >
        Increment
      </button>
    </section>
  );
}
