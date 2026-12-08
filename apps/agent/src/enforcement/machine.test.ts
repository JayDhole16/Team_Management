import { describe, expect, it } from 'vitest';
import {
  MACHINE_DIR,
  MACHINE_FILE,
  readMachineSetup,
  type FileFacts,
  type MachineFs,
} from './machine';

const rootDir: FileFacts = {
  uid: 0,
  mode: 0o40755,
  isFile: false,
  isDirectory: true,
  isSymbolicLink: false,
};
const rootFile: FileFacts = {
  uid: 0,
  mode: 0o100644,
  isFile: true,
  isDirectory: false,
  isSymbolicLink: false,
};
const GOOD = JSON.stringify({ version: 1, user: 'neha', port: 28100, dryRun: false });

function fakeFs(files: Record<string, { facts: FileFacts; text?: string }>): MachineFs {
  return {
    lstat: (p) => files[p]?.facts ?? null,
    read: (p) => files[p]?.text ?? null,
  };
}

const setUp = (dir = rootDir, file = rootFile, text = GOOD) =>
  fakeFs({ [MACHINE_DIR]: { facts: dir }, [MACHINE_FILE]: { facts: file, text } });

describe('readMachineSetup', () => {
  it('accepts a root-owned marker', () => {
    expect(readMachineSetup(setUp())).toEqual({
      companySetup: true,
      user: 'neha',
      port: 28100,
      dryRun: false,
      problem: null,
    });
  });

  it('no folder or no file: not set up, quietly', () => {
    expect(readMachineSetup(fakeFs({}))).toMatchObject({ companySetup: false, problem: null });
    expect(readMachineSetup(fakeFs({ [MACHINE_DIR]: { facts: rootDir } }))).toMatchObject({
      companySetup: false,
      problem: null,
    });
  });

  it('refuses a marker a standard user could have written', () => {
    const cases: [FileFacts, FileFacts][] = [
      [{ ...rootDir, uid: 501 }, rootFile],
      [{ ...rootDir, mode: 0o40777 }, rootFile],
      [{ ...rootDir, isSymbolicLink: true }, rootFile],
      [rootDir, { ...rootFile, uid: 501 }],
      [rootDir, { ...rootFile, mode: 0o100666 }],
      [rootDir, { ...rootFile, mode: 0o100664 }],
      [rootDir, { ...rootFile, isSymbolicLink: true }],
      [rootDir, { ...rootFile, isFile: false, isDirectory: true }],
    ];
    for (const [dir, file] of cases) {
      const got = readMachineSetup(setUp(dir, file));
      expect(got.companySetup).toBe(false);
      expect(got.problem).toMatch(/not owned by root/);
    }
  });

  it('refuses a damaged or invalid marker', () => {
    for (const text of [
      'not json',
      '{}',
      JSON.stringify({ version: 2, user: 'neha' }),
      JSON.stringify({ version: 1, user: '../etc' }),
      JSON.stringify({ version: 1, user: 'neha', port: 80 }),
      JSON.stringify({ version: 1, user: 'neha', dryRun: 'no' }),
    ]) {
      expect(readMachineSetup(setUp(rootDir, rootFile, text))).toMatchObject({
        companySetup: false,
        problem: 'setup file is not valid',
      });
    }
  });

  it('defaults to log-only and the standard port', () => {
    expect(readMachineSetup(setUp(rootDir, rootFile, '{"version":1,"user":"neha"}'))).toMatchObject(
      { companySetup: true, port: 28100, dryRun: true },
    );
  });

  it('development marker: any path, no ownership check', () => {
    const fs = fakeFs({ 'C:/tmp/machine.json': { facts: { ...rootFile, uid: 1000 }, text: GOOD } });
    expect(readMachineSetup(fs, 'C:/tmp/machine.json')).toMatchObject({
      companySetup: true,
      user: 'neha',
    });
  });
});
