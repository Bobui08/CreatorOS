# WR-01.A6: OAuth long-term readiness

Written 2026-12-07. Nothing here changes the OAuth consent mode, submits verification or requests an API audit. Those are **owner decisions** (§7) and are **NOT approved**.

## Source keys

| Key | What it is |
|---|---|
| [P§x] | `docs/wr-01/a6/research/POLICY_AND_OAUTH.md`, section x. DOC_VERIFIED there on 2026-12-07. |
| [RV] | An official Google page re-read for this document on 2026-12-07. |
| [H] | `WR-01.A6_FINAL_HANDOFF.md` |
| [AP] | `ANALYTICS_AND_POLICY.md` |
| [SQ] | `SECURITY_AND_QA.md` |
| [code] | A repository path |

## 1. Current state

| Fact | Value | Source |
|---|---|---|
| Publishing status | **Testing** | live `yt-verify`: `lifecycle {publishingStatus TESTING, estimatedRefreshExpiry 2026-12-13T11:19:17Z, state OK}` [H §6 A6-28] |
| Grants | **Upload grant**: CP-D, 2026-12-06.<br>**Read-only analytics grant**: `youtube.readonly` + `yt-analytics.readonly`, 2026-12-07 08:02Z.<br>Both grants use the same OAuth client, so they share one project status. | [H §2, §5]; [AP] "reuses the upload OAuth client" |
| Testing expiry | A test user's authorization expires 7 days after consent, and so does an offline refresh token. Only the `openid`, `userinfo.email` and `userinfo.profile` scopes are exempt, so **every YouTube scope expires** after 7 days. | [P§a]; [RV] https://support.google.com/cloud/answer/15549945 |
| Next expiries | **Upload grant:** about **2026-12-13 11:19Z** (estimated by `yt-verify`).<br>**Analytics grant:** about **2026-12-14 08:02Z**. This is an inference: 7 days from consent. It was not printed live. | [H]; inference |
| Testing user cap | 100 test users | [P§a] |

**Operational meaning.**
- **Cadence:** re-consent each grant at least every 7 days. Doing both in one weekly owner session, for example each Sunday, keeps them aligned.
- **Early warning:** `oauthLifecycle` reports OK, then `RECONNECT_SOON` within 2 days of expiry, then `RECONNECT_REQUIRED`. The live refresh result is the source of truth. [code `packages/publishing/src/a5/live/youtube-oauth.ts`, `TESTING_REFRESH_DAYS = 7`, `RECONNECT_WARN_DAYS = 2`]
- **Failure mode:** Google's `invalid_grant` on refresh maps to **`REFRESH_REVOKED_OR_EXPIRED`**.
  - The verify command prints a fix line: `<connect> --renew` (before A6 completion: disconnect, then connect).
  - A canary upload with an expired token stops as `TOKEN_REFRESH_FAILED:REFRESH_REVOKED_OR_EXPIRED`, with `consumed: false`, and nothing is written.
  - [code `youtube-oauth.ts` refresh and `ytVerify`; test `packages/publishing/test/private-canary.test.ts`; SQ §S7, §S9]
- **Gap (not fixed here):** `ytVerify` calls `oauthLifecycle` with the default `TESTING`, so after a move to In production it would still print a 7-day estimate. This needs a code change. [code `youtube-oauth.ts` `ytVerify`]

**Weekly re-consent runbook (owner, Testing mode).** Commands run through `Invoke-Pub <cmd> wr01 yt-canary`.

1. Run `yt-verify` and `yt-analytics-verify`. If the state is `OK` and the expiry is more than 2 days away, stop here.
2. If either verify reports `RECONNECT_SOON`, `RECONNECT_REQUIRED` or `REFRESH_REVOKED_OR_EXPIRED`, re-consent that grant:
   - upload grant: `yt-connect --renew`;
   - analytics grant: `yt-analytics-connect --renew`.
   
   `--renew` (added in A6 completion) re-consents in place: same OAuth client, same channel, phrase `RENEW <channelId> <nonce>`. It revokes nothing and writes no revocation file, so stored analytics are kept. In both cases, confirm that the channel readback is `UCrgeI-SKs7KxgWwgr3c4NKw` "Work Rewired" before typing the phrase. [code `ytConnect` renew; tests `youtube-analytics.test.ts` "weekly re-consent in place"; H A6-07]
   The new publisher command needs the next release build (S14); until it is installed, the old disconnect-then-connect path is the only one.
3. Run `yt-verify` and `yt-analytics-verify` again. Both must print `ok: true` and the new lifecycle line.
4. Never plan an upload or a sync in the last 2 days before an expiry.

