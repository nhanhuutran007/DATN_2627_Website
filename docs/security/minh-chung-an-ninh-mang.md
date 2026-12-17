# Minh chứng an ninh mạng (dùng khi trình bày)

Mỗi dòng trả lời một câu: hệ thống bảo vệ gì, bằng chứng ở đâu, và chạy lại thế nào. Thiết kế chi tiết và giải thích:
[mang-va-phan-tich-ip.md](mang-va-phan-tich-ip.md).

## 1. Bảng minh chứng

| # | Khẳng định | Kết quả đo | Xem mã / cấu hình | Chạy lại |
| --- | --- | --- | --- | --- |
| 1 | Từ ngoài chỉ thấy một cổng | Docker: 8080 mở, 6 cổng còn lại đóng | `infra/compose.yaml` | A |
| 2 | Chiếm được frontend hay AI cũng không tới được MySQL | Docker và AWS: đều bị chặn; chỉ backend kết nối được | `infra/terraform/security_groups.tf`, `vpc.tf` | A |
| 3 | Giả `X-Forwarded-For` không né được giới hạn | 12 IP giả, bị chặn từ yêu cầu thứ 11 (429) | `TRUSTED_PROXIES` ở backend | A |
| 4 | Dò mật khẩu bị phát hiện | Local: 16 lần sai, cảnh báo sau 2 phút 23 giây, lên mức Cao ở lượt quét kế tiếp. AWS: 134 và 168 giây | `network-security/detection.ts` | B |
| 5 | Tường lửa chặn tấn công web, không chặn nhầm | AWS: chặn 7/7 mẫu, chặn nhầm 0/278 | `infra/terraform/waf.tf` | C |
| 6 | Gửi dồn dập bị chặn | AWS: 11.950 yêu cầu, chặn 8.042, không lỗi 5xx | `infra/terraform/waf.tf` | C |
| 7 | Phát hiện đủ 5 kiểu tấn công | AWS: 5/5 trong cả hai lượt; truy cập thường không báo nhầm | `network-security/`, `flow_logs.tf` | C |
| 8 | Chỉ nhận TLS 1.2 và 1.3 | AWS: TLS 1.0, 1.1 bị từ chối | `infra/terraform/` (ALB), Cloudflare | C |
| 9 | Chặn IP cần người quyết định | Chọn thời hạn, nhập lý do và OTP; lưu nhật ký thao tác | `network-security.service.ts` | giao diện |

Bản ghi: [Docker 17/12/2026](../testing/network/dien-tap-local-20261217.txt), [số liệu tải AWS](../testing/network/). Báo cáo:
mục "Kiểm chứng lớp mạng trên AWS" ở Chương 4 (biểu đồ CloudWatch, ảnh cảnh báo). Nhật ký gốc trên AWS đã bị xóa cùng hạ tầng
ngày 17/12/2026, nên các dòng AWS chỉ còn số liệu ghi lại, biểu đồ và script để chạy lại.

## 2. Chạy lại

**A. Phân vùng mạng** (khoảng 10 giây, không cần AWS)

```powershell
node infra/scripts/verify-network.mjs
```

**B. Dò mật khẩu, phát hiện trực tiếp** (khoảng 4–6 phút, không cần AWS)

```powershell
node infra/scripts/demo-attack-local.mjs
```

Script dựng một máy tấn công ở mạng "Internet giả lập" 203.0.113.0/24 và gửi yêu cầu đăng nhập thật qua Nginx. Cảnh báo do hệ thống
tự tạo; script không ghi gì vào cơ sở dữ liệu. Mở `/admin/rui-ro?tab=an-ninh-mang`, bấm **Minh chứng** để xem nguồn nhật ký, điều
kiện báo và số sự kiện. Nên chạy trước khi tới phần này vì phải chờ; mỗi lượt dùng một IP khác nên chạy lại được.

**C. Trên AWS** (phải bật hạ tầng)

```powershell
node infra/scripts/verify-aws.mjs https://gopmam.com --flood
node infra/scripts/attack-drill.mjs web https://gopmam.com
```

Khi bật AWS để bảo vệ, chụp và lưu ngay: biểu đồ WAF trên CloudWatch, một dòng nhật ký WAF có `action: BLOCK`, một dòng Flow Logs
có `REJECT`, tab An ninh mạng có đủ 5 loại cảnh báo, và IP set sau khi chặn qua giao diện (luồng này chưa thử trên AWS).

## 3. Câu hỏi dễ gặp

**Làm sao biết đây không phải dữ liệu dựng sẵn?** Chạy B tại chỗ. Đối chiếu IP script in ra với IP trên giao diện và với bảng
`audit_logs`.

**Sao không dùng IDS như Snort hay Suricata?** Container chạy trên Fargate nên không đặt được bộ bắt gói trên máy chủ. Flow Logs cho
biết kết nối bị từ chối, còn nội dung HTTP do WAF kiểm tra.

**Sao không dùng học máy để phát hiện tấn công mạng?** Chưa có nhật ký tấn công thật có nhãn để huấn luyện và so sánh. Luật có
ngưỡng giải thích được từng cảnh báo.

**Ngưỡng 10 lần sai lấy ở đâu?** Giới hạn đăng nhập là 5 lần/phút/IP, nên 10 lần sai nghĩa là thử liên tục ít nhất hai phút. Ngưỡng
đặt theo lập luận này, chưa hiệu chỉnh trên dữ liệu thật.

**Sao không tự chặn?** Nhiều người có thể chung một IP (ký túc xá, 4G), nên chặn tự động dễ chặn nhầm người thật. Màn hình báo số
tài khoản thật đang dùng IP đó trước khi chặn.

**Có chống được DDoS không?** Một nguồn thì có (dòng 6). Nhiều nguồn cùng lúc thì dựa vào Cloudflare; nhóm chưa kiểm thử trường hợp này.

**Phát hiện 5/5 có phải tỷ lệ 100% không?** Không. Mỗi kịch bản chạy hai lần để xác nhận luật hoạt động đúng, chưa phải tỷ lệ phát
hiện thực tế.
