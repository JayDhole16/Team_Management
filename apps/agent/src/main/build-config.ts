import { validateServerUrl } from './server-url';

// Set at build time by vite.main.config.ts (`define`).
declare const __AGENT_SERVER_URL__: string;
declare const __AGENT_WEB_URL__: string;
declare const __AGENT_VERSION__: string;
/** True only for a test build made with AGENT_ALLOW_HTTP=1 (e.g. the MacBook over Wi-Fi). */
declare const __AGENT_ALLOW_HTTP__: boolean;

export interface AgentBuildConfig {
  serverUrl: string;
  /** Where "Open dashboard" goes (the same address as the server in production). */
  webUrl: string;
  version: string;
}

/**
 * The server address is fixed at build time (ARCHITECTURE section 13, point 4). An unpackaged
 * development run may point elsewhere with LK_AGENT_SERVER_URL / LK_AGENT_WEB_URL (the agent
 * e2e test uses its own server); a packaged app ignores those.
 */
export function loadBuildConfig(isPackaged: boolean, env: NodeJS.ProcessEnv): AgentBuildConfig {
  const override = (name: string) => (isPackaged ? undefined : env[name]);
  // A packaged (real) build talks https only, unless it is an explicit http test build.
  const options = { allowHttp: !isPackaged || __AGENT_ALLOW_HTTP__ };
  return {
    serverUrl: validateServerUrl(override('LK_AGENT_SERVER_URL') ?? __AGENT_SERVER_URL__, options),
    webUrl: validateServerUrl(override('LK_AGENT_WEB_URL') ?? __AGENT_WEB_URL__, options),
    version: __AGENT_VERSION__,
  };
}
