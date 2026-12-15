# Bảo mật mạng: phân vùng, lớp biên, giám sát và phân tích IP

## 1. Phân vùng mạng

Chỉ Nginx nhận kết nối từ ngoài. Các vùng là mạng bridge riêng của Docker (`infra/compose.yaml`).

```mermaid
flowchart LR
    I((Internet)) -->|HTTPS 8443 / HTTP 8080| N
    subgraph edge["Vùng biên – edge 172.28.10.0/24"]
        N[Nginx + ModSecurity<br/>172.28.10.10]
        F[Frontend :3000]
        B[Backend :4000]
    end
    subgraph app["Vùng ứng dụng – app (internal)"]
        A[AI service :8000]
    end
    subgraph data["Vùng dữ liệu – data (internal)"]
        M[(MySQL :3306)]
        R[(Redis :6379)]
    end
    subgraph mgmt["Vùng quản trị – mgmt (127.0.0.1)"]
        P[phpMyAdmin]
    end
    N --> F
    N --> B
    F -->|SSR| B
    B --> A
    B --> M
    B --> R
    P --> M
```

Ma trận truy cập (✔ cho phép, ✘ chặn):

| Từ \ Đến | Nginx | Frontend | Backend | AI | MySQL | Redis | Internet |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Internet | ✔ | ✘ | ✘ | ✘ | ✘ | ✘ | – |
| Nginx, Frontend | ✔ | ✔ | ✔ | ✘ | ✘ | ✘ | ✔ |
| Backend | ✔ | ✔ | – | ✔ | ✔ | ✔ | ✔ (SMTP, SePay, Google) |
| AI | ✘ | ✘ | ✔ | – | ✘ | ✘ | ✘ |
| MySQL, Redis | ✘ | ✘ | ✔ | ✘ | ✔ | ✔ | ✘ |

- `internal: true` bỏ đường ra Internet và không cho mở cổng: chiếm được dịch vụ AI cũng không gửi dữ liệu ra ngoài được.
- Backend nối cả ba vùng nên là điểm cần bảo vệ nhất; Docker không lọc theo cổng bên trong một vùng.
- Redis có mật khẩu (`REDIS_PASSWORD`). Trên AWS, security group trong `infra/terraform` đảm nhận vai trò tương tự.

## 2. Chống giả mạo `X-Forwarded-For`

Header `X-Forwarded-For` do bên gửi tự ghi, nên chỉ được tin khi gói tin đến từ proxy đã biết. Trước đây backend
tin "1 hop" bất kể là ai: gọi thẳng cổng 4000 kèm IP giả sẽ né được giới hạn tần suất, né luật chung IP, hoặc giả
IP của người khác. Nay `TRUSTED_PROXIES` chỉ rõ IP của Nginx (cố định `172.28.10.10`).

- Có proxy trước Nginx (Cloudflare Tunnel, Caddy trên máy chủ…): đặt `REAL_IP_FROM` là IP mà Nginx thấy, thường là
  gateway `172.28.10.1`. Nginx khôi phục IP người dùng rồi chuyển cho backend. Thiếu bước này mọi người dùng sẽ chung
  một IP, vừa sai luật rủi ro vừa dễ dính giới hạn tần suất.
- AWS ALB không có IP cố định nên vẫn dùng `TRUST_PROXY_HOPS`, an toàn vì security group chỉ cho ALB gọi vào.

### Kết quả đo (15/12/2026, Docker Desktop)

| Phép thử | Trước | Sau |
| --- | --- | --- |
| Cổng mở ra mọi giao diện mạng | 6 (8080, 3000, 4000, 8000, 3307, 6379) | 2, đều của Nginx (8080, 8443) |
| Gọi thẳng backend, mỗi yêu cầu một IP giả (giới hạn 10/phút) | 14/14 lọt | chặn từ yêu cầu thứ 11 |
| Qua Nginx, mỗi yêu cầu một IP giả | chặn từ yêu cầu thứ 11 | chặn từ yêu cầu thứ 11 |
| Frontend → MySQL, Redis, AI | chung một mạng | chặn |
| AI → MySQL, Internet | chung một mạng | chặn |

Số "sau" ở dòng hai đo từ container frontend và từ cổng phát triển `127.0.0.1:4000`, vì cổng 4000 không còn mở.
Chạy lại: `node infra/scripts/verify-network.mjs [địa-chỉ-máy-chủ]`.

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
thứ ba. Tải bằng `node infra/scripts/download-geoip.mjs`. Thiếu file thì hai luật quốc gia và trung tâm dữ liệu tự tắt.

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

## 4. Phòng thủ ở lớp biên

Ảnh `owasp/modsecurity-crs` (Nginx + ModSecurity v3 + OWASP CRS 4.25 LTS, không chạy bằng root). Cấu hình ở `infra/nginx/`.

| Lớp | Cấu hình | Chống |
| --- | --- | --- |
| TLS | chỉ TLS 1.2/1.3, bộ mã AEAD có forward secrecy, HTTP/2 | nghe lén, sửa gói tin |
| Ép HTTPS | `FORCE_HTTPS=on` (308), HSTS qua `HSTS_MAX_AGE` | hạ cấp về HTTP |
| Giới hạn yêu cầu | mỗi IP: trang và API 20/giây (dồn 100), đăng nhập 2/giây (dồn 20) | dò mật khẩu, spam, DoS từ một nguồn |
| Giới hạn kết nối | 100 mỗi IP, header 10 giây, thân 15 giây | giữ kết nối (slowloris) |
| Tường lửa (WAF) | CRS mức paranoia 1, ngưỡng 5 điểm | SQLi, XSS, RCE, đọc file, công cụ dò quét |

