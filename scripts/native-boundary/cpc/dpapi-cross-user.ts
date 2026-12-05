// WR-01.A5.R1.CP-C C07, AGENT side (normal shell, NOT elevated), after the owner ran `dpapi-probe` as wr-publisher.
// Usage: node scripts\native-boundary\cpc\dpapi-cross-user.ts E:\wr-publisher\outbox\dpapi-probe.sealed
// PASS = the agent cannot unprotect a blob sealed by wr-publisher, while a blob the agent seals itself round-trips
// (so the failure is the user boundary, not a broken codec). The dummy value is never printed.
import fs from 'node:fs';
import { DpapiCodec } from '../../../packages/core/src/dpapi.ts';

const f = process.argv[2] ?? '';
const blob = fs.readFileSync(f);
// a real DPAPI blob starts with version 1 + the DPAPI provider GUID df9d8cd0-1501-11d1-8c7a-00c04fc297eb, so random
// bytes cannot fake a PASS
const isDpapiBlob = blob.subarray(0, 20).equals(Buffer.from('01000000d08c9ddf0115d1118c7a00c04fc297eb', 'hex'));
const codec = new DpapiCodec('vault/1');
const own = codec.unprotect(codec.protect(Buffer.from('DUMMY-AGENT-SELF-CHECK'))).toString('utf8') === 'DUMMY-AGENT-SELF-CHECK';
let crossUser = 'OPENED';
try {
  codec.unprotect(blob);
} catch (e) {
  crossUser = String((e as Error).message).includes('DPAPI_UNPROTECT_FAILED') ? 'DENIED' : `ERROR:${(e as Error).message.slice(0, 60)}`;
}
const pass = isDpapiBlob && own && crossUser === 'DENIED';
process.stdout.write(JSON.stringify({ blobBytes: blob.length, isDpapiBlob, agentSelfRoundTrip: own, publisherBlobAsAgent: crossUser }) + '\n');
process.stdout.write(pass ? 'C07 CROSS-USER PASS\n' : 'C07 CROSS-USER FAIL\n');
process.exitCode = pass ? 0 : 1;
