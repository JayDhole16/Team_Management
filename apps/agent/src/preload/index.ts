import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type { AgentBridge, AgentViewState } from '../shared/ipc-contract';

// Sandboxed preload: the page gets exactly these functions, nothing from Node or Electron.
const bridge: AgentBridge = {
  getState: () => ipcRenderer.invoke(IPC.getState) as Promise<AgentViewState>,
  onState(listener) {
    const handler = (_event: IpcRendererEvent, state: AgentViewState) => listener(state);
    ipcRenderer.on(IPC.state, handler);
    return () => {
      ipcRenderer.removeListener(IPC.state, handler);
    };
  },
  acceptConsent: (input) => ipcRenderer.invoke(IPC.acceptConsent, input) as Promise<void>,
  login: (input) => ipcRenderer.invoke(IPC.login, input) as Promise<void>,
  startSession: () => ipcRenderer.invoke(IPC.startSession) as Promise<void>,
  stopSession: () => ipcRenderer.invoke(IPC.stopSession) as Promise<void>,
  endDay: () => ipcRenderer.invoke(IPC.endDay) as Promise<void>,
  dismissStartPrompt: () => ipcRenderer.invoke(IPC.dismissStartPrompt) as Promise<void>,
  openDashboard: () => ipcRenderer.invoke(IPC.openDashboard) as Promise<void>,
  signOut: () => ipcRenderer.invoke(IPC.signOut) as Promise<void>,
  backToLogin: () => ipcRenderer.invoke(IPC.backToLogin) as Promise<void>,
};

contextBridge.exposeInMainWorld('agent', bridge);
