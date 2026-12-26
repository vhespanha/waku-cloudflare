declare namespace Cloudflare {
  interface Env {
    VOTES: DurableObjectNamespace<import('./votes').Votes>;
  }
}
