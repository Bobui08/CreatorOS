# WR-01.A7 — Vòng duyệt của owner số 1 (gom theo thứ tự phụ thuộc)

Tài liệu chỉ hướng dẫn. Không lệnh nào ở đây được agent tự chạy thay owner. Mỗi bước chỉ chạy khi owner đồng ý. Nếu lỗi, chép nguyên dòng lỗi gửi lại.

## Nhóm A — PowerShell thường (KHÔNG chạy với quyền admin)

**A1 (XONG 2026-12-08: `feb6c8e6…46f1`, problems []; bản cũ giữ ở `settings.before-a7.json`, chỉ khác là thiếu `useG1Credits:false`, không mất cấu hình nào). Khôi phục cài đặt Antigravity (agy) về bản an toàn của A6.**
File `~/.gemini/antigravity-cli/settings.json` đã bị đổi sau A6 (sha `6cc8a257…` thay vì `feb6c8e6…`). Bản hiện tại không có `useG1Credits: false`, nên có thể dùng credit trả phí. Script `--write` không bao giờ ghi đè, vì vậy owner đổi tên file cũ thành bản sao lưu trước, rồi script tạo lại đúng bản A6:

```powershell
Rename-Item "$HOME\.gemini\antigravity-cli\settings.json" "settings.before-a7.json"
```
```powershell
cd E:\Downloads\wr-studio; node scripts/a6-agy-settings.ts --write
```

Kết quả mong đợi: `installed sha256 feb6c8e6… problems: []`. Lưu ý: cài đặt này chặn mọi tool action của agy, kể cả khi owner tự dùng agy.

**A2. Duyệt plan 30 ngày (13 slot).**
Agent đã đề xuất plan `a7-plan` **v2** theo quyết định owner 2026-12-08 (digest `ac4375ac543098795de858d5487e261f75ad754d0afc73c524b1234cb5154e7c`; v1 `95402db8…5014` không được duyệt) vào data dir riêng của A7. Owner đọc `docs/wr-01/a7/plan/CONTENT_PLAN_30D_A7.md` (v2: 7 READY, 6 HOLD) trước khi duyệt. Plan không cho phép upload. Mỗi video vẫn cần owner xem hết và gõ cụm xác nhận riêng.

```powershell
cd E:\Downloads\wr-studio; node apps/cli/src/main.ts plan approve work-rewired a7-plan 2 --data .tmp/a7-data --ws wr01
```

Nếu muốn bắt đầu thứ Ba 15/12 thay vì thứ Hai 14/12, nhắn lại để agent dời ngày, tạo v2 rồi mới duyệt.

**A3. Đặt creative profile cho kênh (owner-only).**
Profile `wr-creative` **rev 2** (đối chiếu Creative Production Bible, xem `research/PROFILE_BIBLE_COVERAGE.md`), digest `56e2c71d8ae11d0a3533af3b95ebb80bd8f01b9aab9ff9fa4025be2813f93e01`, gồm các pillar P01–P04, các format A/E/F/B, màu #101113/#C7F94E/#F5F5F0 và tốc độ caption.

```powershell
cd E:\Downloads\wr-studio; node apps/cli/src/main.ts production profile work-rewired --file docs/wr-01/a7/research/creative-profile-wr-v2.json --data .tmp/a7-data --ws wr01
```

## Nhóm B — sau A1 (cần duyệt đúng digest)

**B1. Canary agy v2** (1 lần gọi thật, primary QUOTA là giả lập, bundle chỉ dùng cho canary). Digest phê duyệt có chứa hash của settings, nên agent sẽ tính lại digest sau A1 rồi đưa owner lệnh có `--approve <digest>`.

## Nhóm C — benchmark (mỗi lần gọi model thật hoặc mỗi lần render đều cần owner đồng ý)

Ba ứng viên R3:
- VIDEO_01 (code animation): READY.
- VIDEO_03 (giới hạn 5 giờ): HOLD. Gói owner dùng là team, không phải $20 Pro, nên phải sửa lời hoặc làm thử nghiệm đo.
- Make vs n8n: HOLD. Cần tài khoản và cài đặt.

Agent đề xuất làm VIDEO_01 trước và thay hai slot HOLD bằng slot READY khác biệt (a7-04 connectors, a7-06 CSV→chart) để có 3 proof style khác nhau.

## Nhóm D — PowerShell admin (cửa sổ elevated như A6), sau khi có video được chấp nhận

D1 (XONG 2026-12-08, `evidence/s15-owner-run.txt`). Cài release S15: commit `404d850`, digest `d2e487e67891a134624e47c713acb5377ac0f00dba5f9ca58cb7431e15665e9c`. Hai bản build khớp 39.731/39.733 file, phần khác là 2 file trạng thái pnpm, giống mẫu đã chấp nhận ở A5.R1 (`evidence/s15-reproducibility.txt`). File dán một lần là `S15_A7_ONE_PASTE.ps1.txt` (sha256 `eeea7f7412cd92a8a6dc8ebfabd65944c7491273fdb8c9fbed86d07f63bfad74`). Bước này có thể làm ngay, không phụ thuộc nhóm A.
D1b. Kết nối YouTube upload hiện nằm ở scope `wr01/yt-canary`. Plan dùng `wr01/work-rewired`, nên cần `Invoke-Pub scope-init wr01 work-rewired` và `Invoke-Pub yt-connect wr01 work-rewired` (consent lại, cùng kênh test). Việc này để vòng 2.
D2. `Invoke-Pub import-plan …` cho plan đã duyệt.
D3. `Invoke-Pub slot-bind …` (xem hết video và gõ cụm PLAYBACK, rồi gõ cụm BIND).
D4. Tối đa 1 upload private: `Invoke-Pub slot-upload …` (gõ cụm UPLOAD-SLOT, kiểu private, không publishAt).

Gia hạn OAuth trước khoảng 2026-12-14 16:31Z (Testing mode chỉ cho 7 ngày). Lệnh slot sẽ dừng khi hết hạn và báo `yt-connect … --renew`.
