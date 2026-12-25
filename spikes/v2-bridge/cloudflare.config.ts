import { bindings, defineConfig } from 'cf/config';
export default defineConfig({
  worker: {
    name: 'waku-v2',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-17',
    compatibilityFlags: ['nodejs_als'],
    assets: { htmlHandling: 'drop-trailing-slash' },
    exports: {
      Counter: { type: 'durable-object', storage: 'sqlite' },
      Flow: { type: 'workflow', name: 'flow' },
      Rpc: { type: 'worker' },
    },
    env: {
      ASSETS: bindings.assets(),
      MY_VAR: bindings.text('from-var'),
      COUNTER: bindings.durableObject({ worker: 'waku-v2', exportName: 'Counter' }),
      FLOW: bindings.workflow({ name: 'flow', worker: 'waku-v2', exportName: 'Flow' }),
      RPC: bindings.worker({ worker: 'waku-v2', exportName: 'Rpc' }),
    },
  },
} as any);
