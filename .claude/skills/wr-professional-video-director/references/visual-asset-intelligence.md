# Visual asset intelligence

VIDEO_01 had `assets = []` and no capture, so the only possible pictures were cards. This file covers:
- where real pictures come from;
- how each one is receipted;
- what is refused.

Sources:
- the repo audit (capture kits, broll-fetcher licence manifest, licence rules);
- Bible sections 23 and 31;
- the proposal (section 2b).

## 1. Source priority

Take the first source that can honestly show the beat's idea.

1. **Real local software demo.** Run the actual tool on this PC under the offline guard and record what it prints or produces. The result is a DEMO_CAPTURE receipt. This is the strongest proof and the only source for `terminal_replay` and `voice_compare`.
2. **Automated Playwright capture.** A scripted browser records a real page or local app with a fixed viewport and repeatable steps. The result is a DEMO_CAPTURE receipt. If Playwright is not already installed in the repo, installing it is an owner decision.
3. **Existing licensed assets.** Receipted files already in the project: earlier captures, our own renders, scene files, the bundled fonts. Reuse them with their existing receipts.
4. **Wikimedia Commons or Openverse, through their official APIs.** No account is needed. Use them only for real-world context stills. The fetch is a separate, approved step outside the render; the render only ever reads local files.
5. **Original generated motion graphics.** The compiler's typed shots and reviewed hero compositions, labelled as illustrations where they are not the demonstrated result.

**Fallback: owner screen recording.** When automation cannot reach the screen (a desktop app, a paid account the owner holds), the owner records it:
- with built-in Windows tools, so nothing is installed;
- at 30 fps;
- redacted;
- then re-encoded with a keyframe every second.

It gets the same DEMO_CAPTURE receipt.

Pexels and Pixabay need free accounts and API keys. Creating accounts is the owner's decision, so they are DEFERRED until a slot needs footage we cannot capture. broll-fetcher is a reference only, until a full line review and its patches are done (see the audit).

## 2. Capture craft

**Browser and app captures**
- Start the product locally. Fix the viewport, colour scheme, locale and timezone. Use one fictional company and fictional data everywhere.
- Full-page stills:
  - at `deviceScaleFactor: 2`;
  - taken after fonts are ready plus about 600 ms (live data needs 1.5-2 s more);
  - a cutout of each element (4x for the hero), plus an empty backplate for fly-ins;
  - a `layout.json` of element boxes.
- Recordings:
  - slowMo 50-100 ms;
  - about 100 ms per typed character;
  - about 500 ms between fields;
  - 2-3 s on results;
  - scroll in 200 px steps every 300 ms;
  - scrollbars hidden.
- Hide the real cursor. The compiler draws a synthetic cursor layer: it glides in, decelerating, and shrinks slightly on click while the target reacts on the same frame.

**Framing**
- Zoom 1.1-1.3x for a section, 1.8-2.5x for a chart, 2.8-3.5x for one number. The source resolution caps it: about 2.5x for 720p, 3.5x for 1080p.
- Arrive about 0.5 s before the narration names the target, and hold 2-3 s. Precompute the camera path as data; frames render out of order.
- Crop tightly. Never shrink a full desktop to 1080 px wide (text would be about 8 px). Text is 26 px or larger after the push.

**Hygiene**
- Redact every API key, email, cookie, local username, private URL and account id before the receipt is made. The pre-render gate re-checks.
- Re-encode footage with a keyframe every second, or seeks freeze.
- Never change a number in a capture. Never remove a watermark. Never tilt UI in 3D.

## 3. The DEMO_CAPTURE receipt

A capture is usable only with a receipt that binds:
- the sha256 of every file;
- the exact command or steps;
- the wall time;
- the transcript (time-stamped printed lines) or the output list;
- the network attempts denied by the offline guard (any denial fails a local-only capture);
- the date and machine.

`claimsDemonstration: true` requires a cleared DEMO_CAPTURE, and release rights report `DEMO_RECEIPT_REQUIRED` without one. Code excerpts use a CODE receipt: file path, sha256, line range.

## 4. The licence manifest

Every non-generated asset has one manifest row before any shot uses it.

| Field | Content |
|---|---|
| `id`, `kind` | asset id used by shots; capture, code, image, footage, audio |
| `source` | where it came from: own capture, Wikimedia Commons, Openverse, project file |
| `page_url` | the human-readable source page (not only the file URL) |
| `author` | creator name as given by the source |
| `license`, `license_url` | the SPDX or CC id and its deed URL |
| `attribution_required` | true/false, plus the exact credit line |
| `sha256` | of the stored file |
| `retrieved_at` | date and time of download or capture |
| `rights_status` | CLEARED, NEEDS_OWNER_APPROVAL or REFUSED |
| `owner_approval_needed` | true for BY-SA, recognisable people, trademarks or logos in frame |
| `shot_mapping` | which beat and shot ids use it, and how (full frame, crop, still with push) |
| `usage_scope` | what the asset may support: context only, or evidence (captures only) |

Rules:
- **Record provenance at download time.** It cannot be recovered later.
- **Check the licence at the source.** Uploaders set licences and can be wrong, so open the source page once to confirm before marking it CLEARED.
- **CC-BY:** allowed, with the credit in the description.
- **BY-SA:** flagged for owner approval (share-alike may reach the whole video).
- **Allowed:** CC0 and public domain.
- **Openverse:** filter to licences that permit commercial use and modification.
- **Wikimedia:** skip files with no machine-readable licence.
- **Re-use:** never use the same clip twice in one video. If no clip matches, a still with a slow push is the fallback.

## 5. Refused, always

- **Licences:** non-commercial (NC) or no-derivatives (ND).
- **Untraceable sources:**
  - anything found by Google image search or any search engine's image tab;
  - direct-download "random image" endpoints;
  - files with no traceable licence.
- **Third-party material:**
  - logos redrawn, traced or recreated, and logos used to imply endorsement;
  - competitor media (their videos, thumbnails, voices). Name competitors only;
  - product screenshots downloaded from the web. Capture our own, under editorial comparison, cropped to the factual part.
- **Audio:**
  - audio of unknown provenance, including SFX packs bundled in audited repos;
  - in-app platform music.
- **Generated images:** presented as real, or used as evidence. They are illustration only and labelled so.
- **People:** recognisable people without owner approval.
- **Fetching:**
  - assets fetched at render time;
  - remote URLs inside a scene.

## 6. Claims that depend on assets

- **"Made with code":** say it only when no capture, image or recorded audio is composited into the thing being claimed. Scope the claim to what is true ("these visuals").
- **"Demonstration":** use the word only with a cleared DEMO_CAPTURE.
- **Proof coverage:**
  - when a demonstration is claimed, real proof covers at least 15% of the runtime;
  - otherwise, below 15% is only a warning, but the title must not promise a demo.
- **Official pricing pages** shown in a `receipt_card` need:
  - a brief fact with its source domain and path;
  - the retrieval date;
  - the billing basis.
  The screenshot itself must be our own capture.

## 7. How assets reach the model

The request lists available receipts by id and kind. The director pack then adds:
- `assets-capture.md` when a DEMO_CAPTURE is listed;
- `assets-image.md` when IMAGE receipts are listed;
- `assets-generated.md` when neither is.

The model can only reference listed asset ids. An id it invents fails the schema (`unknown asset id`).
