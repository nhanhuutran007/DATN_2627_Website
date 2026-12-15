# Infrastructure

## Khởi động môi trường tích hợp

Từ thư mục gốc:

```powershell
Copy-Item .env.example .env
docker compose --env-file .env -f infra/compose.yaml up --build
```

Các địa chỉ mặc định:

- Reverse proxy: `http://localhost:8080` và `https://localhost:8443` (chứng chỉ tự ký, trình duyệt sẽ cảnh báo)
- phpMyAdmin: `http://127.0.0.1:8888`

Chỉ Nginx mở cổng ra ngoài. Để vào thẳng từng dịch vụ khi phát triển (chỉ nghe trên `127.0.0.1`), chồng thêm lớp dev:

```powershell
docker compose --env-file .env -f infra/compose.yaml -f infra/compose.dev.yaml up --build -d
```

- Frontend: `http://localhost:3000`
- Backend health: `http://localhost:4000/api/v1/health`
- AI health/docs: `http://localhost:8000/api/v1/health` và `http://localhost:8000/docs`
- MySQL: `localhost:3307`, Redis: `localhost:6379`

## Phân vùng mạng

| Vùng | Dịch vụ | Ra Internet | Mở cổng |
| --- | --- | --- | --- |
| `edge` (172.28.10.0/24) | nginx, frontend, backend | có | chỉ nginx |
| `app` (internal) | backend, ai-service | không | không |
| `data` (internal) | backend, mysql, redis, phpmyadmin | không | không |
| `mgmt` | phpmyadmin | có | chỉ 127.0.0.1 |

Kiểm tra sau khi triển khai: `node infra/scripts/verify-network.mjs [địa-chỉ-máy-chủ]`. Có proxy đứng trước Nginx thì phải đặt
`REAL_IP_FROM`; chi tiết ở [docs/security/mang-va-phan-tich-ip.md](../docs/security/mang-va-phan-tich-ip.md).

Port MySQL phía host mặc định là `3307` để giảm xung đột với XAMPP thường dùng `3306`. Không chạy đồng thời container MySQL và XAMPP nếu bạn cấu hình chúng dùng cùng port.

## HTTPS, tường lửa và giám sát

Bật HTTPS thật trên máy chủ có tên miền:

1. Lấy chứng chỉ (vd. `certbot certonly --standalone -d ten-mien.vn` khi cổng 80 đang rảnh), chép `fullchain.pem` và
   `privkey.pem` vào `infra/certs/` (xem `infra/certs/README.md`). Gia hạn xong phải chép lại và khởi động lại nginx.
2. Trong `.env`: `STAGING_HTTP_PORT=80`, `STAGING_HTTPS_PORT=443`, `TLS_CERT_FILE=/etc/nginx/certs/fullchain.pem`,
   `TLS_KEY_FILE=/etc/nginx/certs/privkey.pem`, `FORCE_HTTPS=on`, và `SITE_URL`, `BACKEND_CORS_ORIGINS` theo tên miền.
3. Chạy ổn vài ngày rồi mới đặt `HSTS_MAX_AGE=31536000`: trình duyệt sẽ nhớ và không quay lại HTTP được.

Tường lửa chặn nhầm: tìm mã trong thông báo 403 ở `docker logs`, rồi thêm ngoại lệ hẹp vào `infra/nginx/waf/before-crs.conf`.

Giám sát (Grafana ở `http://127.0.0.1:3001`, tài khoản `admin` / `GRAFANA_PASSWORD`):

```powershell
docker compose --env-file .env -f infra/compose.yaml -f infra/compose.monitoring.yaml up -d
```

Kiểm tra: `node infra/scripts/verify-edge.mjs` (TLS, tường lửa, giới hạn tần suất) và `infra/scripts/load-test.js` (k6).

## Giới hạn hiện tại

Đây là cấu hình local/integration ban đầu, chưa phải staging công khai hoàn chỉnh. Trước khi triển khai lên VPS cần thay toàn bộ secret mẫu, đặt chứng chỉ HTTPS thật, bổ sung backup, log aggregation và quy trình migration/rollback.
