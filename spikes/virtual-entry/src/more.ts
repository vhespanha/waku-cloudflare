import { WorkerEntrypoint, WorkflowEntrypoint } from 'cloudflare:workers';
export class Rpc extends WorkerEntrypoint { hello() { return 'rpc-ok'; } }
export class Flow extends WorkflowEntrypoint { async run() { return 'flow-ok'; } }
