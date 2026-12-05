# A3: Hướng dẫn Stage 2 cho owner (tiếng Việt)

Nguồn lệnh duy nhất là proposal **R1.2**: `E:\Downloads\wr-studio\docs\wr-01\a5-r1\NATIVE_BOUNDARY_PROPOSAL_R1.md`.
- SHA-256: `9f53fef693f483f5aa8204368c5a8e4885e5fc63eb6ad4f6a20405e8e53855fb`.
- Bạn chép từng khối từ §4.2 của file đó. Tài liệu này chỉ giải thích và cho biết giá trị cần điền.

Release đã chấp nhận ở A2:
- commit `e4fb23a15bb4cbdd80c0821b75777963c66957e7`;
- digest `6cc3bee2233d50277a7f63c954c932f50da9292d32cd3e045eb2e5ebd6508de7`.

Tổng thời gian khoảng 30–45 phút, phần lớn là để 2.4 và 2.7 quét 37.440 file.

**Quy tắc chung**
- Dán từng khối một.
- Mỗi khối kết thúc bằng dòng `… OK`. Nếu khối in ra lỗi màu đỏ: **dừng lại, không dán khối tiếp theo**, rồi gửi tôi đúng dòng lỗi (không gửi mật khẩu).
- Không bao giờ gửi mật khẩu vào chat.

## Bước 0: kiểm tra trước, KHÔNG cần Administrator

1. Thoát hẳn app Claude: chuột phải icon ở khay hệ thống → Quit. Từ giờ đến hết A3 không có agent nào chạy.
2. Mở Windows PowerShell thường từ Start menu và dán lệnh sau. Nó kiểm tra lại hai digest ngay trước khi triển khai.

```powershell
(Get-FileHash E:\Downloads\wr-studio\docs\wr-01\a5-r1\NATIVE_BOUNDARY_PROPOSAL_R1.md -Algorithm SHA256).Hash.ToLower(); (Get-Content E:\Downloads\wr-studio\.tmp\wr-release-2\e4fb23a15bb4cbdd80c0821b75777963c66957e7\release-digest.txt).Trim()
```

- **Mong đợi:**
  - dòng 1 là `9f53fef693f483f5aa8204368c5a8e4885e5fc63eb6ad4f6a20405e8e53855fb`;
  - dòng 2 là `6cc3bee2233d50277a7f63c954c932f50da9292d32cd3e045eb2e5ebd6508de7`.
- **Dừng nếu** một trong hai dòng khác.
- Dòng 2 chỉ để đối chiếu nhanh. Bước 2.4 mới là bước hash lại từng file của bản đã chép vào vùng chỉ admin truy cập được.

## Bước 1: mở shell Administrator an toàn (CẦN Administrator)

1. Nhấn Win+R, gõ `C:\Windows\System32\cmd.exe /d`, rồi nhấn **Ctrl+Shift+Enter** và chấp nhận UAC.
2. Trong cửa sổ cmd đen, dán **lần lượt từng dòng** của §4.2 bước 3:
   - hai dòng `for /f …`;
   - dòng `set "PSModulePath=…"`;
   - dòng `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NoLogo`.

   **Mục đích:** xoá các biến có thể nạp DLL lạ, và không cho PowerShell nạp module từ thư mục Documents (agent ghi được thư mục đó).
3. **Mong đợi:** dấu nhắc đổi thành `PS C:\WINDOWS\system32>`.

## Bước 2: dán các khối của §4.2 (CẦN Administrator, cùng cửa sổ đó)

