import fs from 'node:fs';
import path from 'node:path';
import { acquireHeavyLock } from '../heavy-lock.ts';
import { E2E_TMP, EVIDENCE_DIR, killTree, registeredPids } from './server.ts';

/** Kill leftovers from an earlier aborted run, start from an empty scratch area and a clean screenshot folder. */
export default async function globalSetup() {
  acquireHeavyLock('e2e'); // CR-A1-02; released in globalTeardown (same runner process) or on exit
  for (const pid of registeredPids()) killTree(pid);
  fs.rmSync(E2E_TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  fs.mkdirSync(E2E_TMP, { recursive: true });
  fs.rmSync(path.join(EVIDENCE_DIR, 'screenshots'), { recursive: true, force: true });
  fs.mkdirSync(path.join(EVIDENCE_DIR, 'screenshots'), { recursive: true });
}
