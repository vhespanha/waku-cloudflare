import { bindings, defineConfig, exports } from 'cf/config';
// NAME and NO_WORKFLOW are set by run.mjs.
const name = process.env.NAME ?? 'waku-v2-deploy-check';
const workflow = !process.env.NO_WORKFLOW;
export default defineConfig({
  worker: {
    name,
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-12-17',
    compatibilityFlags: ['nodejs_als'],
    assets: { htmlHandling: 'drop-trailing-slash', runWorkerFirst: ['/*', '!/assets/*'] },
    exports: {
      Counter: exports.durableObject({ storage: 'sqlite' }),
      ...(workflow && { Flow: exports.workflow({ name: `${name}-flow` }) }),
    },
    env: {
      ASSETS: bindings.assets(),
      MY_VAR: bindings.text('v2'),
      COUNTER: bindings.durableObject({ worker: name, exportName: 'Counter' }),
      ...(workflow && { FLOW: bindings.workflow({ name: `${name}-flow`, worker: name, exportName: 'Flow' }) }),
      RPC: bindings.worker({ worker: name, exportName: 'Rpc' }),
    },
  },
} as any);
