# Checkpoint B: hướng dẫn ngắn (CHƯA BẮT ĐẦU, cần GO riêng)

**Mục tiêu:** owner tự xem **đúng** file master của canary và xác nhận bản quyền. Kết quả ghi vào kho dữ liệu của publisher (`E:\wr-publisher\data`). Không OAuth, không upload, không cần quyền Administrator cho phần xem.

| Mục | Giá trị |
|---|---|
| Master | `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4` |
| SHA-256 | `59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68` (9,293,438 byte; TECHNICAL_QA PASS) |

## Bước 1: owner xem video (PowerShell thường, không cần Administrator)

Kiểm hash. Kết quả phải là `True`:

```powershell
(Get-FileHash -Algorithm SHA256 -LiteralPath 'E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4').Hash.ToLower() -eq '59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68'
```

Mở video để xem hết:

```powershell
Invoke-Item -LiteralPath 'E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4'
```

Khi xem, kiểm tra:
- hình và tiếng không lỗi;
- không có nội dung bạn không có quyền dùng (nhạc, logo, hình ảnh người thật);
- nội dung có phải dành cho trẻ em không (`selfDeclaredMadeForKids`);
- có dùng media tổng hợp/AI cần khai báo không (`containsSyntheticMedia`).

## Bước 2: ghi nhận (agent chuẩn bị, owner chạy)

- Lệnh ghi là `wr publish playback <ch> 59254f06…ca68 --statement "…"`, rồi kiểm tra bản quyền (rights attestation) phải ra `CLEARED`.
- Lệnh phải chạy **dưới danh tính `wr-publisher`**, vì agent không ghi được vào `data\`.
- Khi có GO B, agent sẽ trình **lệnh chính xác**: cách chạy như P.1, kênh `<ch>`, câu xác nhận, digest. Owner chạy trong cửa sổ Administrator đã làm sạch môi trường, giống A4.
- Không migration owner DB v3. Nếu kho publisher chưa có schema, agent sẽ dừng và báo, không tự tạo.

## Owner cần gửi khi ra GO B

1. Kết quả `True` của lệnh kiểm hash.
2. Câu xác nhận đã xem hết và nội dung hợp lệ, kèm hai lựa chọn: dành cho trẻ em (có/không), media tổng hợp (có/không).
3. Kênh (`<ch>`) dùng cho canary trong kho WR.

Sau checkpoint B: `HUMAN_PLAYBACK = RECORDED_BY_OWNER`. Mọi cờ live khác giữ nguyên.

**Cập nhật theo GO CP-B (2026-12-05):** Bước 2 không ghi vào kho publisher trong CP-B. Lý do: kho đó chỉ có `owner.key` giả (TEST_ONLY) và không được dùng khóa này để niêm phong. Quyết định của owner được lưu thành `cp-b/OWNER_PLAYBACK_RECEIPT.json` với trạng thái `PENDING_TRUSTED_BINDING`. Checkpoint C sẽ niêm phong nó bằng khóa thật.
