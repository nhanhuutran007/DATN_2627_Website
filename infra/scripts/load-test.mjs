// Đo tải trang công khai của chính hệ thống này (chỉ gọi GET, không ghi dữ liệu):
//   node infra/scripts/load-test.mjs https://gopmam.com --users 25,50,100,200 --seconds 60 --out ket-qua.json
// Mỗi người dùng ảo lặp: gọi một đường dẫn, chờ 0,5–1,5 giây. Tường lửa chặn quá 2.000 yêu cầu/phút/IP, nên trước
// khi đo phải đặt waf_exempt_ips = ["<IPv4 của máy đo>/32"] trong terraform.tfvars rồi apply; đo xong thì gỡ.
// --timeline: in thêm số yêu cầu và lỗi theo từng giây (dùng khi tắt thử một task).
import { writeFileSync } from "node:fs";
import { Agent, request } from "node:https";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const base = new URL(args[0] ?? "https://gopmam.com");
const stages = option("users", "25,50,100,200").split(",").map(Number);
const seconds = Number(option("seconds", 60));
const rest = Number(option("rest", 20));
const out = option("out", "");
if (Math.max(...stages) > 400) throw new Error("Tối đa 400 người dùng ảo: đây là phép đo tải, không phải thử DDoS");

const agent = new Agent({ keepAlive: true, maxSockets: 400, family: 4 });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function get(path) {
  return new Promise((resolve) => {
    const started = performance.now();
    const req = request(new URL(path, base), { agent, timeout: 15000, headers: { "User-Agent": "gopmam-load-test" } }, (res) => {
      let bytes = 0;
      let first = 0;
      const chunks = path.includes("limit=1") ? [] : null;
      res.on("data", (chunk) => {
        first ||= performance.now() - started;
        bytes += chunk.length;
        chunks?.push(chunk);
      });
      res.on("end", () =>
        resolve({ status: res.statusCode, ms: performance.now() - started, first, bytes, at: Date.now(), body: chunks && Buffer.concat(chunks).toString() }),
      );
      res.on("error", () => resolve({ status: 0, ms: performance.now() - started, first: 0, bytes, at: Date.now() }));
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", () => resolve({ status: 0, ms: performance.now() - started, first: 0, bytes: 0, at: Date.now() }));
    req.end();
  });
}

const percentile = (sorted, p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0);

const campaign = JSON.parse((await get("/api/v1/campaigns?limit=1&status=active")).body);
const items = campaign.data?.items ?? campaign.items ?? campaign.data ?? campaign;
const id = items[0].id;
const targets = { "trang chủ": "/", "danh sách dự án (API)": "/api/v1/campaigns?limit=20", "chi tiết dự án (API)": `/api/v1/campaigns/${id}` };
const names = Object.keys(targets);

const results = [];
for (const users of stages) {
  const samples = [];
  const end = Date.now() + seconds * 1000;
  await Promise.all(
    Array.from({ length: users }, async (_, index) => {
      await sleep(Math.random() * 1000);
      for (let turn = index; Date.now() < end; turn += 1) {
        const name = names[turn % names.length];
        const { body: _body, ...sample } = await get(targets[name]);
        samples.push({ name, ...sample });
        await sleep(500 + Math.random() * 1000);
      }
    }),
  );
  const summary = (list) => {
    const ok = list.filter((s) => s.status === 200);
    const times = ok.map((s) => s.ms).sort((a, b) => a - b);
    return { requests: list.length, errors: list.length - ok.length, p50: percentile(times, 0.5), p95: percentile(times, 0.95), p99: percentile(times, 0.99) };
  };
  const codes = {};
  for (const s of samples) codes[s.status] = (codes[s.status] ?? 0) + 1;
  const row = { users, rps: +(samples.length / seconds).toFixed(1), codes, all: summary(samples) };
  for (const name of names) row[name] = summary(samples.filter((s) => s.name === name));
  if (args.includes("--timeline")) {
    row.timeline = {};
    for (const s of samples) {
      const key = new Date(s.at).toISOString().slice(11, 19);
      row.timeline[key] ??= [0, 0];
      row.timeline[key][s.status === 200 ? 0 : 1] += 1;
    }
  }
  results.push(row);
  console.log(`${users} người dùng: ${row.rps} yêu cầu/giây, p50 ${row.all.p50} ms, p95 ${row.all.p95} ms, p99 ${row.all.p99} ms, lỗi ${row.all.errors}/${row.all.requests}`, codes);
  if (users !== stages.at(-1)) await sleep(rest * 1000);
}
agent.destroy();
if (out) writeFileSync(out, JSON.stringify({ base: base.href, startedAt: new Date().toISOString(), seconds, results }, null, 2));
