import { DurableObject } from 'cloudflare:workers';

export class Votes extends DurableObject {
  async count() {
    return (await this.ctx.storage.get<number>('count')) ?? 0;
  }

  async add() {
    const count = (await this.count()) + 1;
    await this.ctx.storage.put('count', count);
    return count;
  }
}
