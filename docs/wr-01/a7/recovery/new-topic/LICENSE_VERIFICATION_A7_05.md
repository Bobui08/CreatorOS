# A7-05 license and terms verification (2026-12-11)

Scope: slot a7-05 "Read This Before You Monetize a Free AI Voice", request `a7-05-free-voice-r3`.
All captures were made automatically from live public pages (headless Chromium, no login, 390 × 844 CSS px at 3×, mobile emulation). They are unedited: rectangular clips of the page, with nothing highlighted, annotated or hidden. Each capture's full original page is kept next to it. Folder: `E:\Downloads\wr-studio-a7-captures\`.
This is a reading of published terms, not legal advice.

## 1. ElevenLabs Terms of Service (re-verified)

| Item | Value |
|---|---|
| URL | https://elevenlabs.io/terms-of-use (HTTP 200) |
| Page title | "ElevenLabs Terms Of Service (Non-EEA)" |
| Last Updated | 09 October 2026 |
| Captured | 2026-12-11T16:02Z |
| Clause | Section 1(c) Use Restrictions. (i) Free User: non-commercial purposes only. (ii) Paid User: commercial purposes, and still subject to the Prohibited Use Policy. |
| Excerpt | `elevenlabs-terms-1c-mobile-390.png`, sha256 `a448c1783efc7af9bce1d8accb9f4a1a584ffa223204a86c1e8c8843c5a337bf`, 1098 × 1206 px. Runs from "(c)" to the end of "(ii) … Prohibited Use Policy.", measured with a DOM Range. |
| Full original | `elevenlabs-terms-full-original-mobile.png`, sha256 `8c5d22c36fc313a8fb763b48a7c88cd1f918f1c014071a2b77aac5535dd76203` |
| Provenance | `elevenlabs-terms-mobile-capture.json` (URL, final URL, status, time, sticky-header offset, exact excerpt text) |

**Scope.**
- This is the **non-EEA** version. The video's audience is US creators, so it is the version that applies to them. EEA users have a separate version, which is not quoted.
- The clause applies to the ElevenLabs **Services** and their **Output**.
- The video does not claim anything about other providers' terms. It tells viewers to read the terms of the tool they use.

**Earlier capture.** `elevenlabs-terms-1c-use-restrictions.png` (900 px, receipt `rc-a705-terms-1c`, CLEARED) is kept, but r3 now uses the mobile excerpt. At a 390 px width the same clause wraps into short lines, so it stays readable when fitted to a 9:16 frame. Readability in the video is still measured on the rendered page by the proof probe.

## 2. Kokoro-82M: model, voices and commercial use are separate questions

| Question | Finding | Source |
|---|---|---|
| Model weights license | The card metadata lists `License: apache-2.0`. The card text says "With Apache-licensed weights". | https://huggingface.co/hexgrad/Kokoro-82M |
| Deployment / commercial use | The card says it can be deployed anywhere from production environments to personal projects. It also says Kokoro has been deployed in numerous projects and commercial APIs. Apache-2.0 itself allows commercial use, subject to its notice conditions. | same |
| Voice files (`voices/*.pt`, e.g. am_michael) | **No separate license is stated.** The files sit in the same Hugging Face repository, whose repository-level license tag is apache-2.0. The card does not say how af_heart or am_michael were made. | same; https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md |
| Training data | The authors say the model was trained only on permissive or non-copyrighted audio: public domain audio, Apache/MIT-licensed audio, and synthetic audio from closed TTS models. This is their own statement; no dataset list backs it. | model card |
| am_michael | Listed under American English. Target quality B, training duration "H hours", overall grade C+. | VOICES.md |
| Inference library | github.com/hexgrad/kokoro is Apache-2.0. | https://github.com/hexgrad/kokoro/blob/main/LICENSE |
| Caveat | espeak-ng (GPL) is used as a fallback for out-of-dictionary English and some other languages. It is a dependency of the local install, not of the audio output. The video makes no claim about it. | github README |

**Conclusion for the video.**
- WR may say that the model card lists apache-2.0 and calls the weights Apache-licensed.
- WR may say that the narration is the local Kokoro voice am_michael.
- WR must NOT say "guaranteed", "100% free" or "unlimited", or claim a separate license for the voice files.
- The request's facts `f-kokoro-license` and `f-kokoro-voices` now say exactly this, including "the card names no separate licence for them".
- The voice receipt `rr-voice-kokoro` (CLEARED earlier) covers the local voice. This verification does not change it.

| Capture | File | sha256 |
|---|---|---|
| Model card intro paragraph (shown, AUDIENCE_PROOF) | `kokoro-card-apache-weights.png` (1122 × 663) | `d65a159d7b1e6e814f65709c3a19f5e03efe5b8cdbae740be9e6b002409d08ad` |
| Model card full original | `kokoro-card-apache-weights-full-original.png` | `def9fa30823491b0e65d1414c43974eab31effe499ac6452259c0e149a046235` |
| VOICES.md am_michael row (INTERNAL, verification only) | `kokoro-voices-am-michael.png` | `32dd281a6d95949b6b62c52be13c33a8e4c1d418521d4167296233236ab44aec` |
| VOICES.md full original | `kokoro-voices-am-michael-full-original.png` | `6037ffe55d46404935f7acf3813944d27bca5bdec63c1c7ca6f0e378ec47569a` |

Provenance: `kokoro-capture.json`. The old Kokoro card image, from the untrusted research archive, is no longer used by r3.

## 3. Owner attestation needed (not self-cleared)

| Receipt | File | Covers |
|---|---|---|
| `rc-a705-terms-1c-m` | `docs/wr-01/a7/recovery/new-topic/receipt-rc-a705-terms-1c-m.json` | the ElevenLabs mobile excerpt (sha `a448c178…37bf`) |
| `rc-a705-kokoro-live` | `docs/wr-01/a7/recovery/new-topic/receipt-rc-a705-kokoro-live.json` | the live Kokoro card excerpt (sha `d65a159d…08ad`) |

Both receipts validate against the schema. The owner running `receipt add` is the attestation.

Capture scripts: `.tmp/capture-terms/capture-mobile.ts` and `.tmp/capture-terms/capture-kokoro.ts`.
