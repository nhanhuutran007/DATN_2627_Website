// Thử tải bằng k6, chỉ dùng với hệ thống của mình. Chạy từ một container trong vùng biên (PowerShell):
//   Get-Content -Raw infra/scripts/load-test.js | docker run --rm -i --network crowdfunding-platform_edge grafana/k6:1.2.1 run -
// Hai kịch bản nối tiếp: người dùng bình thường (không được chặn), rồi một máy gửi dồn 200 yêu cầu/giây (phải bị chặn
// phần lớn, và hệ thống vẫn trả lời nhanh).
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate } from "k6/metrics";

const BASE = __ENV.BASE_URL || "https://nginx:8443";
const normalBlocked = new Rate("nguoi_dung_bi_chan");
const floodPassed = new Counter("don_dap_lot_qua");
const floodBlocked = new Counter("don_dap_bi_chan");
const floodErrors = new Rate("don_dap_loi_5xx");

// 429 là kết quả mong đợi, không tính là lỗi.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 429));

export const options = {
  insecureSkipTLSVerify: true,
  scenarios: {
    nguoi_dung: { executor: "constant-vus", vus: 5, duration: "30s", exec: "browse" },
    don_dap: { executor: "constant-arrival-rate", rate: 200, timeUnit: "1s", duration: "20s", preAllocatedVUs: 50, startTime: "35s", exec: "flood" },
  },
  thresholds: {
    nguoi_dung_bi_chan: ["rate==0"],
    "http_req_duration{scenario:nguoi_dung}": ["p(95)<1000"],
    don_dap_bi_chan: ["count>0"],
    don_dap_loi_5xx: ["rate==0"],
  },
};

export function browse() {
  for (const path of ["/", "/api/v1/campaigns?limit=12", "/du-an"]) {
    const response = http.get(BASE + path, { tags: { name: path } });
    normalBlocked.add(response.status === 429 || response.status === 403);
    check(response, { "trang trả 200": (r) => r.status === 200 });
  }
  sleep(2);
}

export function flood() {
  const response = http.get(`${BASE}/api/v1/campaigns?limit=12`, { tags: { name: "don_dap" } });
  if (response.status === 429) floodBlocked.add(1);
  else if (response.status === 200) floodPassed.add(1);
  floodErrors.add(response.status >= 500);
}
