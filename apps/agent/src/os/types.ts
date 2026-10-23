/** A program with a window, as the OS reports it. Phase 10 compares these with the allowlist. */
export interface RunningApp {
  pid: number;
  /** e.g. "Code", "chrome.exe". */
  name: string;
  /** Full path of the executable, when the OS reports it. */
  path: string | null;
  /** macOS: the .app bundle folder, e.g. /Applications/Visual Studio Code.app. */
  bundlePath: string | null;
}

/**
 * Everything the agent needs from the operating system. macOS and Windows implement it for
 * real; tests use the fake (.claude/rules/agent.md).
 */
export interface OsAdapter {
  readonly platform: 'macos' | 'windows' | 'fake';
  /** Seconds since the last keyboard or mouse input, system-wide. */
  idleSeconds(): number;
  /** The screen is locked (counts as no activity). */
  isScreenLocked(): boolean;
  /** GUI programs currently running (Phase 10 app guard; Phase 9 background-work check). */
  runningApps(): Promise<RunningApp[]>;
  /** A short audible beep that works with the agent window closed (Phase 9 idle prompt). */
  beep(): Promise<void>;
  /** Names of ALL running programs, windowless ones too (render/export tools; PRD Q7). Names
   *  only: no paths, arguments or window titles. */
  processNames(): Promise<string[]>;
  /** Cumulative CPU time of all cores, for the 2-minute average (background work). */
  cpuTimes(): { busy: number; total: number };
}

/** The part of Node's os.cpus() result the adapters read. */
export type CpuInfoSource = () => readonly {
  times: { user: number; nice: number; sys: number; idle: number; irq: number };
}[];

/** The part of Electron's `powerMonitor` the adapters use (injected, so tests need no Electron). */
export interface IdleSource {
  getSystemIdleTime(): number;
  getSystemIdleState(idleThresholdSec: number): 'active' | 'idle' | 'locked' | 'unknown';
}

/** Runs a program without a shell and returns its stdout. */
export type RunCommand = (file: string, args: readonly string[]) => Promise<string>;
