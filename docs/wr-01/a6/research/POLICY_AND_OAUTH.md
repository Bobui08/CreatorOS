# WR-01.A6 research: Google OAuth, YouTube API policy, and the 2026-11-02 upload claim

Read on 2026-12-07 (UTC). Read-only: no sign-in, no Cloud Console access, no API call. Pages were read with an automated fetcher that summarizes the text, so a key claim was read twice when it mattered (marked "re-read"). Most Google pages show no "last updated" date.

Labels:
- **DOC_VERIFIED**: the official doc page was read.
- **PUBLIC_OBSERVED**: a public, non-normative page was read, such as a forum post or GitHub issue.
- **UNVERIFIED**: no official statement was found.

Quotes are limited to one short phrase per source. Everything else is a summary.

---

## Verdict on the 2026-11-02 claim (section d, up front)

**CONFIRMED.** Source checked: `docs/wr-01/a6/evidence/OFFICIAL_DOCS_2026-12-07.md`, line 44. The claim is that on 2 Nov 2026 the private-only rule for unverified projects was reversed and the `videos.insert` default became `public`.

| Check | Result | Label | URL |
|---|---|---|---|
| Revision history has an entry dated **November 2, 2026** | Yes (re-read). Uploads from unverified API projects are no longer restricted to private viewing mode. The entry says this reverses the 28 July 2020 policy. With no `status.privacyStatus` in the request, the privacy status defaults to `public`. The re-read also says some uploads may default to private depending on the creator's account settings. | DOC_VERIFIED | https://developers.google.com/youtube/v3/revision_history |
| Revision history has the original **July 28, 2020** entry | Yes. Uploads from unverified API projects created after 28 July 2020 would be restricted to private viewing mode, and lifting the restriction required an audit. | DOC_VERIFIED | same |
| `videos` resource, `status.privacyStatus` | Defaults to `public` when not specified. The same property text says videos from unverified API projects "are not restricted to private viewing mode". | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `videos.insert` reference | Says an omitted `status.privacyStatus` defaults to `public`. It no longer mentions the 2020 private-only restriction. | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos/insert |
| Quota and audits guide | Unverified projects can upload public or unlisted videos within the default quota without an audit. | DOC_VERIFIED | https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits |

**Consequences for WR Studio:**
1. The old rule (unverified projects created after 2020-07-28 could only upload private) is **no longer in force** per these pages. It cannot be relied on as a safety net.
2. A request with no `privacyStatus` now publishes **publicly**. The publisher must always send `status.privacyStatus: "private"` explicitly, and the readback should assert it. That matches the A6 note.
3. Public upload is now technically possible from the current project. Keeping uploads private is a WR Studio policy gate, not something the API enforces.

---

## a) Google OAuth app publishing status

