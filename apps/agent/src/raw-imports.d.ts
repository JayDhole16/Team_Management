// Text files bundled into the agent as strings (Vite `?raw`): the Windows helper and the
// emergency unblock script run by RunOnce (Phase 10b).
declare module '*.ps1?raw' {
  const text: string;
  export default text;
}
