// Diễn tập tấn công vào CHÍNH hệ thống này để kiểm tra phần phát hiện (module network-security). Không dùng cho nơi khác.
//   node attack-drill.mjs <web|login|flood|normal|scan|lateral|watch> https://gopmam.com [đích...]
// scan: đích là IP công khai của ALB; lateral: các đích "ip:cổng" nội bộ (chạy trong một task ECS dùng security group frontend).
// Email trong kịch bản login không tồn tại nên không khóa tài khoản của ai.
import net from "node:net";

const [kind, base, ...targets] = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const codes = {};
const hit = async (path, init) => {
  const status = await fetch(base + path, { signal: AbortSignal.timeout(10000), ...init })
    .then(async (res) => (await res.arrayBuffer(), res.status))
    .catch(() => 0);
  codes[status] = (codes[status] ?? 0) + 1;
  return status;
};
const login = (i) =>
  hit("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `dien-tap-${i}@example.com`, password: "Sai-mat-khau-1" }),
  });
const connect = (host, port) =>
  new Promise((resolve) => {
    const socket = net.connect({ host, port: Number(port), timeout: 1500 });
    const done = (result) => () => (socket.destroy(), (codes[result] = (codes[result] ?? 0) + 1), resolve());
    socket.on("connect", done("mở")).on("timeout", done("bị chặn")).on("error", done("lỗi"));
  });

const DRILLS = {
  web: async () => {
    for (let i = 0; i < 25; i += 1) await hit(`/api/v1/campaigns?search=${encodeURIComponent(`${i}' UNION SELECT password FROM users--`)}`);
  },
  login: async () => {
    // Giới hạn 5 lần/phút/IP nên phải rải ra.
    for (let i = 0; i < 20; i += 1) {
      await login(i);
      await sleep(12500);
    }
  },
  flood: async () => {
    const end = Date.now() + 75_000;
    await Promise.all(Array.from({ length: 40 }, async () => {
      while (Date.now() < end) {
        await hit("/api/v1/health");
        await sleep(400);
      }
    }));
  },
  normal: async () => {
    for (let i = 0; i < 60; i += 1) {
      await hit(["/", "/api/v1/campaigns?limit=20", "/du-an"][i % 3]);
      if (i % 25 === 0) await login("go-nham");
      await sleep(1000);
    }
  },
  scan: async () => {
    for (let port = 1; port <= 60; port += 1) await connect(targets[0], port);
  },
  lateral: async () => {
    for (const target of targets) await connect(...target.split(":"));
  },
  // Gọi liên tục để đo lúc lệnh chặn có hiệu lực và lúc được gỡ.
  watch: async () => {
    let last;
    const end = Date.now() + Number(targets[0] ?? 240) * 1000;
    while (Date.now() < end) {
      const status = await hit("/api/v1/health");
      if (status !== last) console.log("DOI", new Date().toISOString(), status);
      last = status;
      await sleep(1000);
    }
  },
};

console.log("BAT DAU", kind, new Date().toISOString());
await DRILLS[kind]();
console.log("XONG", kind, new Date().toISOString(), JSON.stringify(codes));
