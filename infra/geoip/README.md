# Dữ liệu GeoIP/ASN

Thư mục này được gắn (chỉ đọc) vào backend tại `/app/geoip`. File `.mmdb` không nằm trong git, tải bằng:

```powershell
node infra/scripts/download-geoip.mjs
docker compose --env-file .env -f infra/compose.yaml restart backend
```

Cần `country.mmdb` và `asn.mmdb`. Nguồn: [IP Geolocation by DB-IP](https://db-ip.com), giấy phép CC BY 4.0.
Thiếu file thì hệ thống vẫn chạy, chỉ tắt các luật dùng quốc gia và nhà mạng.
