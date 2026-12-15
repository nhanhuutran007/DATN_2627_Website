// Kiểm tra phân vùng mạng của hệ thống đang chạy (chỉ dùng với hệ thống của chính mình):
//   node infra/scripts/verify-network.mjs [địa-chỉ-máy-chủ]        mặc định 127.0.0.1
// 1. Từ ngoài chỉ thấy cổng Nginx.  2. Dịch vụ AI không lộ qua Nginx.  3. Đổi X-Forwarded-For không né được giới
// hạn tần suất.  4. Từ trong container, vùng biên không chạm được vùng dữ liệu và vùng trong không ra Internet.
// Biến môi trường: HTTP_PORT (8080), BASE_URL, COMPOSE_PROJECT (crowdfunding-platform), SKIP_CONTAINERS=1 (bỏ bước 4).
import { execFileSync } from "node:child_process";
import { connect } from "node:net";

const host = process.argv[2] ?? "127.0.0.1";
const httpPort = Number(process.env.HTTP_PORT ?? 8080);
const project = process.env.COMPOSE_PROJECT ?? "crowdfunding-platform";
// Máy chủ thật đã ép HTTPS thì đặt BASE_URL=https://tên-miền
const base = process.env.BASE_URL ?? `http://${host}:${httpPort}`;
const closedPorts = { 3000: "frontend", 4000: "backend", 8000: "AI", 8081: "stub_status", 3307: "MySQL", 3306: "MySQL", 6379: "Redis", 9090: "Prometheus", 9464: "số liệu backend" };
let failures = 0;

function report(ok, text) {
  if (!ok) failures += 1;
  console.log(`${ok ? "ĐẠT " : "LỖI "} ${text}`);
}

const isOpen = (port) =>
  new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 2000 });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });

console.log(`1. Cổng nhìn từ ${host}`);
report(await isOpen(httpPort), `${httpPort} (Nginx) mở`);
for (const [port, name] of Object.entries(closedPorts)) report(!(await isOpen(Number(port))), `${port} (${name}) đóng`);

console.log("2. Dịch vụ AI qua Nginx");
const ai = await fetch(`${base}/ai/api/v1/health`);
report(ai.status === 404, `/ai/api/v1/health trả ${ai.status} (mong đợi 404)`);

console.log("3. Giả mạo X-Forwarded-For");
const statuses = [];
for (let i = 1; i <= 12; i += 1) {
  const response = await fetch(`${base}/api/v1/auth/check-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": `203.0.113.${i}` },
    body: JSON.stringify({ email: "kiem-tra-mang@example.com" }),
  });
  statuses.push(response.status);
}
report(statuses.includes(429), `12 yêu cầu, mỗi yêu cầu một IP giả, vẫn bị chặn (${statuses.join(" ")})`);

if (process.env.SKIP_CONTAINERS !== "1") {
  console.log("4. Giữa các vùng (chạy trong container)");
  const reach = (service, target, port) => {
    const script =
      `const s=require('net').connect({host:'${target}',port:${port},timeout:3000});` +
      "s.on('connect',()=>{console.log('open');process.exit()});s.on('timeout',()=>{console.log('closed');process.exit()});" +
      "s.on('error',()=>{console.log('closed');process.exit()})";
    return execFileSync("docker", ["exec", `${project}-${service}-1`, "node", "-e", script], { encoding: "utf8" }).trim() === "open";
  };
  const python = (service, target, port) => {
    const script =
      "import socket\ntry:\n  socket.create_connection(('" + target + "'," + port + "),3).close(); print('open')\nexcept OSError:\n  print('closed')";
    return execFileSync("docker", ["exec", `${project}-${service}-1`, "python", "-c", script], { encoding: "utf8" }).trim() === "open";
  };
  for (const [target, port] of [["mysql", 3306], ["redis", 6379], ["ai-service", 8000]]) {
    report(!reach("frontend", target, port), `frontend → ${target}:${port} bị chặn`);
    report(reach("backend", target, port), `backend → ${target}:${port} thông`);
  }
  report(!python("ai-service", "mysql", 3306), "ai-service → mysql:3306 bị chặn");
  report(!python("ai-service", "1.1.1.1", 443), "ai-service → Internet bị chặn");
}

console.log(failures === 0 ? "\nTất cả đều đạt." : `\n${failures} mục không đạt.`);
process.exitCode = failures === 0 ? 0 : 1;
