# CP-A: việc owner đã chốt và đã chạy

**Trạng thái (2026-12-05): CP-A ENGINEERING ACCEPTED WITH LIMITATIONS.** ChatGPT đã review độc lập và owner đã chốt. Chi tiết ở `CP_A_HANDOFF.md`, mục "Independent review and owner decisions".

## 1. ĐÃ CHẠY XONG. KHÔNG CHẠY LẠI

| Bước | Kết quả | Ngày |
|---|---|---|
| A3: Stage 2, tạo `wr-publisher`, triển khai vào `E:\wr-publisher` | ✅ `A3 ALL OK`, digest `6cc3bee2…8de7` | 2026-12-05 |
| A4: probe native (phần Administrator + phía agent) | ✅ `P.1 PASS` 12/12, agent 25/25 | 2026-12-05 |

**Không** dán lại các khối A3/A4. **Không** tạo lại `wr-publisher`. Deployment hiện tại được giữ nguyên. Các file `A3_ONE_PASTE.ps1.txt`, `A4_ONE_PASTE.ps1.txt` và `A3_HUONG_DAN.md` chỉ còn làm hồ sơ lịch sử.

## 2. Đã chốt

| # | Quyết định |
|---|---|
| C1 | ✅ Duyệt proposal R1.4 `3ffa7dc8…4373` |
| C2 | ✅ Duyệt A4 và đã chạy |
| C3 | ✅ `SECURITY_BOUNDARY_NATIVE = PASS`, chỉ trong phạm vi CP-A |
| C4 | ✅ Chọn (a): giữ nguyên lịch sử git cục bộ, không viết lại. **Không push** nhánh hay lịch sử nào chứa `e75cfd9` cho đến khi owner duyệt cách xử lý thông tin cá nhân |
| C5 | ✅ Đồng ý về nguyên tắc: tạo tài khoản admin riêng `wr-admin` trước checkpoint D. Cần trình proposal chính xác (quyền, rollback) trước khi làm. Không hạ quyền tài khoản Windows hiện tại |
| C6 | ✅ Ưu tiên (a): bảo vệ bằng ACL của hệ điều hành (placeholder có bảo vệ). Node permission model chỉ là lớp phòng thủ bổ sung. Kết quả kiểm tra ban đầu ở `CP_A_HANDOFF.md`. Chưa tạo thư mục, chưa đổi ACL |

## 3. Chuyển sang checkpoint C (mỗi việc cần duyệt riêng)

- Thay `data\owner.key` giả (TEST_ONLY), và vô hiệu mọi approval giả.
- Diễn tập rollback native trên fixture dùng-một-lần. Không đụng publisher đang chạy.
- N8 (placeholder `E:\node_modules`): proposal kèm test tấn công native. **Phải xong trước checkpoint D.**
- T12 / `wr-admin`: proposal kèm quyền và rollback. **Phải xong trước checkpoint D.**
- Bộ đọc inbox có giới hạn, DPAPI, kiểm tra danh tính publisher, gắn live executor.
- Cập nhật bản publisher an toàn.
- Từ review CP-B:
  - CR-CPB-01: không tự ký biên nhận chưa ký từ nơi agent ghi được; phải qua đường duyệt tin cậy của owner.
  - CR-CPB-02: khi niêm phong, kiểm lại đủ SHA video, digest bản quyền, phạm vi và khai báo.
  - CR-CPB-03: kiểm bản quyền và thu hồi ngay trước khi gửi đi.
  - CR-CPB-04: thêm test chống sửa phạm vi, khai báo, gắn video và dùng lại approval.

## 4. Tiếp theo

Checkpoint B (xem video master và ghi nhận bản quyền). Hướng dẫn ngắn: `E:\Downloads\wr-studio\docs\wr-01\a5-r1\checkpoint-b\HUONG_DAN_B.md`. **Đã xong (2026-12-05)** (xem mục 5).

Vẫn giữ: `A5_SECURITY_GATE = HOLD` · `LIVE_PUBLISHING_READY = NO` · `OAUTH_LIVE = NOT_RUN` · `LIVE_UPLOAD = NOT_RUN` · `HUMAN_PLAYBACK = PASS (CP-B, chờ niêm phong ở C)` · `MACOS = NOT_RUN` · `EXTRA_COST = $0` · `A6 = NOT_STARTED`

## 5. Checkpoint B: XONG (2026-12-05)

Bạn đã **APPROVE** video master `59254f06…ca68`, chấp nhận GSAP, và chọn ba giá trị khai báo đều `false`. Biên nhận ở `../cp-b/OWNER_PLAYBACK_RECEIPT.json`, phạm vi `YOUTUBE_PRIVATE_CANARY_ONLY`, trạng thái `PENDING_TRUSTED_BINDING`. Không render lại video Win+V. Bước tiếp: ChatGPT review CP-B. CP-C cần GO riêng.

**Review CP-B (2026-12-05): ACCEPTED.** Chờ Execution Prompt CP-C. Không tự bắt đầu CP-C hay CP-D.
