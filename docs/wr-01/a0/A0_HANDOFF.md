# WR-01.A0 — HANDOFF (Feasibility, Repository Audit & Multi-Agent Routing)

- **Ngày:** 2026-12-03 (Asia/Ho_Chi_Minh), run `wr01-a0-20261203`, khoảng 04:51Z → 06:40Z
- **Người thực hiện:** Claude Code (Opus 5.5), trong vai lead architect/QA. Không có quyền publish.
- **Phạm vi được giao:** chỉ A0. **Chưa bắt đầu A1.**

## 1. Kết luận

### **CONDITIONAL_GO → đề xuất GO_A1_CORE_ONLY**
A1 chỉ xây core: schema, queue, authorization, router mock, CLI/MCP/dashboard shell, lát cắt dọc mô phỏng. Mọi adapter live (agent, Composio, YouTube API, TikTok) **tắt mặc định**.

Reviewer độc lập (xem `INDEPENDENT_REVIEW.md`) cũng đề xuất GO_A1_CORE_ONLY: 0 P0, 5 P1. Cả 5 P1 đã sửa trong spike hoặc ghi rõ trong tài liệu, và đã thêm test + mutant cho từng P1.

| Trạng thái | Kết quả |
|---|---|
| Kiến trúc | **GO** |
| LIVE_PROVIDER_VERIFIED | **NOT_RUN** (chưa có lệnh gọi model nào) |
| LIVE_PUBLISHING_READY | **NO**: YouTube CONDITIONAL, Facebook CONDITIONAL, TikTok MANUAL_REQUIRED |
| WINDOWS_VERIFIED | chỉ ở mức spike + render probe |
| MACOS_VERIFIED | **NOT_RUN** |
| Toàn dự án | **Không** được coi là "fully verified" |

## 2. Vị trí và trạng thái Git
- Workspace mới, tách biệt: **`E:\Downloads\wr-studio`**. Đã `git init` local (nhánh `main`), không có remote.
- **Chưa commit**, vì chủ dự án chưa cho phép. Mọi file đang ở trạng thái untracked (`?? .gitignore`, `?? docs/`, `?? spikes/`).
- Thay cho code SHA: `docs/wr-01/a0/SHA256SUMS` ghi SHA-256 của mọi file A0.
- Spec gốc được chép nguyên bản vào `docs/spec/`, có SHA-256 trong SHA256SUMS.
- LumReels:
  - Bản local đã audit và dùng để render: `355da7331bab9d9f02ae70cec415de9a3de0766d`.
  - Upstream HEAD: `699e9395d8ed3427674bf369b1065bd2e9dca8f4` (đã có tag v0.2.0).
  - Repo LumReels **không bị sửa**. File `package-lock.json` đã bị sửa từ trước A0, do chủ dự án chạy `npm audit fix`.

## 3. Kết quả theo track
| Track | Kết quả | Mức bằng chứng |
|---|---|---|
| A1 LumReels | Đã map đủ giao diện CLI/REST/MCP (xem RESEARCH_AND_REUSE_MATRIX §2). Cách tích hợp: `make --mode manual`, rồi router của WR viết scene, rồi `submit_scene`, rồi `render`. Đã render 2 video tổng hợp (9:16 dài 5 s, 16:9 dài 3 s), có ffprobe + SHA-256, 0 lỗi decode | NATIVE_LOCAL_VERIFIED (Windows) |
| A2 Repo | Postiz là AGPL nên chỉ tham khảo. Composio SDK: dùng EXTEND. Upload-Post bị loại vì bản free không có TikTok | DOC_ONLY |
| B Platform | **YouTube:** từ 2026-11-02 dự án chưa verify đã được upload public; upload có bucket quota riêng. Nhưng **schema Composio không có `publishAt` và `containsSyntheticMedia`**. **Facebook Reels:** Composio có lịch native và cờ AI. **TikTok:** chưa có đường tự động hợp lệ nào ở mức $0, nên MANUAL_REQUIRED | DOC_ONLY (reviewer đã xác nhận 3 điểm then chốt) |
| C Agent | Claude 2.1.333 đã cài. agy 1.5.18 đã cài nhưng không nằm trên PATH. Codex CLI **chưa cài**. Router mock pass 30 test. 21/21 mutant guard bị kill | CLI: LOCAL_HELP + DOC; router: FIXTURE_VERIFIED; live: NOT_RUN |
| D Kiến trúc | 10 ADR, data/state contract, A1 plan, bảng traceability. Đã chạy E2E mô phỏng đủ 3 nền tảng (thành công / lỗi tạm thời / manual), có reconcile, DST, offline, emergency stop | FIXTURE_VERIFIED |

