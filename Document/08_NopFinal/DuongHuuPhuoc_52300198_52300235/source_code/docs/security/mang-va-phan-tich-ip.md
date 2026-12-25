# Bảo mật mạng: phân vùng, lớp biên, giám sát và phân tích IP

Hệ thống có hai môi trường: Docker Compose để phát triển và kiểm thử, AWS để chạy thật. Phân vùng mạng và các luật IP có ở cả
hai; tường lửa, HTTPS và giám sát chỉ có ở AWS.

## 1. Phân vùng mạng

```mermaid
flowchart LR
    I((Internet)) -->|HTTPS| C[Cloudflare]
    C -->|HTTPS, chỉ IP Cloudflare| W[AWS WAF + ALB]
    subgraph app["Tầng ứng dụng 10.0.11-12.0/24, không có IP công khai"]
        F[Frontend :3000]
        B[Backend :4000]
        A[AI :8000]
        R[(Redis :6379)]
    end
    subgraph data["Tầng dữ liệu 10.0.1-2.0/24, không có tuyến Internet"]
        M[(MySQL :3306)]
    end
    app -->|chiều ra| N[NAT Gateway] --> I
    W --> F
    W -->|/api/v1| B
    F -->|SSR| B
    B --> A
    B --> R
    B --> M
```

VPC chia ba tầng trên hai vùng sẵn sàng (`infra/terraform/vpc.tf`):

| Tầng | Subnet | Chứa gì | Tuyến mặc định |
| --- | --- | --- | --- |
| Công khai | `10.0.101.0/24`, `10.0.102.0/24` | ALB, NAT Gateway | Internet Gateway |
| Ứng dụng | `10.0.11.0/24`, `10.0.12.0/24` | các task ECS | NAT Gateway (chỉ chiều ra) |
| Dữ liệu | `10.0.1.0/24`, `10.0.2.0/24` | MySQL | không có |

Ba lớp độc lập cùng bảo vệ MySQL: không có tuyến Internet, network ACL chỉ nhận cổng 3306 từ tầng ứng dụng, security group
chỉ nhận từ backend. S3 đi qua gateway endpoint nên ảnh và lớp image không tính dung lượng qua NAT. Chỉ có một NAT Gateway để
giảm chi phí: vùng chứa NAT hỏng thì backend tạm thời không gọi được SePay, email và Gemini, web vẫn chạy.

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
- Không task nào có IP công khai; cả ba dịch vụ ra Internet bằng đúng một địa chỉ là IP của NAT Gateway.
- Khi chuyển từ mạng cũ sang ba tầng, web lỗi kết nối chập chờn khoảng 9 phút, do ALB thay các nút ở subnet cũ.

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

### 3.6. Dấu hiệu yếu phải được củng cố bằng tiền (18/12/2026)

Tài khoản ảo dựng ra để đẩy tiến độ phải nắm phần lớn số tiền cam kết, còn người nhà chung Wi-Fi, bạn cùng phòng
ký túc xá hay bạn bè mới đăng ký lúc ra mắt thường chỉ góp phần nhỏ. Backend gửi thêm ba đặc trưng tỷ trọng tiền
(`backers_shared_ip_owner_amount_share`, `backers_shared_ip_group_amount_share`, `new_account_amount_share`) và
luật đổi như sau (khớp giữa `fraud_detector.py` và `integrityRules`):

| Luật | Khi nhóm nghi vấn nắm ít tiền | Ngưỡng |
| --- | --- | --- |
| Chung IP với chủ dự án, **1 người** | 0,5 → 0,2 | người đó góp dưới 25% tổng tiền |
| Nhóm chung IP (≥ 3 người) | tối đa 0,6 → 0,2 | nhóm góp dưới 50% |
| Phần lớn là tài khoản mới / chưa ủng hộ dự án khác | → 0,2 | tài khoản mới góp dưới 50% |
| Mẫu "tài khoản mới chỉ ủng hộ dự án này" | 0,8 → 0,6 (luôn), → 0,2 khi ít tiền | tài khoản mới góp dưới 50% |

0,2 nằm dưới ngưỡng nêu lý do (0,3) và chỉ lên mức Vừa khi mô hình giao dịch rất đáng ngờ
(0,75 × 0,2 + 0,25 × m ≥ 0,35 ⇔ m ≥ 0,8). Từ 2 người chung IP với chủ dự án, cùng ngân hàng, cùng thiết bị và tài
khoản tạo sẵn là liên kết cứng nên không đổi. Thiếu đặc trưng tiền (cảnh báo cũ) thì luật giữ điểm cũ.

