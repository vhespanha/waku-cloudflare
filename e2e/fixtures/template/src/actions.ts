'use server';

import { env } from 'cloudflare:workers';

export async function vote() {
  return env.VOTES.getByName('home').add();
}
