import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';

export class Flow extends WorkflowEntrypoint {
  override async run(_event: WorkflowEvent<unknown>, step: WorkflowStep) {
    const greeting = await step.do('greet', async () => 'hello');
    return `${greeting} from the workflow`;
  }
}
