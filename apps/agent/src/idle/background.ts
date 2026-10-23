/** Cumulative CPU time of all cores (ms), as Node's os.cpus() reports it. */
export interface CpuTimes {
  busy: number;
  total: number;
}

interface Sample extends CpuTimes {
  at: number;
}

/**
 * Average CPU use over the last `windowSec` (PRD Q7: a render keeps the CPU busy while the
 * employee waits). Samples are taken at every sync (30 s); the average needs most of the window
 * covered, so a fresh start never counts as background work by accident.
 */
export class CpuWindow {
  private samples: Sample[] = [];

  constructor(private readonly windowSec: number) {}

  add(at: Date, times: CpuTimes): void {
    this.samples.push({ at: at.getTime(), ...times });
    // Keep one sample older than the window, as the start point.
    const cutoff = at.getTime() - this.windowSec * 1000;
    while (this.samples.length > 2 && (this.samples[1]?.at ?? Infinity) <= cutoff) {
      this.samples.shift();
    }
  }

  /** Percent busy over the window, or null when there is not enough history yet. */
  averageBusyPercent(): number | null {
    const first = this.samples[0];
    const last = this.samples.at(-1);
    if (!first || !last || first === last) return null;
    if (last.at - first.at < this.windowSec * 1000 * 0.75) return null;
    const total = last.total - first.total;
    if (total <= 0) return null;
    return (Math.max(0, last.busy - first.busy) / total) * 100;
  }

  clear(): void {
    this.samples = [];
  }
}

/** "Adobe Media Encoder 2025.exe" -> "adobe media encoder 2025". */
export function normaliseProcessName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\.(exe|app)$/, '');
}

/** True when a running program is on the render/export list (prefix match). */
export function hasBackgroundProcess(
  running: readonly string[],
  workList: readonly string[],
): boolean {
  const wanted = workList.map(normaliseProcessName).filter((w) => w.length > 0);
  return running.some((name) => {
    const n = normaliseProcessName(name);
    return wanted.some((w) => n.startsWith(w));
  });
}
