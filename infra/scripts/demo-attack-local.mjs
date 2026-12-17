// Diễn tập dò mật khẩu ngay trên máy (không cần AWS), dùng khi trình bày:
//   node infra/scripts/demo-attack-local.mjs [số-lần-thử]        mặc định 16, khoảng 3–5 phút
// Docker Desktop che IP thật nên dựng thêm một mạng "Internet giả lập" dùng dải tài liệu 203.0.113.0/24 (RFC 5737), nối
// Nginx vào đó rồi chạy máy tấn công trong một container ở mạng này. Yêu cầu đăng nhập là thật, đi qua Nginx tới backend;
// cảnh báo do job phát hiện tự tạo, script chỉ chờ và in lại. Xong thì gỡ mạng giả lập; cảnh báo được giữ để xem trên web.
// Biến môi trường: COMPOSE_PROJECT (crowdfunding-platform).
import { execFileSync } from "node:child_process";

const project = process.env.COMPOSE_PROJECT ?? "crowdfunding-platform";
const attempts = Math.max(10, Number(process.argv[2] ?? 16) || 16);
const NETWORK = "gopmam-dien-tap";
const NGINX_IP = "203.0.113.10";
// Mỗi lượt diễn tập một IP khác, để không gộp vào cảnh báo của lượt trước.
const attackerIp = `203.0.113.${20 + Math.floor(Math.random() * 200)}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clock = () => new Date().toLocaleTimeString("vi-VN", { hour12: false });
const log = (text) => console.log(`[${clock()}] ${text}`);
const docker = (args, options = {}) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
const quiet = (args) => {
  try {
    docker(args);
  } catch {
    // chưa có hoặc đã gỡ
  }
};
const sql = (query) =>
  docker(["exec", `${project}-mysql-1`, "sh", "-c", 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot -N "$MYSQL_DATABASE" -e "$1"', "sh", query]);

// Giới hạn đăng nhập là 5 lần/phút/IP nên phải rải ra như kẻ tấn công kiên nhẫn.
const attack = `
const run = async () => {
  for (let i = 1; i <= ${attempts}; i += 1) {
    const res = await fetch("http://${NGINX_IP}/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "dien-tap-" + i + "@example.com", password: "Sai-mat-khau-1" }),
    });
    console.log("  lần " + i + ": HTTP " + res.status);
    if (i < ${attempts}) await new Promise((r) => setTimeout(r, 12500));
  }
};
run();`;

const cleanup = () => {
  quiet(["network", "disconnect", "-f", NETWORK, `${project}-nginx-1`]);
  quiet(["network", "rm", NETWORK]);
};

cleanup();
try {
  docker(["network", "create", "--subnet", "203.0.113.0/24", NETWORK]);
  docker(["network", "connect", "--ip", NGINX_IP, NETWORK, `${project}-nginx-1`]);
  const started = Date.now();
  log(`Máy tấn công ${attackerIp} thử đăng nhập ${attempts} lần, mỗi lần một email`);
  execFileSync(
    "docker",
    ["run", "--rm", "--network", NETWORK, "--ip", attackerIp, "--entrypoint", "node", `${project}-backend`, "-e", attack],
    { stdio: ["ignore", "inherit", "inherit"] },
  );

  const logged = sql(
    `SELECT COUNT(*) FROM audit_logs WHERE ip_address = '${attackerIp}' AND action IN ('auth.login.failed','auth.login.blocked')`,
  );
  log(`Nhật ký đăng nhập ghi ${logged} lần sai từ ${attackerIp}; chờ job phát hiện (chạy mỗi 2 phút)`);

  let row = "";
  let level = "";
  const wanted = attempts >= 15 ? "high" : "medium";
  while (level !== wanted && Date.now() - started < (attempts * 12.5 + 180) * 1000) {
    row = sql(`SELECT id, kind, level, evidence, created_at FROM network_alerts WHERE source_ip = '${attackerIp}'`);
    level = row.split("\t")[2] ?? "";
    if (level !== wanted) await sleep(5000);
  }
  if (!row) throw new Error("Chưa thấy cảnh báo. Kiểm tra log: docker logs " + project + "-backend-1");
  const [id, kind, , evidence, createdAt] = row.split("\t");
  log("ĐÃ PHÁT HIỆN");
  console.log(`  Loại: ${kind}   Mức: ${level}   Nguồn: ${attackerIp}`);
  console.log(`  Bằng chứng: ${evidence}`);
  console.log(`  Tạo lúc (giờ trong DB): ${createdAt}   Mã: ${id}`);
  console.log("  Xem trên web: /admin/rui-ro?tab=an-ninh-mang");
  if (level !== wanted) process.exitCode = 1;
} catch (error) {
  console.error(`Lỗi: ${error.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
  log("Đã gỡ mạng giả lập");
}
