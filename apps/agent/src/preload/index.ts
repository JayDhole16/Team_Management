import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC } from '../shared/ipc-channels';
import type {
  AgentBridge,
  AgentViewState,
  BlockNotice,
  CameraCheckJob,
  CheckBridge,
  NoticeBridge,
} from '../shared/ipc-contract';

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
  stopSession: (input) => ipcRenderer.invoke(IPC.stopSession, input) as Promise<void>,
  requestExtraBreak: (input) => ipcRenderer.invoke(IPC.requestExtraBreak, input) as Promise<void>,
  cancelBreakRequest: () => ipcRenderer.invoke(IPC.cancelBreakRequest) as Promise<void>,
  endDay: () => ipcRenderer.invoke(IPC.endDay) as Promise<void>,
  setWorkingOn: (input) => ipcRenderer.invoke(IPC.setWorkingOn, input) as Promise<void>,
  dismissStartPrompt: () => ipcRenderer.invoke(IPC.dismissStartPrompt) as Promise<void>,
  dismissIdlePrompt: () => ipcRenderer.invoke(IPC.dismissIdlePrompt) as Promise<void>,
  runCameraTest: () => ipcRenderer.invoke(IPC.runCameraTest) as Promise<void>,
  openProfile: () => ipcRenderer.invoke(IPC.openProfile) as Promise<void>,
  openDashboard: () => ipcRenderer.invoke(IPC.openDashboard) as Promise<void>,
  signOut: () => ipcRenderer.invoke(IPC.signOut) as Promise<void>,
  backToLogin: () => ipcRenderer.invoke(IPC.backToLogin) as Promise<void>,
};

// The camera check window. The main process accepts these only from that page.
const check: CheckBridge = {
  job: () => ipcRenderer.invoke(IPC.checkJob) as Promise<CameraCheckJob>,
  result: (result) => ipcRenderer.invoke(IPC.checkResult, result) as Promise<void>,
};

// The block notice window. The main process answers only that page.
const notice: NoticeBridge = {
  get: () => ipcRenderer.invoke(IPC.noticeGet) as Promise<BlockNotice | null>,
};

contextBridge.exposeInMainWorld('agent', bridge);
contextBridge.exposeInMainWorld('agentCheck', check);
contextBridge.exposeInMainWorld('agentNotice', notice);
