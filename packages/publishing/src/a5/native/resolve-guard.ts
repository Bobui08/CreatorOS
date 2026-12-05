import { registerHooks } from 'node:module';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * WR-01.A5.R1.CP-C S1 (N8, defense in depth). Installed by the publisher entry BEFORE any workspace module is imported.
 * Every ESM import and CJS require is resolved normally, then refused unless it is a `node:` builtin or a file inside
 * the sealed app directory (and not a native addon). So a module planted in an ancestor `node_modules` (e.g. the
 * agent-writable `E:\node_modules`), a `NODE_PATH` entry, a data:/http: URL or a `.node` addon can never be loaded,
 * even if the OS-level placeholder (primary control, owner-approved) were missing.
 *
 * It is not the security boundary on its own (code already inside the app could call process.dlopen or spawn), which
 * is why the startup check also verifies the release digest and the placeholder ACL. Imports only node: builtins.
 */
export interface ResolveGuardStats {
  refused: string[];
}
export function resolveGuardProblem(url: string, appRoot: string): string | null {
  if (url.startsWith('node:')) return null;
  if (!url.startsWith('file:')) return `SCHEME_REFUSED:${url.slice(0, 20)}`;
  let p: string;
  try {
    p = fileURLToPath(url);
  } catch {
    return 'URL_INVALID';
  }
  const root = path.resolve(appRoot) + path.sep;
  const inside = process.platform === 'win32' ? path.resolve(p).toLowerCase().startsWith(root.toLowerCase()) : path.resolve(p).startsWith(root);
  if (!inside) return `OUTSIDE_APP:${path.basename(p)}`;
  if (/\.node$/i.test(p)) return 'NATIVE_ADDON_REFUSED';
  return null;
}
const BUILTIN = /^(?:node:)?[a-z_]+(?:\/[a-z_]+)*$/;
const WORKSPACE = /^@wr\/([a-z]+)$/;

/**
 * Workspace packages (`@wr/<name>`) are TypeScript sources. In the sealed release pnpm materializes them under
 * `app\node_modules\@wr\*`, and Node refuses type stripping for any file under node_modules
 * (ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING; CP-C review P1-1). So the guard maps each exact `@wr/<name>` to the
 * workspace source `app\packages\<name>\src\index.ts` (or `app\apps\<name>\...`) instead. Never consults node_modules,
 * so a planted `node_modules\@wr\x` anywhere is never loaded. An unknown `@wr/<name>` is refused.
 */
export function workspaceRedirect(specifier: string, appRoot: string): string | null | 'UNKNOWN' {
  const m = WORKSPACE.exec(specifier);
  if (!m) return null;
  for (const dir of ['packages', 'apps']) {
    const f = path.join(path.resolve(appRoot), dir, m[1]!, 'src', 'index.ts');
    if (existsSync(f)) return pathToFileURL(f).href;
  }
  return 'UNKNOWN';
}

export function installResolveGuard(appRoot: string): ResolveGuardStats {
  const stats: ResolveGuardStats = { refused: [] };
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const ws = workspaceRedirect(specifier, appRoot);
      if (ws === 'UNKNOWN') {
        stats.refused.push('WORKSPACE_UNKNOWN');
        throw Object.assign(new Error(`N8_RESOLVE_REFUSED: WORKSPACE_UNKNOWN:${specifier.slice(0, 40)}`), { code: 'ERR_WR_N8_REFUSED' });
      }
      if (ws) return { url: ws, shortCircuit: true };
      const r = nextResolve(specifier, context);
      // bare builtins without the node: prefix come back as node:<name> from the default resolver
      const bad = r.url.startsWith('node:') && BUILTIN.test(specifier) ? null : resolveGuardProblem(r.url, appRoot);
      if (bad) {
        stats.refused.push(bad);
        throw Object.assign(new Error(`N8_RESOLVE_REFUSED: ${bad}`), { code: 'ERR_WR_N8_REFUSED' });
      }
      return r;
    },
  });
  return stats;
}