**Caution:**
- `yt-analytics-disconnect` **revokes** the grant at Google and writes a revocation file; that **purges all stored Analytics API rows** for the channel (owner CSV imports are kept). Use it only to stop analytics, never for the weekly re-consent.
- Before A6 completion, a plain `yt-analytics-connect` on an existing grant was refused (`ALREADY_CONNECTED`), so a weekly re-consent forced a purge. Fixed by `--renew` (FIXTURE_VERIFIED; live needs S14). The verify fix line now prints the `--renew` command.
- If a re-check does not happen for 30 days, the agent side deletes the stored API data by itself (III.E.4.b; `enforceYoutubeRetention`).

## 2. Options

| Option | 7-day expiry | Warning / cap | Effort | Sources |
|---|---|---|---|---|
| **A. Stay in Testing**, with the weekly runbook | Yes | Cap of 100 test users. Whether test users see the unverified-app screen is UNVERIFIED here. | About 5 min a week (owner). With `--renew` the analytics history is kept (§1). | [P§a]; [RV] |
| **B. Personal mode** (a new project) | No | No verification, no user cap, no warning screen. Only the creating Google Account can authorize; others get `client_user_mismatch`. | This is a **one-time choice for a new app**: an existing External or Internal project cannot switch. It needs a new project and client, with the YouTube Data API and YouTube Analytics API enabled there, and a fresh `yt-connect` and `yt-analytics-connect`. | [P§a]; [RV] support.google.com/cloud/answer/15549945. **UNVERIFIED:** whether YouTube scopes work in Personal mode, and whether a Brand Account channel can be picked during consent. |
| **C. In production, unverified** | No | Unverified-app warning for sensitive or restricted scopes. Lifetime cap of 100 new users that cannot be reset. | Console change only | [P§a]; [RV]. **Risk:** a community report (2026-10-21, plus threads on 2026-11-20 and 2026-11-23) describes new YouTube consents hard-blocked in exactly this mode. PUBLIC_OBSERVED, not a rule. [P§a] |
| **D. In production, verified** | No | No warning or cap for the approved scopes | Brand verification, a Search Console-verified domain, a public home page, a privacy policy on the same domain linked from the consent screen, a justification per scope, and an **unlisted YouTube demo video** of the consent flow. The page says this "can take up to 10 days". | [P§a]; [RV] developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification |

**Scope classification:**
- **Restricted:** no YouTube scope is on the restricted list (Gmail, Drive, Fit, Chat, Data Portability, Photos Ambient, Google Health). [P§a, support.google.com/cloud/answer/13464325]
- **Sensitive:** whether `youtube.upload`, `youtube.readonly` and `yt-analytics.readonly` are sensitive is **UNVERIFIED by name**.
  - The re-read on 2026-12-07 found that the sensitive-scope page names none of them. It gives "deleting a YouTube video" only as an example of a sensitive action. [RV]
  - The page also points to the Cloud Console **Data Access** page, which "groups" declared scopes into sensitive and restricted. [RV]
  - The likely answer is sensitive, but that is an inference. Owner check: Google Auth Platform > Data Access.

**The YouTube API Services audit is a separate process.**
- It is not OAuth verification, and passing one does not satisfy the other. [P§b]
- It is the "Audit and Quota Extension Form", needed only for more than the default quota, or when YouTube requests a periodic audit. [P§b, developers.google.com/youtube/v3/guides/quota_and_compliance_audits]
- The default quota is 100 `videos.insert` calls, 100 `search.list` calls, and 10,000 units a day for all other endpoints. [P§b]
- At 2–3 uploads a week plus daily Analytics reads, no audit is needed. This is an inference from the quota, not a measurement.
- YouTube may audit any API client at any time (API Services Terms, §6). [P§b]

## 3. Analytics: the 30-day authorization re-check

- **Rule:** Analytics data and statistics of an authorized user may be kept for more than 30 days, but only if the client re-checks authorization **at least every 30 days**. [P§c, Developer Policies III.E.4.b]
- **Implementation:** `authorization.recheckDue` turns true at 30 days and is shown on the dashboard. The re-check command is `yt-analytics-verify`. [AP]
- **Next due:** by **2027-01-06** (the analytics consent was 2026-12-07). In Testing mode, the weekly verify in §1 satisfies this, provided `yt-analytics-verify` is run each week (inference).

## 4. Revocation handling

