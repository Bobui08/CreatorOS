import { describe, it, expect } from 'vitest';
import { redactDeep, redactSecrets } from '../../apps/cli/src/redact.ts';

// CR-A6-08: synthetic, credential-SHAPED strings only (none is a real secret)
describe('publisher output secret mask (CR-A6-08)', () => {
  it('masks tokens, codes, client secrets and upload ids in error text, query strings and JSON bodies', () => {
    const cases: Array<[string, RegExp]> = [
      ['fetch failed: Authorization: Bearer abcDEF123456789xyz', /Bearer <redacted>/],
      ['token ya29.a0AfB_fake-Token_value.123 expired', /ya29\.<redacted> expired/],
      ['refresh 1//0gFAKErefreshTOKENvalue rejected', /1\/\/<redacted> rejected/],
      ['client GOCSPX-fakeSecretValue_123 invalid', /GOCSPX-<redacted> invalid/],
      ['POST body grant_type=refresh_token&refresh_token=1-fake.value&client_secret=s3cr3tvalue', /refresh_token=<redacted>&client_secret=<redacted>/],
      ['{"error":"invalid_grant","access_token":"fakeAccessTokenValue"}', /"access_token":"<redacted>"/],
      ['redirect ?code=4/0AfakeAuthCode&scope=x', /code=<redacted>&scope=x/],
      ['PUT https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=FAKEuploadID123 503', /upload_id=<redacted> 503/],
      ['key AIzaFAKEkeyValue12345 blocked', /AIza<redacted> blocked/],
    ];
    for (const [input, want] of cases) {
      const out = redactSecrets(input);
      expect(out).toMatch(want);
      expect(out).not.toMatch(/abcDEF123456789xyz|a0AfB_fake|0gFAKErefresh|fakeSecretValue|1-fake\.value|s3cr3tvalue|fakeAccessTokenValue|0AfakeAuthCode|FAKEuploadID123|FAKEkeyValue/);
    }
  });

  it('keeps hashes, reasons, phrases and the consent link (public PKCE fields) readable', () => {
    const sha = 'a'.repeat(64);
    const consent = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=123-abc.apps.googleusercontent.com&redirect_uri=http%3A%2F%2F127.0.0.1%3A53682&response_type=code&scope=x&code_challenge=PKCEchallengeValue&code_challenge_method=S256&state=st';
    const o = { ok: false, reason: 'REFRESH_REVOKED_OR_EXPIRED', sha256: sha, typeExactly: `UPLOAD PRIVATE wr01 ${sha.slice(0, 12)}`, openUrl: consent, nested: [{ error: 'Bearer abcdefghijk' }], n: 3, b: true, z: null };
    const r = redactDeep(o);
    expect(r.reason).toBe('REFRESH_REVOKED_OR_EXPIRED');
    expect(r.sha256).toBe(sha);
    expect(r.typeExactly).toBe(o.typeExactly);
    expect(r.openUrl).toBe(consent);
    expect(r.nested[0]!.error).toBe('Bearer <redacted>');
    expect([r.n, r.b, r.z]).toEqual([3, true, null]);
  });
});
