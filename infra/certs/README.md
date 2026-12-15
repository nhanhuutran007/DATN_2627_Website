# Chứng chỉ TLS thật

Chép `fullchain.pem` và `privkey.pem` vào đây (thư mục gắn chỉ đọc vào Nginx, không nằm trong git), rồi đặt
`TLS_CERT_FILE`, `TLS_KEY_FILE`, `FORCE_HTTPS`, `HSTS_MAX_AGE` trong `.env` như hướng dẫn ở `infra/README.md`.
Nginx chạy bằng uid 101 nên file khóa phải đọc được bởi uid này (Linux: `chown 101 privkey.pem && chmod 400 privkey.pem`).
