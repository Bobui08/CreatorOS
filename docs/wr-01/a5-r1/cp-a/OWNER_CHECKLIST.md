# CP-A: việc owner cần chốt và cần chạy

Agent đã chuẩn bị xong mọi phần không cần quyền Administrator. Trạng thái A0–A5 ở `CP_A_HANDOFF.md`.

## 1. Cần bạn CHỐT (trả lời trong chat)

| # | Chốt | Ghi chú |
|---|---|---|
| C1 | **Duyệt proposal R1.4**: SHA-256 `3ffa7dc87ffbd5dac16ff7f0f01a5d76563084bdd769f0a22e38e3520f324373` | Bản này bao gồm khối dán A3 (`a95cd4d9…`) và khối dán A4 (`3fa42086…`). Thay thế R1.3. |
| C2 | **Duyệt A4 (probe native)** chạy cùng lúc với A3 | A4 chỉ dùng secret giả: một `data\owner.key` ngẫu nhiên (phải đổi ở checkpoint C) và `vault\dummy-sentinel.txt`. Không OAuth, không upload. |
| C3 | ✅ **Đã ghi PASS (2026-12-05)**: agent 25/25, P.1 12/12. **Ghi nhận SECURITY_BOUNDARY_NATIVE** | Chỉ ghi PASS nếu mọi probe bắt buộc đều PASS. `A5_SECURITY_GATE` vẫn giữ HOLD. |
| C4 | **Lịch sử git:** commit cục bộ `e75cfd9` còn tên user Windows | Có hai lựa chọn: (a) giữ nguyên, vì chưa push, và **không bao giờ push** commit đó; (b) viết lại lịch sử. Agent đề xuất (a) cho đến khi cần push. |
| C5 | **T12:** tài khoản admin riêng | Không bắt buộc cho CP-A, vì H.0 đã chặn các vector đã biết. Nên làm trước checkpoint D. |
| C6 | **N8 (blocker trước checkpoint D/OAuth)** | Chọn (a): một thư mục `E:\node_modules` giữ chỗ, chỉ admin truy cập được (cần duyệt riêng). Hoặc (b): Node permission model ở checkpoint C. |

## 2. Cần bạn CHẠY (một lần ngồi, khoảng 5 phút thao tác, máy chạy 45–60 phút)

Làm theo mục **"CÁCH NHANH"** trong `E:\Downloads\wr-studio\docs\wr-01\a5-r1\cp-a\A3_HUONG_DAN.md`:
1. Thoát Claude.
2. Mở cmd bằng quyền Administrator **qua Task Manager**. Thanh tiêu đề phải có `Administrator:`.
3. Dán 4 dòng vào cmd.
4. Dán lệnh kiểm hash A3, rồi dán khối A3, rồi gõ mật khẩu `wr-publisher` một lần. Chờ đến `A3 ALL OK`.
5. Dán lệnh kiểm hash A4, rồi dán khối A4. Chờ đến `A4 ADMIN PART DONE`.
6. Chụp màn hình, mở lại Claude và gửi ảnh.

## 3. Agent tự làm sau khi bạn gửi ảnh (không cần Administrator)

- Chạy probe phía agent (§4.3), đọc `E:\wr-publisher\outbox\probe-publisher.json`, rồi đưa cả hai JSON vào evidence (đã che thông tin cá nhân).
- Viết báo cáo native và cập nhật cờ trạng thái, `CP_A_HANDOFF.md`, `SHA256SUMS`, rồi commit cục bộ.
- Báo cho bạn kết quả cuối để chuyển ChatGPT (`CHATGPT_HANDOFF.md`).

## 4. Ngoài phạm vi CP-A (mỗi mục cần GO riêng)

Checkpoint B–F, OAuth, upload thật, scheduler, migration DB owner v3, A6, A7 (build xác định). `LIVE_PUBLISHING_READY = NO`.
