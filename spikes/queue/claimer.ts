// Child process worker for concurrency/crash tests. argv: <db> <owner> <mode: drain|crash-after-claim> <leaseMs>
import { open, claim, complete } from './queue.ts';

const [dbFile, owner, mode, leaseMs] = process.argv.slice(2);
const db = open(dbFile);
let done = 0, stale = 0;
while (true) {
  const c = claim(db, owner, Date.now(), Number(leaseMs));
  if (!c) break;
  if (mode === 'crash-after-claim') { process.stdout.write(JSON.stringify({ owner, crashedHolding: c }) + '\n'); process.exit(137); }
  // simulate work
  const until = Date.now() + Math.floor(Math.random() * 3);
  while (Date.now() < until) { /* spin */ }
  const r = complete(db, c, owner, Date.now());
  if (r === 'OK') done++; else stale++;
}
process.stdout.write(JSON.stringify({ owner, done, stale }) + '\n');
