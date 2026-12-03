import { releaseHeavyLockIfMine } from '../heavy-lock.ts';
import { alive, killTree, registeredPids } from './server.ts';

/** Safety net: every server pid this run started is dead when the run ends, pass or fail. */
export default async function globalTeardown() {
  releaseHeavyLockIfMine();
  const left = registeredPids().filter(alive);
  for (const pid of left) killTree(pid);
  if (left.length) process.stdout.write(`[e2e teardown] killed leftover server pid(s): ${left.join(', ')}\n`);
  const still = registeredPids().filter(alive);
  if (still.length) throw new Error(`server process(es) still alive after teardown: ${still.join(', ')}`);
}