Kiểm bằng `ai-service/scripts/simulate_pledge_fraud.py` (dữ liệu **mô phỏng** theo giả định của nhóm, 600 chiến
dịch mỗi kịch bản; số liệu ở `ai-service/models/pledge_simulation_metrics.json`):

| Kịch bản | ≥ Vừa (luật 14/12) | ≥ Vừa (18/12) | Cao (14/12) | Cao (18/12) |
| --- | --- | --- | --- | --- |
| Ra mắt kéo người quen (bình thường) | 57,7% | 25,8% | 10,0% | 0,0% |
| Dự án sinh viên, chung IP ký túc xá (bình thường) | 100% | 21,2% | 6,5% | 6,5% |
| Vòng tài khoản clone | 99,2% | 98,0% | 94,5% | 91,3% |
| Thổi phồng rồi bỏ không trả | 99,0% | 98,3% | 94,3% | 92,0% |
| Chủ dự án tự cam kết bằng tài khoản phụ | 100% | 93,8% | 50,8% | 50,8% |
| Một laptop nhiều Gmail tạo sẵn | 100% | 100% | 100% | 100% |
| Clone góp tiền nhỏ (thêm sau khi đã chọn ngưỡng) | 6,7% | 4,7% | 0,7% | 0,0% |

Báo nhầm từ mức Vừa trên ba kịch bản bình thường giảm từ 52,6% xuống 15,7%. Cái giá: tài khoản phụ của chủ dự án
góp rất ít tiền (6% ca tự cam kết) và clone chỉ thổi số người ủng hộ không còn tới mức Vừa; luật cũ cũng gần như
không bắt được kiểu sau. Phần ký túc xá còn mức Cao là do trùng IP + trùng chuỗi trình duyệt trong 1 giờ; ngoài
thực tế phần lớn đã bị loại nhờ nhận diện IP dùng chung (mục 3.3), mô phỏng không dựng phần này.

### 3.7. Mô hình nhóm tài khoản ảo (18/12/2026)

Luật bắt từng dấu hiệu vượt ngưỡng nên nhóm clone né từng ngưỡng (mỗi tài khoản một IP di động, quá 7 ngày tuổi,
cam kết rải 2–6 ngày, có 1 lần ủng hộ nhỏ ở dự án khác) lọt hoàn toàn. Mô hình `2026.12-sim.1`
(`ai-service/app/services/backer_ring.py`) nhìn 19 đặc trưng cùng lúc: các đặc trưng luật ở trên và 7 đặc trưng
`ring_*` do backend tính thêm (tỷ lệ người có tối đa 1 dự án khác, phần tiền của họ, độ dồn cam kết theo 24 giờ /
7 ngày, phần tiền của người góp nhiều nhất, độ lệch trung bình – trung vị số tiền).

- Học trên dữ liệu **mô phỏng** gồm ba kiểu bình thường và ba kiểu gian lận luật đã bắt được. Ngưỡng chọn trên
  tập kiểm định: phân vị 0,97 của chiến dịch bình thường.
- Gắn cờ thì điểm được nâng lên tối thiểu 0,35 (Vừa), lý do `ML_BACKER_RING`; **không bao giờ tự lên Cao**,
  không tự xử lý. Không đưa vào phần 25% của mô hình giao dịch.