| Topic | Finding | Label | Source |
|---|---|---|---|
| Testing: user cap | Up to **100 test users**, listed on the consent screen. Each one counts against the project's test-user quota once added. | DOC_VERIFIED | https://support.google.com/cloud/answer/15549945 |
| Testing: token expiry | A test user's authorization expires **seven days** after consent (re-read). An offline-access refresh token expires too. | DOC_VERIFIED | same |
| Testing: exempt scopes | Only requests for a subset of name, email and profile (`openid`, `userinfo.email`, `userinfo.profile`) are exempt. **All YouTube scopes are subject to the 7-day expiry in Testing.** | DOC_VERIFIED | same |
| In production, unverified | Any Google Account can authorize. Sensitive or restricted scopes show an **unverified-app warning** until verification completes. | DOC_VERIFIED | same |
| In production: user cap | The OAuth user cap is **100 new users** after the unverified screen is shown. It applies over the project's lifetime, cannot be reset, and does not apply once the scopes are approved. | DOC_VERIFIED | same |
| **Personal mode** | A user type that limits authorization to the single Google Account that created the app. It needs no OAuth verification, has no user cap, no 7-day test-token expiry and no unverified-app screen (re-read). It is a **one-time selection for a new application**: an existing project cannot be switched to or from External or Internal. Any other account gets `client_user_mismatch`. | DOC_VERIFIED | https://support.google.com/cloud/answer/15549945 ; https://support.google.com/cloud/answer/13464323 |
| Verification exceptions | The listed exceptions are: Personal mode apps; Limited Audience apps (fewer than 100 users); Development/Testing/Staging; Service-owned data only; Internal use (Workspace or Cloud Identity); and admin-trusted or marketplace apps. | DOC_VERIFIED | https://support.google.com/cloud/answer/13464323 |
| Sensitive-scope verification requirements | Brand verification and Search Console domain ownership; a public home page; a privacy policy on the same domain that is linked from the consent screen; a justification per scope; an **unlisted YouTube demo video** of the consent flow. The page says it can take up to 10 days. | DOC_VERIFIED | https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification |
| Restricted scopes | The restricted list covers Gmail, Drive, Fit, Chat, Data Portability, Photos Ambient and Google Health. **No YouTube scope is on it.** Restricted scopes may also need a security assessment. | DOC_VERIFIED | https://support.google.com/cloud/answer/13464325 |
| Are `youtube.upload`, `youtube.readonly`, `yt-analytics.readonly` sensitive? | **UNVERIFIED by name.** The scopes page lists them (`youtube.upload` "Manage your YouTube videos"; `youtube.readonly` "View your YouTube account"; `yt-analytics.readonly` "View YouTube Analytics reports for your YouTube content") with no classification. The sensitive-scope page uses "deleting a YouTube video" as an example of a sensitive action, and points to the Cloud Console **Data Access** page for the actual classification. Best reading: not restricted (DOC_VERIFIED); likely sensitive (inference). **Owner check:** Cloud Console > Google Auth Platform > Data Access lists each declared scope under non-sensitive, sensitive or restricted. | DOC_VERIFIED (not restricted); UNVERIFIED (sensitive) | https://developers.google.com/identity/protocols/oauth2/scopes ; sensitive-scope page above |
| Field report of blocked YouTube consent | A forum post dated 2026-10-21 describes an External, In-production, personal-use app (3 of 100 users). New consents for `youtube.readonly`, `youtube.upload` and `youtube.force-ssl` were hard-blocked ("This app is blocked") while Drive still worked. No Google reply was visible. Related threads from 2026-11-20 and 2026-11-23 report "blocked before consent". This is a risk signal, not a rule. | PUBLIC_OBSERVED (community) | https://discuss.google.dev/t/personal-use-oauth-app-new-youtube-grants-hard-blocked-while-drive-and-existing-grants-work/407090 |

### Single owner using their own channel: options

1. **Stay in Testing** (current A6 setup). This works with up to 100 test users, but refresh tokens expire every 7 days, so the owner reconnects weekly. Cost $0.
2. **Personal mode** (DOC_VERIFIED as a Google option). There is no 7-day expiry and no warning screen, but it **needs a new project or OAuth client created in Personal mode**, because the current project cannot be converted. It locks authorization to the one creating Google Account. Two things are not verified: whether YouTube scopes work under Personal mode, and whether a Brand Account channel managed by that Google Account can be selected during consent. Recommended next step: an owner-run trial on a throwaway Personal-mode project, one consent with `youtube.readonly` only, before moving the publisher.
3. **External, In production, unverified.** No 7-day expiry, but the unverified warning shows and there is a lifetime cap of 100 users. The field report above shows YouTube consent can be hard-blocked in this mode. Not recommended as the first move.

### Multi-channel and future multi-owner constraints

- **Personal mode** is limited to the creating account and is permanent, so it cannot serve other owners. Other owners would need an External app. Above 100 users, or to remove the warning, that app would need sensitive-scope verification (home page, privacy policy, demo video). DOC_VERIFIED.
- **YouTube policy III.E.2:** data may be aggregated only across channels of the **same content owner**, and the aggregate may be shown only to that owner. Data of different content owners must never be combined (for example, no cross-owner leaderboard). DOC_VERIFIED, https://developers.google.com/youtube/terms/developer-policies
- **Several channels under one Google Account** (Brand Accounts): no official page was read on how consent and token scoping work per channel. UNVERIFIED. Treat it as one token per channel until tested.

