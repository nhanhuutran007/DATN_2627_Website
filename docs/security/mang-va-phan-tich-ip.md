# Bảo mật mạng: phân vùng, lớp biên, giám sát và phân tích IP

Hệ thống có hai môi trường: Docker Compose để phát triển và kiểm thử, AWS để chạy thật. Phân vùng mạng và các luật IP có ở cả
hai; tường lửa, HTTPS và giám sát chỉ có ở AWS.

## 1. Phân vùng mạng

```mermaid
flowchart LR
    I((Internet)) -->|HTTPS| C[Cloudflare]
    C -->|HTTPS, chỉ IP Cloudflare| W[AWS WAF + ALB]
    subgraph vpc["VPC, mỗi dịch vụ một security group"]
        F[Frontend :3000]
        B[Backend :4000]
        A[AI :8000]
        R[(Redis :6379)]
        M[(MySQL :3306)]
    end
    W --> F
    W -->|/api/v1| B
    F -->|SSR| B
    B --> A
    B --> R
    B --> M
```

### Kết quả đo trên AWS (16/12/2026)

Chạy một task tạm trong từng security group rồi thử mở kết nối TCP (✔ mở được, ✘ bị chặn):

| Từ \ Đến | Backend | AI | Redis | MySQL | Internet :443 | Internet :80 |
| --- | --- | --- | --- | --- | --- | --- |
| Frontend | ✔ | ✘ | ✘ | ✘ | ✔ | ✘ |
| Backend | – | ✔ | ✔ | ✔ | ✔ | ✔ |
| AI | ✘ | – | ✘ | ✘ | ✔ | ✘ |

- Chiếm được frontend hay dịch vụ AI cũng không chạm được cơ sở dữ liệu. Cổng 443 chiều ra cần để kéo image và ghi log.
- Backend gọi được mọi dịch vụ nên là điểm cần bảo vệ nhất.
- MySQL không có quy tắc chiều ra và không có địa chỉ công khai.

Docker Compose mô phỏng cách chia này bằng các mạng `edge`, `app`, `data` (`infra/compose.yaml`), chỉ Nginx mở cổng. Kiểm tra:
`node infra/scripts/verify-network.mjs`.

## 2. Chống giả mạo `X-Forwarded-For`

Header `X-Forwarded-For` do bên gửi tự ghi, nên chỉ được tin khi gói tin đến từ proxy đã biết; nếu không, người dùng né được
giới hạn tần suất và luật chung IP, hoặc giả IP của người khác.

- **AWS:** backend đọc IP ở vị trí thứ hai tính từ phải (`TRUST_PROXY_HOPS=2`), là giá trị do Cloudflare ghi. Cách này chỉ an
  toàn khi không ai bỏ qua Cloudflare, nên ALB chỉ nhận kết nối từ dải IP của Cloudflare. Đo được: kết nối thẳng vào ALB bị
  hết giờ.
- Không khai báo cả dải Cloudflare làm proxy tin cậy theo CIDR: người dùng WARP có IP nằm trong chính dải đó nên sẽ giả được.
- **Docker Compose:** `TRUSTED_PROXIES` là IP cố định của Nginx (`172.28.10.10`). Gọi thẳng backend kèm IP giả vẫn bị chặn từ
  yêu cầu thứ 11 (giới hạn 10/phút); trước đây lọt 14/14.

## 3. Phân tích IP để phát hiện tài khoản clone

Mã: `backend/src/common/network/` (địa chỉ, tra cứu), `pledge-integrity.service.ts` (đặc trưng, luật),
`ai-service/app/services/fraud_detector.py` (luật phía AI).

### 3.1. Chuẩn hóa địa chỉ

| | IPv4 | IPv6 |
| --- | --- | --- |
| Cùng điểm truy cập | cùng địa chỉ (cả nhà sau NAT44) | cùng tiền tố **/64** (một LAN; 64 bit cuối tự đổi, RFC 8981) |
| Cùng dải mạng | cùng /24 | cùng /48 (RFC 6177) |

Bỏ qua IP không định tuyến công khai: RFC 1918, loopback, link-local, ULA, multicast và `100.64.0.0/10` (RFC 6598).