- Không dùng đặc trưng phụ thuộc mặt bằng của nền tảng: tuổi tài khoản tuyệt đối (trên kịch bản "nền tảng mới
  mở" bản có tuổi gắn cờ nhầm 10,5%) và mức tiền tuyệt đối. Bản đầu có trung vị số tiền cam kết: trong mô phỏng
  clone góp nhiều hơn người thật nên mô hình bắt 65% clone né luật, nhưng khi chạy trên dữ liệu mẫu của Góp Mầm
  (mỗi cam kết vài triệu đồng, không có IP) thì gắn cờ 66/68 dự án bình thường. Bỏ đặc trưng này thì dữ liệu mẫu
  chỉ còn 2 dự án bị gắn cờ, đúng hai kịch bản gian lận cố ý (Bếp cơm 0 đồng, Thay mái lớp học); đổi lại tỷ lệ bắt
  clone né luật giảm còn khoảng 14%. Test `test_backer_ring_model_ignores_how_much_each_pledge_is` giữ điều này.

Cả bộ chấm (luật 18/12 + mô hình) trên tập kiểm tra mô phỏng chưa từng thấy:

| Kịch bản | ≥ Vừa, chỉ luật | ≥ Vừa, luật + mô hình | Cao |
| --- | --- | --- | --- |
| Clone né luật (chưa thấy lúc huấn luyện) | 0,2% | 14,2% | 0% |
| Một laptop nhiều Gmail (chưa thấy) | 100% | 100% | 100% |
| Chủ dự án tự cam kết | 93,8% | 100% | 50,8% |
| Clone góp tiền nhỏ (chưa thấy) | 4,7% | 5,0% | 0% |
| Bình thường trên nền tảng mới mở (chưa thấy) | — | 2,3% | 0% |
| Ba kiểu bình thường (báo nhầm) | 15,7% | 16,7% | — |

Mô hình chỉ thêm được phần nhỏ: tín hiệu bền (không phụ thuộc mức tiền) của clone né luật yếu, ROC-AUC 0,77; clone
góp tiền nhỏ gần như giống người thật trên mọi đặc trưng đang có (ROC-AUC 0,43). Bài học chính là phải thử mô hình
học từ mô phỏng trên dữ liệu khác phân phối trước khi bật. Số liệu chỉ đúng dưới giả định mô phỏng; chạy lại
`scripts/train_backer_ring_model.py` rồi `scripts/simulate_pledge_fraud.py` để tái lập.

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

## 6. Phát hiện và chặn tấn công

Mã: `backend/src/modules/network-security/` (luật ở `detection.ts`), `infra/terraform/{flow_logs,waf}.tf`. Quản trị viên xem ở
Cảnh báo rủi ro → An ninh mạng.

Mỗi 2 phút một job đọc lại 15 phút nhật ký gần nhất từ ba nguồn. VPC Flow Logs thấy tầng mạng nhưng sau Cloudflare không thấy
IP người dùng; nhật ký WAF và nhật ký đăng nhập thấy IP người dùng thật, nên phải dùng cả ba.

| Cảnh báo | Nguồn | Điều kiện trong 15 phút | Mức |
| --- | --- | --- | --- |
| Quét cổng | Flow Logs | một IP ngoài thử từ 15 cổng | Thấp |
| Kết nối trái phép nội bộ | Flow Logs | một máy nội bộ thử từ 2 đích bị cấm, hoặc từ 5 gói SYN | Cao |
| Dò mật khẩu | đăng nhập | từ 10 lần sai; từ 15 lần trên 5 tài khoản | Vừa; Cao |
| Tấn công web | WAF | từ 5 yêu cầu bị chặn; từ 20 | Vừa; Cao |
| Gửi dồn dập | WAF | vượt 2.000 yêu cầu/phút; từ 500 yêu cầu bị chặn | Vừa; Cao |

Hệ thống **không tự chặn**. Quản trị viên chọn thời hạn 1 giờ, 24 giờ hoặc 7 ngày, nhập lý do và mã OTP; backend ghi bảng
`network_blocks` rồi cập nhật IP set của WAF. Bảng là nguồn chuẩn, job đồng bộ lại mỗi lượt nên hết hạn thì tự gỡ. Không chặn
được IP mà quản trị viên đang dùng hoặc đã đăng nhập trong 7 ngày; màn hình báo số tài khoản thật cùng dùng IP đó. Đường nhận
IPN của SePay không bị ảnh hưởng bởi lệnh chặn. Backend chỉ có quyền đọc hai nhật ký và sửa hai IP set.

### 6.1. Diễn tập trên AWS (16/12/2026)

Chạy bằng `infra/scripts/attack-drill.mjs`, chỉ nhắm vào hệ thống này:

| Kịch bản | Kết quả | Lần 1 | Lần 2 |
| --- | --- | --- | --- |
| 25 yêu cầu SQL injection | Tấn công web, Cao | 18 giây | 52 giây |
| Quét 60 cổng vào ALB | Quét cổng, Thấp; 60/60 cổng bị chặn | 190 giây | 86 giây |
| Giả frontend bị chiếm, thử MySQL, Redis, SSH | Kết nối trái phép, Cao; 3/3 bị chặn | 137 giây | 53 giây |
| 20 lần đăng nhập sai trong 4 phút | Dò mật khẩu, Cao | 134 giây | 168 giây |
| 7.137 và 7.034 yêu cầu trong 75 giây | Gửi dồn dập, Cao; chặn 3.875 và 3.576 | 80 giây | 99 giây |
| Truy cập thường: 60 lượt, 3 lần gõ sai mật khẩu | không cảnh báo | – | – |

Thêm một địa chỉ vào IP set có hiệu lực ổn định sau khoảng 15 giây (thử bằng quyền của task backend, chưa thử qua giao diện và
OTP trên AWS; luồng đó đã thử ở local). Nhật ký tới chậm: WAF trung vị 12 giây, Flow Logs trung vị 47 giây và tối đa
100 giây. Thời gian trong bảng tính từ lúc bắt đầu kịch bản tới lúc tạo cảnh báo. Trong lúc thử, hệ thống còn phát hiện các lượt quét
cổng thật từ Internet (mức Thấp). Mỗi kịch bản chạy hai lần, nên kết quả cho biết luật hoạt động đúng, chưa phải tỷ lệ phát hiện. Chưa dùng mô hình
học máy vì chưa có đủ nhật ký tấn công thật để huấn luyện và so sánh.

## 7. Hiệu năng và chịu lỗi

Đo bằng `infra/scripts/load-test.mjs` từ một máy ở Việt Nam qua Cloudflare, mỗi người dùng ảo nghỉ 0,5–1,5 giây giữa hai yêu
cầu; số liệu gốc ở `docs/testing/network/`.

| Người dùng ảo | Mạng cũ: p50 / p95 / lỗi | Ba tầng: p50 / p95 / lỗi |
| --- | --- | --- |
| 25 | 168 ms / 0,94 s / 0% | 137 ms / 0,86 s / 0% |
| 50 | 307 ms / 2,61 s / 0% | 295 ms / 2,79 s / 0% |
| 100 | 545 ms / 8,00 s / 0,05% | 449 ms / 7,53 s / 0,05% |
| 200 | 642 ms / 14,96 s / 9,9% | 566 ms / 15,23 s / 11,9% |

- Thêm hai tầng mạng không làm chậm thấy được; chênh lệch nằm trong dao động giữa hai lần đo.
- Điểm nghẽn là CPU của frontend (0,25 vCPU, lên 100% khi dựng trang chủ), không phải mạng: API vẫn có p95 khoảng 20 ms ở ALB.
- **Tự co giãn:** với 60 người dùng liên tục, frontend tăng từ 2 lên 4 task sau khoảng 6 phút, CPU từ khoảng 90% còn 52%.
- **Mất một task:** tắt lần lượt một task backend và một task frontend khi có 25 người dùng, lần 1 không lỗi (6.257 yêu cầu), lần 2 lỗi 1/4.384 (một 502), đủ lại 2 task
  trong khoảng một phút. ECS tắt có trình tự, nên chưa đại diện cho việc hỏng đột ngột cả một vùng.
- **Thuật toán chia tải** (50 người dùng, 2 lượt xen kẽ): p95 của round robin 4,34 và 4,47 giây, của least outstanding requests
  3,74 và 4,11 giây. Hệ thống dùng cách thứ hai.

## 8. Giới hạn

- Docker Desktop (Windows/macOS) che IP thật nên luật IP không kích hoạt ở máy phát triển; dùng dữ liệu mẫu hoặc bản AWS.
- Ngưỡng (4 người, 50%, 2 giờ, 5 tài khoản ngoài) đặt theo kinh nghiệm, chưa hiệu chỉnh trên dữ liệu thật.
- Kẻ gian dùng proxy dân cư ở nhiều dải mạng, hoặc 4G MobiFone, sẽ lọt luật IP; khi đó còn các luật hành vi và ngân hàng.
- Tường lửa dựa trên mẫu (signature): chặn tấn công phổ biến, không thay được việc kiểm tra dữ liệu ở backend.
- WAF đếm theo cửa sổ thời gian nên phản ứng chậm vài chục giây, và đếm theo IP nên không chống được DDoS phân tán; việc đó dựa
  vào Cloudflare ở phía trước.
- Các bộ luật quét 8 KB đầu của thân yêu cầu; phần sau dựa vào kiểm tra ở backend.
- Người dùng trên cùng một wifi (vd. hội trường) chung ngưỡng 2.000 yêu cầu/phút; tăng `waf_rate_limit` nếu cần.
