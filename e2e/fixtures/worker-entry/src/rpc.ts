import { WorkerEntrypoint } from 'cloudflare:workers';

export class Rpc extends WorkerEntrypoint {
  hello(name: string) {
    return `hello ${name}`;
  }
}