Hai tầng giới hạn tần suất bổ sung nhau: Nginx chặn lưu lượng thô theo IP trước khi tốn tài nguyên backend, backend giới
hạn chặt theo từng chức năng (vd. 5 lần đăng nhập/phút). IPv6 tính theo /64 vì một thuê bao có 2⁶⁴ địa chỉ.

### 4.1. Những điểm phải tinh chỉnh

- **Không ghi mật khẩu vào nhật ký.** Mặc định ảnh ghi cả header và thân của mọi yêu cầu lỗi 4xx, gồm mật khẩu khi đăng
  nhập sai. Cấu hình chỉ giữ phần A, H, Z và chỉ với mã 403; nhật ký truy cập bỏ phần `?…` của URL.
- **Ngoại lệ hẹp.** Trường mật khẩu bỏ qua luật CRS; câu chuyện dự án và bài cập nhật (HTML, đã lọc bằng `sanitize-html`)
  chỉ bỏ luật XSS. Hai đường tải video và khôi phục sao lưu không qua tường lửa vì vượt 12,5 MB.
- **Truy vết.** Mã trong thông báo 403 trùng mã trong nhật ký truy cập và nhật ký tường lửa:
  `docker logs <nginx> | grep <mã>`. Nghi chặn nhầm thì đặt `WAF_MODE=DetectionOnly` để chỉ ghi, không chặn.

### 4.2. Kết quả đo (16/12/2026, Docker Desktop)

| Phép thử | Kết quả |
| --- | --- |
| TLS 1.3, 1.2 / TLS 1.1, 1.0 | chấp nhận / từ chối |
| 8 yêu cầu tấn công mẫu (SQLi, XSS, đọc file, chèn lệnh, Log4Shell, sqlmap) | chặn 8/8 |
| 497 đoạn văn bản hợp lệ lấy từ dữ liệu mẫu, gửi qua API tạo dự án/bài viết | chặn nhầm 0 |
| 5 người dùng duyệt web liên tục 30 giây (210 yêu cầu) | chặn 0, p95 190 ms |
| Một máy gửi 200 yêu cầu/giây trong 20 giây (4.001 yêu cầu) | chặn 3.501 (87,5%), lỗi 5xx: 0 |

Chạy lại: `node infra/scripts/verify-edge.mjs` và `infra/scripts/load-test.js` (k6). Tám mẫu tấn công là trường hợp điển
hình, không phải tỷ lệ chặn trong thực tế.

## 5. Giám sát

```powershell
docker compose --env-file .env -f infra/compose.yaml -f infra/compose.monitoring.yaml up -d
```

Grafana: `http://127.0.0.1:3001` (tài khoản `admin`, mật khẩu `GRAFANA_PASSWORD`), chỉ nghe trên máy chủ.

```mermaid
flowchart LR
    N[Nginx] -->|syslog UDP 5531| L[nginxlog-exporter]
    N -->|stub_status 8081| X[nginx-exporter]
    K[blackbox-exporter] -->|HTTPS như người dùng| N
    B[Backend :9464] --> P
    L --> P[(Prometheus)]
    X --> P
    K --> P
    P --> G[Grafana]
```

| Nguồn | Đo gì |
| --- | --- |
| Nhật ký Nginx | yêu cầu theo mã trạng thái, độ trễ p95, băng thông, số lần tường lửa và giới hạn tần suất chặn |
| stub_status | kết nối TCP đang mở, giữ chờ, mới mỗi giây |
| blackbox | thời gian từng chặng DNS, TCP, TLS, chờ máy chủ; ngày hết hạn chứng chỉ |
| Backend | độ trễ theo API, số lần `@RateLimit` từ chối |

Bảy luật cảnh báo ở `infra/monitoring/alerts.yaml`: mất dịch vụ, web không truy cập được, lỗi 5xx trên 5%, tường lửa chặn
nhiều, giới hạn tần suất chặn nhiều, độ trễ cao, chứng chỉ còn dưới 14 ngày. Khi thử tải, cảnh báo
`GioiHanTanSuatChanNhieu` đã bật đúng. Số liệu không chứa IP, tài khoản hay đường dẫn cụ thể.

## 6. Giới hạn

- Docker Desktop (Windows/macOS) che IP thật: Nginx thấy gateway nội bộ nên luật IP không kích hoạt. Cần máy chủ Linux
  hoặc dữ liệu mẫu để trình diễn.
- Ngưỡng (4 người, 50%, 2 giờ, 5 tài khoản ngoài) đặt theo kinh nghiệm, chưa hiệu chỉnh trên dữ liệu thật.
- Kẻ gian dùng proxy dân cư ở nhiều dải mạng, hoặc 4G MobiFone, sẽ lọt luật IP; khi đó còn các luật hành vi và ngân hàng.
- Tường lửa dựa trên mẫu (signature): chặn tấn công phổ biến, không thay được việc kiểm tra dữ liệu ở backend.
- Giới hạn tần suất theo IP không chống được DDoS phân tán từ nhiều IP hay làm nghẽn đường truyền; việc đó cần dịch vụ ở
  phía trước như Cloudflare hoặc AWS Shield.
- Prometheus chưa gửi cảnh báo ra ngoài (email/Telegram), mới hiện trên Grafana.
