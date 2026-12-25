// Tải cơ sở dữ liệu quốc gia và nhà mạng (ASN) của IP vào backend/geoip/ để backend tra ngoại tuyến.
//   node backend/scripts/download-geoip.mjs        (Dockerfile cũng chạy bước này khi build image)
// Nguồn: DB-IP Lite (https://db-ip.com/db/lite.php), giấy phép CC BY 4.0 — trang hiển thị dữ liệu phải ghi nguồn.
// Phát hành đầu mỗi tháng; tải xong cần khởi động lại backend. Dùng được GeoLite2 nếu đặt đúng tên file.
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const target = join(dirname(fileURLToPath(import.meta.url)), "..", "geoip");
/** Dấu bắt đầu phần metadata, có trong mọi file MMDB hợp lệ. */
const MMDB_MARKER = Buffer.from("\xab\xcd\xefMaxMind.com", "latin1");

/** Tháng này, rồi tháng trước (đầu tháng có thể chưa phát hành bản mới). */
function months(now = new Date()) {
  return [0, 1].map((back) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7));
}

async function download(kind) {
  for (const month of months()) {
    const response = await fetch(`https://download.db-ip.com/free/dbip-${kind}-lite-${month}.mmdb.gz`);
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`${kind} ${month}: HTTP ${response.status}`);
    const data = gunzipSync(Buffer.from(await response.arrayBuffer()));
    if (data.lastIndexOf(MMDB_MARKER) < 0) throw new Error(`${kind} ${month}: không phải file MMDB`);
    // Ghi ra file tạm rồi đổi tên để backend không bao giờ đọc phải file dở dang.
    const file = join(target, `${kind}.mmdb`);
    await writeFile(`${file}.tmp`, data);
    await rename(`${file}.tmp`, file);
    console.log(`[geoip] ${kind}.mmdb: bản ${month}, ${(data.length / 1e6).toFixed(1)} MB`);
    return;
  }
  throw new Error(`${kind}: chưa có bản phát hành cho ${months().join(", ")}`);
}

try {
  await mkdir(target, { recursive: true });
  await Promise.all(["country", "asn"].map(download));
} catch (error) {
  console.error(`[geoip] Lỗi: ${error.message}`);
  process.exitCode = 1;
}
