# Operations

`infra/compose.yaml` cung cấp môi trường tích hợp local/staging cơ bản. HTTPS, tường lửa (AWS WAF) và giám sát (CloudWatch) có ở bản AWS, xem [infra/terraform/README.md](../../infra/terraform/README.md). Tự triển khai bằng Compose lên máy chủ thì phải bổ sung HTTPS, tường lửa, secret store, backup/restore, lưu trữ log tập trung và chính sách lưu tệp.

XAMPP có thể được dùng riêng cho MariaDB trong lúc phát triển local. Khi đó không chạy container MySQL và phải cấu hình các biến `DB_HOST`/`DB_PORT`/`DB_USERNAME`/`DB_PASSWORD`/`DB_DATABASE` của backend trỏ đến MariaDB trên máy host. Staging chính thức nên dùng đúng database engine và phiên bản dự kiến cho production.