### 3.2. Luật

| Luật | Điều kiện | Điểm |
| --- | --- | --- |
| Đổi IP trong cùng dải mạng (mới) | ≥ 4 người và ≥ 50% người cam kết, từ 2 IP trở lên, có ≥ 5 người cam kết | 0,6 × tỷ lệ |
| Truy cập từ trung tâm dữ liệu/VPN (mới) | ≥ 50% người cam kết **chỉ** dùng IP loại này, có ≥ 5 người cam kết | 0,6 × tỷ lệ |
| Đổi quốc gia IP (trước đây chưa có dữ liệu) | chủ dự án đổi quốc gia trong vòng 2 giờ, 30 ngày gần nhất, bỏ qua IP trung tâm dữ liệu | số lần / 3, trên 2 lần = 1 |

Hai luật mới tối đa 0,6 nên đứng một mình chỉ tới mức Vừa, không chặn giải ngân.

### 3.3. Giảm báo nhầm do CGNAT và wifi dùng chung

Nhiều thuê bao 4G ra Internet chung một IPv4. Không thể nhận ra chỉ bằng ASN: Viettel (AS7552) và VNPT (AS45899)
dùng chung ASN cho cả cáp quang lẫn di động. Vì vậy một IPv4 được coi là dùng chung khi:

- nhà mạng là mạng di động theo tên (vd. MobiFone, AS131429); hoặc
- có ít nhất 5 tài khoản khác, tạo từ 30 ngày trước, chưa từng ủng hộ dự án nào của chủ dự án này, cũng dùng IP đó,
  và số này không ít hơn số người trong cuộc.

IP dùng chung không tính vào các luật chung IP, dải mạng, đăng nhập luân phiên trên một thiết bị và tài khoản tạo sẵn,
chỉ hiện làm bối cảnh cho quản trị viên.

### 3.4. Nguồn dữ liệu và quyền riêng tư

Quốc gia và ASN tra ngoại tuyến từ DB-IP Lite (CC BY 4.0, cập nhật hằng tháng): IP người dùng không gửi cho bên
thứ ba. Image backend tải sẵn lúc build (`backend/scripts/download-geoip.mjs`). Thiếu file thì hai luật quốc gia và trung tâm dữ liệu tự tắt.

### 3.5. Kiểm chứng

`npm run seed:risk-test` rồi quét (15/12/2026):

| Kịch bản | Kết quả |
| --- | --- |
| 6 người đổi IP trong cùng /24 | Vừa, 0,60 |
| 6 người chỉ dùng IP DigitalOcean | Vừa, 0,60 |
| Chủ dự án VN → Mỹ → VN trong 1 giờ | Vừa, 0,67 |
| Chủ dự án và 4 người chung wifi ký túc xá (8 người khác cũng dùng) | Không cảnh báo (luật cũ: Cao, 1,0) |
| 8 tài khoản clone, 3 chung IP chủ dự án, 5 chung IP khác | Vẫn Cao, 1,0 |

Đây là kịch bản dựng sẵn để kiểm tra luật chạy đúng, không phải tỷ lệ phát hiện trên dữ liệu thật.

## 4. Phòng thủ ở lớp biên (AWS)

Cấu hình ở `infra/terraform/waf.tf`, gắn vào ALB.

| Lớp | Cấu hình | Chống |
| --- | --- | --- |
| TLS | ALB chỉ nhận TLS 1.2/1.3; trên Cloudflare đặt Minimum TLS Version = 1.2 | nghe lén, sửa gói tin |
| Giới hạn yêu cầu | mỗi IP trong 60 giây: 2.000 yêu cầu, riêng `/api/v1/auth/` 100 | dò mật khẩu, spam, DoS từ một nguồn |
| Bộ luật Common | quét URL, header, thân yêu cầu | XSS, đọc file, công cụ dò quét |
| Bộ luật Known Bad Inputs | | Log4Shell và mẫu khai thác đã biết |
| Bộ luật SQLi | | SQL injection |

Hai tầng giới hạn tần suất bổ sung nhau: WAF chặn lưu lượng thô trước khi tốn tài nguyên backend, backend giới hạn chặt theo
từng chức năng (vd. 5 lần đăng nhập/phút).

