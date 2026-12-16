# Infrastructure

## Khởi động môi trường tích hợp

Từ thư mục gốc:

```powershell
Copy-Item .env.example .env
docker compose --env-file .env -f infra/compose.yaml up --build
```

Các địa chỉ mặc định:

- Reverse proxy: `http://localhost:8080`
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

Kiểm tra sau khi triển khai: `node infra/scripts/verify-network.mjs [địa-chỉ-máy-chủ]`. Chi tiết
ở [docs/security/mang-va-phan-tich-ip.md](../docs/security/mang-va-phan-tich-ip.md).

Port MySQL phía host mặc định là `3307` để giảm xung đột với XAMPP thường dùng `3306`. Không chạy đồng thời container MySQL và XAMPP nếu bạn cấu hình chúng dùng cùng port.

## HTTPS, tường lửa và giám sát

Compose chỉ phục vụ phát triển và kiểm thử nên không có các lớp này. Bản chạy thật ở `infra/terraform`: HTTPS ở Cloudflare và
ALB, tường lửa AWS WAF (`waf.tf`), giám sát CloudWatch (`monitoring.tf`). Kiểm tra sau khi deploy:
`node infra/scripts/verify-aws.mjs https://ten-mien [--flood]`.

## Giới hạn hiện tại

Đây là cấu hình local/integration ban đầu, chưa phải staging công khai hoàn chỉnh. Trước khi triển khai lên VPS cần thay toàn bộ secret mẫu, bổ sung HTTPS, tường lửa, backup, log aggregation và quy trình migration/rollback.