| Khối | Mục đích | Mong đợi | Dừng khi | Khôi phục nếu lỗi |
|---|---|---|---|---|
| H.0 | Làm sạch shell; kiểm tra module, PATH và công cụ System32 | `H.0 OK C:\WINDOWS\system32` | bất kỳ lỗi nào: **đóng cửa sổ, không làm tiếp**, coi như tài khoản có thể đã bị can thiệp, báo tôi | chưa có gì thay đổi |
| 2.0 | Nhập giá trị và kiểm tra điều kiện. **Trước khi dán, sửa 4 dòng đầu** (xem bên dưới) | `2.0 OK` | lỗi `exists`, `digest format`, `SID format` | chưa có gì thay đổi |
| 2.1 | Tạo user `wr-publisher` (không phải admin). Bạn tự gõ mật khẩu mới vào dấu nhắc (gõ không hiện chữ) và tự lưu mật khẩu | `2.1 OK PubSid=S-1-5-21-…`. **Ghi lại PubSid** | lỗi | R.P (§6) |
| 2.2 | Tạo `E:\wr-publisher` chỉ admin truy cập được, ghi `deploy-state.json` | `2.2 OK` | lỗi | R.P |
| 2.3 | Chép release vào `.staging` (bỏ junction) | robocopy in bảng tóm tắt, rồi `2.3 OK` (1–3 phút) | lỗi | R.P |
| 2.4 | **Hash lại từng file** đã chép, so với digest bạn gõ; từ chối thư mục rỗng | `2.4 OK digest=6cc3bee2…8de7` (10–20 phút, đứng yên là bình thường) | `STAGED DIGEST MISMATCH` hoặc `empty folders`: **không làm tiếp**, báo tôi | R.P |
| 2.5 | Sắp xếp app, runtime và các thư mục data/vault/logs/outbox/inbox | `2.5 OK` | lỗi | R.P |
| 2.6 | Cấp quyền theo SID (icacls, không dùng `/t`) | `2.6 OK` | lỗi `icacls …` | R.P |
| 2.7 | Kiểm từng file/thư mục: không có link, owner đúng, chỉ đúng quyền; ghi `deploy-record.json` | `2.7 OK` (10–20 phút) | `2.7 ACL CHECK FAILED` kèm danh sách: **không tự sửa ACL**, gửi tôi danh sách | R.P, hoặc sửa đúng ACE được báo rồi chạy lại 2.7 |

**Bốn dòng đầu của 2.0, điền như sau:**

```powershell
$Root = 'E:\wr-publisher'
$Rel = 'E:\Downloads\wr-studio\.tmp\wr-release-2\e4fb23a15bb4cbdd80c0821b75777963c66957e7'
$Digest = '6cc3bee2233d50277a7f63c954c932f50da9292d32cd3e045eb2e5ebd6508de7'
$AgentSid = '<SID dòng "agent user SID" Stage 1 in ra; tôi gửi trong chat>'
```

- **Hãy tự gõ digest**, đừng chép từ file trong `.tmp`.
- Phải dán tất cả các khối trong **cùng một cửa sổ**. Nếu lỡ đóng cửa sổ giữa chừng, các khối sau sẽ báo `missing $… in this window`. Khi đó đừng chạy lại 2.1, vì user đã được tạo rồi: báo tôi.

Xong 2.7: **đóng cửa sổ Administrator** rồi mở lại app Claude và báo "A3 xong" kèm các dòng `… OK`. Không gửi mật khẩu.

## Khi một khối lỗi: khôi phục bằng R.P (CẦN Administrator)

1. Mở shell an toàn như Bước 1, dán H.0.
2. Dán khối R.P (§6) nguyên văn. Đây là **chạy thử**: nó chỉ in `PLAN: …` mà không xoá gì. Gửi tôi dòng PLAN.
3. Chỉ khi tôi và bạn thống nhất, bạn mới:
   - sửa dòng đầu của R.P thành `$DryRun = $false`;
   - dán lại và gõ đúng `RECOVER E:\wr-publisher`;
   - chạy R.1, rồi R.3, R.4, R.5 theo bảng §6.
4. R.3 chỉ xoá bằng `rmdir /s` (lệnh này không đi vào junction), và nó tự dừng nếu gặp mục lạ. **Không** dùng `robocopy /MIR`, `Remove-Item -Recurse`, `takeown /r` hay `icacls /t`.

## Sau A3

- **A4:** chạy probe native. Cần bạn duyệt riêng, và chỉ dùng secret giả.
  - Phía agent: lệnh không cần Administrator ở §4.3.
  - Phía publisher: khối P.1 trong shell an toàn.
- **N8 vẫn là blocker bắt buộc trước checkpoint D/OAuth.** Chưa xử lý N8 thì không đưa credential thật vào publisher.
- `A5_SECURITY_GATE = HOLD`, `LIVE_PUBLISHING_READY = NO`, `EXTRA_COST = $0`.