---

## b) OAuth app verification vs the YouTube API Services audit

These are separate processes run by different teams.

| | Google OAuth app verification | YouTube API Services compliance audit |
|---|---|---|
| Purpose | Lets users grant sensitive or restricted scopes without the warning or user cap | Checks compliance with the YouTube API Services Terms and Developer Policies |
| When needed | An External app in production with sensitive or restricted scopes, unless it qualifies for an exception (Personal, under 100 users, testing, internal) | Before getting **more than the default quota**, and when YouTube asks for a periodic audit |
| How | Cloud Console verification submission (branding, privacy policy, demo video) | "YouTube API Services - Audit and Quota Extension Form". A failed audit can be appealed. A periodic-audit form exists, and so does a change-of-control form. |
| Default quota (audit page) | n/a | **100 `search.list` calls, 100 `videos.insert` calls, and 10,000 units per day** for all other endpoints combined |
| Label / source | DOC_VERIFIED, https://support.google.com/cloud/answer/13464323 | DOC_VERIFIED, https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits |

- Under the Terms, YouTube may audit or inspect an API client at any time (API Services Terms, Section 6) and may set quotas (Section 15). DOC_VERIFIED, https://developers.google.com/youtube/terms/api-services-terms-of-service
- For WR Studio at 2–3 uploads a week plus daily Analytics reads, **no audit is needed** because usage stays inside the default quota. That is an inference from the default quota above, not a measurement.
- The audit page does not mention OAuth app verification. Passing one does not satisfy the other. DOC_VERIFIED, by absence.

---

## c) YouTube API Services Developer Policies

Source: https://developers.google.com/youtube/terms/developer-policies (no last-updated date shown; it links a revision history). Terms: https://developers.google.com/youtube/terms/api-services-terms-of-service. All rows below are DOC_VERIFIED.

| Rule | Section | Summary |
|---|---|---|
| Tokens | III.E.4.a | Store authorization tokens only as long as needed for the user's active consent. |
| Analytics and statistics of an authorized user | III.E.4.b | YouTube Analytics data, YouTube Reporting data and statistics such as view counts **may be kept longer than 30 days**. The client must re-check **at least every 30 days** that it is still authorized and that the video still exists. Non-authorized statistics may not be kept more than 30 days. |
| Other authorized data | III.E.4.c | Keep it only as long as needed, and **no longer than 30 calendar days**, then delete or refresh it. Short phrase: "must either delete or refresh the stored data". |
| Non-authorized data | III.E.4.d | Small amounts may be stored temporarily, under the same 30-day delete-or-refresh rule. |
| Consistency and freshness | III.E.4.e, III.E.4.f | Keep stored data consistent with YouTube and show the most up-to-date API data. Historical data may be shown if it is accurately placed in its time context. |
| Revocation in the client | III.D.2.c.i | Revoke the token programmatically right away and delete authorized data within **7 calendar days**. |
| Revocation in Google security settings | III.D.2.c.ii | Delete all API data for that user within **30 calendar days**, and periodically check that tokens are still valid. The page cites III.A.2.i for the settings link, but the requirement appears at III.A.2.h, an internal inconsistency on the page. |
| User deletion request | III.E.4.g | Delete within **7 calendar days**. |
| Derived metrics | III.E.4.h | Do not replace API data with independently calculated equivalents, and do not create new or derived metrics from API data. The page's example: own-client likes next to total likes is allowed, a percentage of the total is not. Any non-YouTube metric shown next to API data needs a "clear and prominent disclosure". Section L sets additional derived-metric rules for audited developers only. |
| Aggregation | III.E.2.a, III.E.2.b | Aggregation is allowed only across channels of the same content owner and viewable only by that owner. Data must not be used to gain insight into YouTube's usage, revenue or business. |
| Attribution | III.F.2.a–c | Make clear that YouTube is the source of any YouTube content shown, using Brand Features per the branding guidelines, with attribution per element on mixed pages and on every device type. Non-YouTube content must not look like it comes from YouTube. |
| ToS link and privacy policy | III.A.1, III.A.2.b–i, III.E.3.c | Link the YouTube Terms of Service. Users must agree to a privacy policy before use. The policy must say the client uses YouTube API Services, link the Google Privacy Policy, describe the data collected, stored and shared, disclose ads and cookies, explain revocation through Google security settings, and give a contact. Users must re-consent if data use expands. |
| End of access | Terms, Section 24.3 | Delete all API data on termination. YouTube may request a deletion certification. |

