# A3 + A4: Hướng dẫn cho owner (tiếng Việt)

## CÁCH NHANH: một cửa sổ Administrator, hai lần dán (proposal R1.4)

Bạn thao tác tay khoảng 5 phút, rồi để máy chạy khoảng 45–60 phút. Mở sẵn file này bằng Notepad để chép lệnh.

1. **Thoát hẳn app Claude:** chuột phải icon ở khay hệ thống → Quit.
2. **Mở cmd bằng quyền Administrator qua Task Manager:**
   - nhấn Ctrl+Shift+Esc → bấm **Run new task**;
   - gõ `C:\Windows\System32\cmd.exe /d`;
   - **đánh dấu "Create this task with administrative privileges"** → OK.

   Thanh tiêu đề phải bắt đầu bằng `Administrator:`. Nếu không có chữ đó, dừng lại.
3. Dán **cả 4 dòng** dưới đây vào cửa sổ cmd (chuột phải để dán):

```bat
for /f "delims==" %v in ('set COR_ 2^>nul') do @set "%v="
for /f "delims==" %v in ('set COMPLUS_ 2^>nul') do @set "%v="
set "PSModulePath=C:\Windows\System32\WindowsPowerShell\v1.0\Modules"
C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NoLogo
```

   **Mong đợi:** dấu nhắc đổi thành `PS C:\Windows\System32>`.
4. **A3.** Chép lệnh dưới đây, chuột phải để dán vào cửa sổ đó, rồi Enter. Lệnh kiểm tra hash, rồi chép khối A3 vào clipboard.

```powershell
$p=(Get-FileHash E:\Downloads\wr-studio\docs\wr-01\a5-r1\NATIVE_BOUNDARY_PROPOSAL_R1.md -Algorithm SHA256).Hash.ToLower(); $b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\cp-a\A3_ONE_PASTE.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "proposal=$p"; "a3=$h"; if ($p -eq '3ffa7dc87ffbd5dac16ff7f0f01a5d76563084bdd769f0a22e38e3520f324373' -and $h -eq 'a95cd4d9737aa6254cd36f29770eeadeea8c915699f6141d52f2a98e4cdf7fdb') { Set-Clipboard -Value ([Text.Encoding]::UTF8.GetString($b)); 'COPIED A3 - chuot phai de dan' } else { 'HASH MISMATCH - DUNG LAI' }
```

   - Thấy `COPIED A3` thì **chuột phải thêm lần nữa** để dán khối A3, rồi bấm Enter đến khi hiện `H.0 OK`.
   - Khi máy hỏi `New password for wr-publisher`, tự gõ mật khẩu mới và tự lưu lại.
   - Chờ đến khi hiện `A3 ALL OK: …`, khoảng 30–40 phút.
5. **A4. Vẫn trong cửa sổ đó, đừng đóng.** Chép lệnh dưới, dán, rồi Enter. Thấy `COPIED A4` thì chuột phải để dán khối A4, rồi Enter.
   - Lần này máy không hỏi lại mật khẩu, vì dùng lại mật khẩu đã gõ ở 2.1.
   - Chờ đến khi hiện `A4 ADMIN PART DONE`, khoảng 10–20 phút.

```powershell
$p=(Get-FileHash E:\Downloads\wr-studio\docs\wr-01\a5-r1\NATIVE_BOUNDARY_PROPOSAL_R1.md -Algorithm SHA256).Hash.ToLower(); $b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\cp-a\A4_ONE_PASTE.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "proposal=$p"; "a4=$h"; if ($p -eq '3ffa7dc87ffbd5dac16ff7f0f01a5d76563084bdd769f0a22e38e3520f324373' -and $h -eq '3fa4208627d1e4360e73b41a5463a3b11c7a87a0b139c236b133cb932b98910e') { Set-Clipboard -Value ([Text.Encoding]::UTF8.GetString($b)); 'COPIED A4 - chuot phai de dan' } else { 'HASH MISMATCH - DUNG LAI' }
```

6. Mong đợi các dòng sau, theo thứ tự: `H.0 OK`, `A4.0 OK`, `A4.1 OK deployed digest=6cc3bee2…`, `P.1 PASS`, `A4 ADMIN PART DONE`. **Chụp màn hình**, đóng cửa sổ, mở lại app Claude và gửi ảnh. Phần probe phía agent tôi tự chạy, không cần quyền Administrator.
7. **Có chữ đỏ:** khối đã tự dừng ở lỗi đầu tiên. Đừng dán lại. Chụp màn hình gửi tôi.
   - Riêng `P.1 FAIL: …` thì không phải lỗi hệ thống: đó là kết quả probe. Cứ gửi tôi nguyên dòng đó, tôi sẽ phân tích.

Phần dưới đây là cách dán từng khối, để tham khảo và khôi phục.

Nguồn lệnh duy nhất là proposal **R1.4**: `E:\Downloads\wr-studio\docs\wr-01\a5-r1\NATIVE_BOUNDARY_PROPOSAL_R1.md`.
- SHA-256: `3ffa7dc87ffbd5dac16ff7f0f01a5d76563084bdd769f0a22e38e3520f324373`.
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
  - dòng 1 là `3ffa7dc87ffbd5dac16ff7f0f01a5d76563084bdd769f0a22e38e3520f324373`;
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