### 4.1. Những điểm phải tinh chỉnh

- **Đếm theo IP thật.** Sau Cloudflare, WAF thấy IP của Cloudflare, nên phải đếm theo header `CF-Connecting-IP`.
- **Ngoại lệ hẹp.** Câu chuyện dự án, bài cập nhật (HTML, đã lọc bằng `sanitize-html`) và mật khẩu chỉ bỏ luật XSS/SQLi quét
  thân. IPN của SePay và file tải lên không qua các bộ luật: IPN xác thực bằng khóa riêng, file do backend kiểm tra.
- **Không ghi dữ liệu nhạy cảm.** Nhật ký chỉ giữ yêu cầu bị chặn hoặc bị ghi nhận, che token, khóa và tham số URL; không chứa
  thân yêu cầu.
- **Nghi chặn nhầm:** đặt `waf_block = false` để chỉ ghi nhận.

### 4.2. Kết quả đo (16/12/2026, nối thẳng vào ALB trước khi trỏ tên miền)

| Phép thử | Kết quả |
| --- | --- |
| TLS 1.3, 1.2 / TLS 1.1, 1.0 | chấp nhận / từ chối |
| 7 yêu cầu tấn công mẫu (SQLi, XSS, đọc file, Log4Shell, dò quét) | chặn 7/7 |
| 139 đoạn văn bản hợp lệ từ dữ liệu mẫu, mỗi đoạn gửi tới 2 API | chặn nhầm 0/278 |
| Một IP gửi dồn dập 90 giây (11.950 yêu cầu) | bắt đầu chặn sau 28 giây, chặn 8.042, lỗi 5xx: 0 |
| IP khác truy cập ngay sau đó | bình thường |

Chạy lại: `node infra/scripts/verify-aws.mjs https://gopmam.com --flood`. Bảy mẫu tấn công là trường hợp điển hình, không phải
tỷ lệ chặn trong thực tế.

## 5. Giám sát (AWS)

Cấu hình ở `infra/terraform/monitoring.tf`. Mở bảng điều khiển: `terraform output dashboard_url`.

| Nguồn | Đo gì |
| --- | --- |
| ALB | số yêu cầu, lỗi 4xx/5xx, thời gian phản hồi p95, kết nối, số task khỏe |
| AWS WAF | số yêu cầu cho qua và bị chặn, theo từng luật |
| ECS, RDS | CPU các dịch vụ, CPU và số kết nối của MySQL |

Bảy cảnh báo: ALB không chuyển được yêu cầu, backend trả 5xx nhiều, API chậm, task backend hoặc frontend không khỏe, CPU MySQL
cao, tường lửa chặn nhiều. Khi thử dồn yêu cầu, cảnh báo `gopmam-waf-blocked` đã bật đúng. Đặt `alarm_email` để nhận qua email.

## 6. Giới hạn

- Docker Desktop (Windows/macOS) che IP thật nên luật IP không kích hoạt ở máy phát triển; dùng dữ liệu mẫu hoặc bản AWS.
- Ngưỡng (4 người, 50%, 2 giờ, 5 tài khoản ngoài) đặt theo kinh nghiệm, chưa hiệu chỉnh trên dữ liệu thật.
- Kẻ gian dùng proxy dân cư ở nhiều dải mạng, hoặc 4G MobiFone, sẽ lọt luật IP; khi đó còn các luật hành vi và ngân hàng.
- Tường lửa dựa trên mẫu (signature): chặn tấn công phổ biến, không thay được việc kiểm tra dữ liệu ở backend.
- WAF đếm theo cửa sổ thời gian nên phản ứng chậm vài chục giây, và đếm theo IP nên không chống được DDoS phân tán; việc đó dựa
  vào Cloudflare ở phía trước.
- Các bộ luật quét 8 KB đầu của thân yêu cầu; phần sau dựa vào kiểm tra ở backend.
- Người dùng trên cùng một wifi (vd. hội trường) chung ngưỡng 2.000 yêu cầu/phút; tăng `waf_rate_limit` nếu cần.
