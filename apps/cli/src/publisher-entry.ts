// WR-01.A5.R1.CP-C publisher entry. Launched ONLY as wr-publisher from the sealed release by the owner's elevated
// launch block: <Root>\runtime\node\node.exe <Root>\app\apps\cli\src\publisher-entry.ts <Root> <command> [args].
// The N8 resolve guard is installed before any workspace module is imported (this file imports only node builtins and
// the guard, which itself imports only node builtins). Then the real CLI is loaded with a dynamic import.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installResolveGuard } from '../../../packages/publishing/src/a5/native/resolve-guard.ts';

const root = process.argv[2] ?? '';
const app = path.join(root, 'app');
const self = fileURLToPath(import.meta.url);
if (!/^[A-Za-z]:\\[A-Za-z0-9_.\\-]+$/.test(root) || !self.toLowerCase().startsWith(app.toLowerCase() + path.sep)) {
  process.stdout.write(JSON.stringify({ ok: false, problems: ['ENTRY_NOT_IN_SEALED_APP'] }) + '\n');
  process.exit(2);
}
installResolveGuard(app);
const { runPublisherCli, redactSecrets } = await import('./publisher-cli.ts');
try {
  process.exitCode = await runPublisherCli(root, process.argv.slice(3));
} catch (e) {
  // the launcher reads stdout only: an uncaught error must still leave one JSON line (ledger gap after bind-canary)
  const err = e as Error;
  process.stdout.write(JSON.stringify({ ok: false, reason: 'UNCAUGHT_ERROR', error: redactSecrets(`${err?.name ?? 'Error'}: ${String(err?.message ?? e)}`).replace(/[\r\n]+/g, ' ').slice(0, 200) }) + '\n');
  process.exitCode = 3;
}
