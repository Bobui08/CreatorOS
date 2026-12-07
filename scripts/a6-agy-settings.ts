/**
 * WR-01.A6: the Antigravity CLI user settings the fallback adapter requires (owner-run; it changes a user-wide file, so
 * it also restricts the owner's own interactive `agy` use: every tool action denied, paid AI credits off).
 *   node scripts/a6-agy-settings.ts            show the proposed file and whether the installed one passes
 *   node scripts/a6-agy-settings.ts --write    create it ONLY if it does not exist (never overwrites)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sha256Hex } from '@wr/contracts';
import { AGY_TOOL_ACTIONS, agySettingsProblems, readAgySettings } from '@wr/production';

const file = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');
const text = JSON.stringify({ $schema: 'https://antigravity.google/schemas/v1/settings.json', useG1Credits: false, toolPermission: 'strict', permissions: { deny: AGY_TOOL_ACTIONS.map((a) => `${a}(*)`) } }, null, 2);
const cur = readAgySettings(file);
if (!process.argv.includes('--write')) {
  console.log(text);
  console.log(`\nproposed sha256 ${sha256Hex(text)}`);
  console.log(cur === null ? 'installed: none' : `installed sha256 ${sha256Hex(cur)}; problems: ${JSON.stringify(agySettingsProblems(cur))}`);
  process.exit(0);
}
if (cur !== null) {
  const p = agySettingsProblems(cur);
  console.log(p.length ? `settings.json already exists and is NOT accepted (not overwritten): ${p.join('; ')}` : 'settings.json already exists and is accepted; nothing written');
  process.exit(p.length ? 1 : 0);
}
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, text, { flag: 'wx' });
console.log(`written ${file.replace(os.homedir(), '~')} sha256 ${sha256Hex(text)}; problems: ${JSON.stringify(agySettingsProblems(text))}`);