| Case | Policy | WR Studio today | Source |
|---|---|---|---|
| Revoked inside WR (`yt-analytics-disconnect`) | Revoke the token at once, and delete authorized data within 7 days | It revokes at Google and writes a revocation file. On import, all API rows and runs for the channel are deleted at once. | [P§c III.D.2.c.i]; [AP]; FIXTURE_VERIFIED (A6-09) |
| Revoked in Google Account security settings | Delete all API data within 30 days, and check periodically that tokens are valid | The weekly verify detects it as `REFRESH_REVOKED_OR_EXPIRED`. | [P§c III.D.2.c.ii] |
| User deletion request | Delete within 7 days | `yt-analytics-disconnect` path | [P§c III.E.4.g] |

**Gap.** In Testing mode, a revocation in Google settings and a normal 7-day expiry return the same `invalid_grant`. The tool cannot tell them apart.
- **Runbook:** if the owner revoked access in Google settings, or does not intend to reconnect, run `yt-analytics-disconnect` within 30 days so that the purge happens.
- **UNVERIFIED:** whether any automatic purge follows a `REFRESH_REVOKED_OR_EXPIRED` that is never resolved. The A6 docs describe the purge only on the revocation file.

## 5. The 2026-11-02 `privacyStatus` change

- **What changed** (CONFIRMED by the 2026-12-07 re-read):
  - Since 2026-11-02, uploads from unverified API projects are no longer restricted to private.
  - An insert **without `status.privacyStatus` defaults to `public`**.
  - Some uploads may default to private depending on the account's settings.
  
  [P§d, developers.google.com/youtube/v3/revision_history, docs/videos, docs/videos/insert]
- **Superseded docs:** the A5 handoff says unaudited projects are locked to private, and that public uploads need an audit (`docs/wr-01/a5-r1/WR-01.A5_FINAL_HANDOFF.md` line 68). That is **no longer true** and must not be relied on as a safety net.
- **WR Studio keeps the private rule itself:**
  - Metadata validation rejects anything that is not `private` (`PRIVACY_NOT_PRIVATE:youtube`). [code `packages/publishing/src/a5/metadata.ts`]
  - The live preconditions require `status.privacyStatus === 'private'` in the insert body (`PRIVACY_NOT_PRIVATE`). [code `live/youtube-live.ts`]
  - The canary sends `privacyStatus: 'private'` and `publishAt: null`.
  - After upload, the readback raises `READBACK_PRIVACY_NOT_PRIVATE: check YouTube Studio now` if YouTube reports anything else. [code `native/private-canary.ts`]
  - `LIVE_PUBLISHING_ENABLED=false`. [H §5]
- **Requirement for any future upload path** (for example the A7 dispatcher): send `private` explicitly **and** assert it on readback. An omitted field now means public.

## 6. Recommendation

1. **Now, through the 30-day plan:** stay in **Testing (option A)** and follow the weekly runbook. It costs $0 and changes nothing.
   - The next re-consent is due **before 2026-12-13 11:19Z** for the upload grant, and before about 2026-12-14 08:02Z for the analytics grant.
2. **Evaluate Personal mode (option B) with a throwaway trial** before changing anything:
   - a separate Personal-mode project;
   - one `youtube.readonly` consent;
   - note whether the Work Rewired channel can be selected.
   
   If that works, migrate both grants to a new Personal-mode client. This removes the weekly expiry with no verification. Do not delete the current project.
3. **Avoid option C** as the first move, because of the field reports of blocked YouTube consent.
4. **Option D (verification)** is worth doing only if WR Studio will serve other owners. It requires a public domain, a privacy policy and a demo video.
5. **No YouTube API audit** at the current volume.
6. **Code follow-ups (not done here):**
   - pass the real publishing status to `oauthLifecycle`;
   - distinguish expiry from revocation in the runbook output.

## 7. Owner decisions (NOT approved; nothing was done)

| Decision | Options | Needed by |
|---|---|---|
| OAuth consent mode | A (stay in Testing), B (Personal-mode trial, then migration), C, or D | Before 2026-12-13 if not using the weekly runbook |
| Personal-mode trial project | Create it or not; its result decides B | Any time |
| OAuth app verification submission | Not recommended now | Only if multi-owner |
| YouTube API Services audit / quota extension | Not needed at the current volume | Only if quota is exceeded or YouTube requests an audit |
| Scope classification screenshot (Data Access page) | Owner reads the console | Before choosing C or D |
| Public publishing | Separate from OAuth; still NO | Owner |

## UNVERIFIED items

- Sensitive classification of `youtube.upload`, `youtube.readonly` and `yt-analytics.readonly`.
- YouTube scopes in Personal mode, and Brand Account channel selection.
- The exact analytics-grant expiry (inferred, not printed live).
- Whether a re-consent without disconnect preserves stored API data.
- Automatic purge after an unresolved Google-side revocation.
- Whether the blocked-consent reports (option C) reflect a Google rule.
- Whether Testing-mode test users see the unverified-app screen.
