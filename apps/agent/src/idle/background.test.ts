import { BACKGROUND_WORK_PROCESSES } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { CpuWindow, hasBackgroundProcess, normaliseProcessName } from './background';

const t0 = Date.parse('2026-10-23T10:00:00Z');
const at = (sec: number) => new Date(t0 + sec * 1000);

describe('CpuWindow', () => {
  it('averages busy time over the last two minutes', () => {
    const w = new CpuWindow(120);
    // 8 cores: 30 s = 240 000 ms of total CPU time per sample.
    let busy = 0;
    let total = 0;
    for (let s = 0; s <= 150; s += 30) {
      w.add(at(s), { busy, total });
      // 25 % busy for the first minute, then 75 %.
      busy += s < 60 ? 60_000 : 180_000;
      total += 240_000;
    }
    // Window 30..150 s: 1 slice at 25 %, 3 at 75 %.
    expect(w.averageBusyPercent()).toBeCloseTo(62.5);
  });

  it('needs most of the window before it says anything', () => {
    const w = new CpuWindow(120);
    w.add(at(0), { busy: 0, total: 0 });
    expect(w.averageBusyPercent()).toBeNull();
    w.add(at(60), { busy: 60_000, total: 60_000 });
    expect(w.averageBusyPercent()).toBeNull();
    w.add(at(90), { busy: 90_000, total: 90_000 });
    expect(w.averageBusyPercent()).toBe(100);
  });

  it('clear starts over (e.g. after sleep)', () => {
    const w = new CpuWindow(120);
    w.add(at(0), { busy: 0, total: 0 });
    w.add(at(120), { busy: 1, total: 2 });
    w.clear();
    expect(w.averageBusyPercent()).toBeNull();
  });
});

describe('background processes', () => {
  it('normalises names', () => {
    expect(normaliseProcessName('  Adobe Media Encoder 2025.exe ')).toBe(
      'adobe media encoder 2025',
    );
    expect(normaliseProcessName('Blender.app')).toBe('blender');
  });

  it('finds a render or export program from the list, by prefix', () => {
    const list = [...BACKGROUND_WORK_PROCESSES];
    expect(hasBackgroundProcess(['explorer.exe', 'ffmpeg.exe'], list)).toBe(true);
    expect(hasBackgroundProcess(['Adobe Media Encoder 2025'], list)).toBe(true);
    expect(hasBackgroundProcess(['aerender'], list)).toBe(true);
    expect(hasBackgroundProcess(['HandBrakeCLI'], list)).toBe(true);
  });

  it('dev tools and everyday apps do not count', () => {
    const list = [...BACKGROUND_WORK_PROCESSES];
    expect(
      hasBackgroundProcess(['node.exe', 'Docker Desktop.exe', 'Code.exe', 'chrome.exe'], list),
    ).toBe(false);
    expect(hasBackgroundProcess(['ffmpeg'], ['', '  '])).toBe(false);
  });
});