## 4. Exit gates
| Gate | Kết quả | Ghi chú |
|---|---|---|
| G0 Giữ nguyên yêu cầu + phạm vi | PASS | Không thay quyết định nào của chủ dự án. Các điểm lệch spec được nêu thành câu hỏi D-01..D-08 |
| G1 Nguồn, phiên bản, license | PASS | SHA + license được ghi trong RESEARCH/COST register. Còn mở: các model card |
| G2 Platform + consent | PASS | TikTok ghi trung thực là MANUAL_REQUIRED. Consent bắt buộc theo từng post được mô hình hoá riêng |
| G3 Router failover | PASS (fixture) | CLI thật: chỉ có help/version. Smoke live: NOT_RUN |
| G4 Engine + render nhỏ | PASS (Windows, render silent ở chất lượng draft) | Lỗi lint của LumReels runtime ghi là P2. Audio/TTS: NOT_RUN |
| G5 Không ghi/tốn phí/lộ secret trái phép | PASS | Chi tiết ở QA_REPORT §4 |
| G6 Kiến trúc A1 nhất quán | PASS (có điều kiện) | Các điểm P2 của review đã đưa vào A1 plan |
| G7 Review độc lập | PASS có giới hạn | Reviewer là Claude subagent với context mới, **cùng vendor** với người làm. Review chéo provider: NOT_RUN (Codex chưa cài; gọi agy chưa được duyệt). Reviewer chưa xem lại các bản sửa |

## 5. Blocker và rủi ro
| Mức | Nội dung |
|---|---|
| P1 (A5) | YouTube native schedule + nhãn AI không đi được qua Composio. Cần ADR cho adapter YouTube Data API trực tiếp, kèm phê duyệt của chủ dự án (D-03) |
| P1 (A5) | Reconcile bằng marker mới chỉ là giả thuyết. Upload YouTube không có idempotency key, nên A5 phải chứng minh được cách gắn marker và tìm lại nó trên từng nền tảng |
| P1 (A4) | Chưa có smoke live nào cho agent. Chưa xác minh nguồn billing (`apiKeySource`) và chưa xác minh `useG1Credits` của agy đang tắt |
| P2 | Chưa có bằng chứng macOS. Lint error từ LumReels runtime. Chưa render có audio/chất lượng `looks`. Composio: giới hạn kích thước và TTL khi staging file chưa rõ. Buffer free + TikTok mới chỉ thấy qua kết quả search |

## 6. Quyết định cần chủ dự án (tóm tắt; chi tiết ở A1_IMPLEMENTATION_PLAN)
- **D-01:** Đặt repo ở `E:\Downloads\wr-studio`. Có cho phép commit local không?
- **D-02:** Dùng better-sqlite3 hay `node:sqlite`?
- **D-03:** Có cho làm adapter YouTube API trực tiếp không?
- **D-04:** Có duyệt 2 lệnh smoke (Claude 1 call, agy 1 call) không, và chạy ở phase nào?
- **D-05:** Có kiểm tra tier Composio ở chế độ chỉ đọc không?
- **D-06:** Có loại edge-tts khỏi audio phát hành không?
- **D-07:** Reddit chỉ đọc thủ công?
- **D-08:** Lấy máy macOS ở đâu để kiểm chứng?

**Ra mắt kênh ngày 07/12:** đăng tay độc lập với WR-01, vì WR-01 chưa sẵn sàng publish.

## 7. Artifact (tất cả nằm trong `E:\Downloads\wr-studio`)
**`docs/wr-01/a0/`**
- `A0_HANDOFF.md`
- `INDEPENDENT_REVIEW.md`
- `QA_REPORT.md`
- `RESEARCH_AND_REUSE_MATRIX.md`
- `PLATFORM_CAPABILITY_MATRIX.md` + `platform-capabilities.json`
- `AGENT_CAPABILITY_MATRIX.md` + `agent-capabilities.json`
- `ARCHITECTURE_ADRS.md`
- `DATA_AND_STATE_CONTRACTS.md`
- `A1_IMPLEMENTATION_PLAN.md`
- `TRACEABILITY.md`
- `COST_AND_LICENSE_REGISTER.md`
- `RUNBOOK.md`
- `SHA256SUMS`

**`docs/wr-01/a0/evidence/`**
- `INDEX.md`
- `research/` (TRACK_A2, B, C, D2; danh sách URL; npm versions)
- `logs/` (help output, render log, ffprobe, test log, mutation log)
- `e2e_fixture_run.json`

**`spikes/`** (code thử nghiệm, sẽ bỏ, không phải code production)
- `router/`, `queue/`, `e2e/`, `lib/`, `mutation/`, `render-probe/`

**`docs/spec/`:** 3 file spec gốc.

## 8. Đề xuất bước tiếp theo
Chủ dự án và ChatGPT review A0. Nếu đồng ý, ra lệnh **"GO WR-01.A1 — core only"** kèm câu trả lời cho D-01…D-03. Không tự động sang A1.
