import type { AgentBridge } from '../shared/ipc-contract';

declare global {
  interface Window {
    /** Exposed by the preload script (src/preload/index.ts). */
    agent: AgentBridge;
  }
}
