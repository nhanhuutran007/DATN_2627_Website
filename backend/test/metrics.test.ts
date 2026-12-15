import { equal, match, ok } from "node:assert/strict";
import { EventEmitter } from "node:events";
import { describe, it } from "node:test";

import { httpMetricsMiddleware, metricsRegistry } from "../src/common/metrics/metrics";

function request(route: string | undefined, status: number, url: string) {
  const res = Object.assign(new EventEmitter(), { statusCode: status }) as any;
  let called = false;
  httpMetricsMiddleware({ method: "GET", url, route: route ? { path: route } : undefined } as any, res, () => {
    called = true;
  });
  res.emit("finish");
  ok(called);
}

describe("số liệu HTTP", () => {
  it("gộp theo mẫu đường dẫn, không tạo chuỗi riêng cho từng id", async () => {
    request("/api/v1/campaigns/:id", 200, "/api/v1/campaigns/abc");
    request("/api/v1/campaigns/:id", 200, "/api/v1/campaigns/def");
    request(undefined, 404, "/api/v1/wp-login.php");
    const text = await metricsRegistry.metrics();
    match(text, /http_request_duration_seconds_count\{method="GET",route="\/api\/v1\/campaigns\/:id",status="200"\} 2/);
    match(text, /route="unmatched",status="404"/);
    equal(text.includes("wp-login"), false);
  });
});
