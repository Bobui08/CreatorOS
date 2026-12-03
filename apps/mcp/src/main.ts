import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AppService } from '@wr/service';
import { buildMcp, defaultDataDir } from './server.ts';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--data');
  const svc = new AppService({ dataDir: i > 0 ? path.resolve(process.argv[i + 1]!) : defaultDataDir(), withOwnerAuthority: false });
  await buildMcp(svc).connect(new StdioServerTransport());
}
