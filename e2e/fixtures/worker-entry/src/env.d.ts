declare namespace Cloudflare {
  interface Env {
    ASSETS: Fetcher;
    MY_VAR: string;
    VERSION: WorkerVersionMetadata;
    COUNTER: DurableObjectNamespace<import('./counter').Counter>;
    FLOW: Workflow;
    RPC: Service<typeof import('./rpc').Rpc>;
  }
}
