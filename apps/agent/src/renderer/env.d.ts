import type { AgentBridge, CheckBridge, NoticeBridge } from '../shared/ipc-contract';

declare global {
  interface Window {
    /** Exposed by the preload script (src/preload/index.ts). */
    agent: AgentBridge;
    /** Only used by the camera check window (check.html). */
    agentCheck: CheckBridge;
    /** Only used by the block notice window (notice.html). */
    agentNotice: NoticeBridge;
  }
}