**Implications for the WR Studio learning engine (inference):**
- Hook-style comparisons computed from Analytics values, such as "average stayed-to-watch for arm A vs arm B", could count as derived metrics under III.E.4.h.
- Keep them owner-only and internal: shown to the channel owner, not published, and labeled as WR-computed rather than YouTube metrics.
- Whether a private, single-owner internal dashboard is covered by III.E.4.h is **UNVERIFIED**. The policy has no explicit carve-out for a sole-owner tool. A conservative design shows only API-returned values in any "YouTube data" view, and puts WR-computed comparisons in a separate, clearly labeled panel.

---

## Open items the owner must resolve

| Item | Why only the owner can do it | How |
|---|---|---|
| Scope classification (sensitive or not) | It is shown only in the owner's Cloud Console | Google Auth Platform > Data Access: screenshot the categories for the three scopes |
| Personal-mode feasibility for YouTube scopes | Needs the owner's Google Account | Create a separate Personal-mode project and run one `youtube.readonly` consent. Record the result. Do not delete the current project. |
| Brand Account channel selection | Needs the owner's channel setup | During the trial consent, note whether the channel picker appears |
| Current project status | It is in the owner's console | Record the publishing status, user type and number of test users |

## Sources

| URL | Accessed | Supports |
|---|---|---|
| https://developers.google.com/youtube/v3/revision_history | 2026-12-07 | 2026-11-02 reversal and public default; 2020-07-28 original rule |
| https://developers.google.com/youtube/v3/docs/videos | 2026-12-07 | `privacyStatus` default `public`; unverified projects not restricted; `publishAt` rules |
| https://developers.google.com/youtube/v3/docs/videos/insert | 2026-12-07 | Default `public`; scopes; 1 unit from the Video Uploads bucket |
| https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits | 2026-12-07 | Default quotas; audit and extension forms; periodic audits |
| https://support.google.com/cloud/answer/15549945 | 2026-12-07 | Testing and production status, 100 users, 7-day expiry, exempt scopes, user cap, Personal mode |
| https://support.google.com/cloud/answer/13464323 | 2026-12-07 | Verification exceptions, including Personal mode |
| https://support.google.com/cloud/answer/13464325 | 2026-12-07 | Restricted-scope list (no YouTube scopes) |
| https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification | 2026-12-07 | Sensitive-scope requirements, timing, YouTube example, Data Access page |
| https://developers.google.com/identity/protocols/oauth2/scopes | 2026-12-07 | YouTube scope names and descriptions (no classification shown) |
| https://developers.google.com/youtube/v3/guides/auth/installed-apps | 2026-12-07 | Verification needed for some scopes; does not name them |
| https://developers.google.com/youtube/terms/developer-policies | 2026-12-07 | III.A, III.D.2, III.E.2, III.E.4.a–h, III.F.2 |
| https://developers.google.com/youtube/terms/api-services-terms-of-service | 2026-12-07 | Sections 6, 7, 8, 15, 24 |
| https://discuss.google.dev/t/personal-use-oauth-app-new-youtube-grants-hard-blocked-while-drive-and-existing-grants-work/407090 | 2026-12-07 | PUBLIC_OBSERVED field report of blocked YouTube consent (not an official source) |
| docs/wr-01/a6/evidence/OFFICIAL_DOCS_2026-12-07.md | 2026-12-07 | Claim checked (line 44) |
