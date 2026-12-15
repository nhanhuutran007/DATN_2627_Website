import { createServer, type Server } from "node:http";

import { Logger } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { collectDefaultMetrics, Counter, Histogram, Registry } from "prom-client";

/** Số liệu vận hành cho Prometheus (`infra/compose.monitoring.yaml`). Không chứa IP, người dùng hay nội dung yêu cầu. */
export const metricsRegistry = new Registry();

const httpDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "Thời gian xử lý yêu cầu HTTP của backend",
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [metricsRegistry],
});

/** Yêu cầu bị `@RateLimit` từ chối; `scope` là `keyPrefix` (vd. "auth-login"). */
export const rateLimitRejections = new Counter({
  name: "rate_limit_rejections_total",
  help: "Số yêu cầu backend từ chối vì vượt giới hạn tần suất",
  labelNames: ["scope"] as const,
  registers: [metricsRegistry],
});

/**
 * Nhãn theo mẫu đường dẫn (`/api/v1/campaigns/:id`), không theo đường dẫn thật: mỗi id một chuỗi thời gian sẽ làm
 * đầy bộ nhớ Prometheus. Đường dẫn không khớp controller nào gộp vào "unmatched".
 */
export function httpMetricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const stop = httpDuration.startTimer();
  res.once("finish", () => {
    const path: unknown = req.route?.path;
    stop({ method: req.method, route: typeof path === "string" ? path : "unmatched", status: String(res.statusCode) });
  });
  next();
}

/** Máy chủ số liệu ở cổng riêng để Nginx không bao giờ chuyển tiếp tới được. */
export function startMetricsServer(port: number): Server {
  collectDefaultMetrics({ register: metricsRegistry });
  const server = createServer((req, res) => {
    if (req.url !== "/metrics") {
      res.writeHead(404).end();
      return;
    }
    metricsRegistry
      .metrics()
      .then((body) => res.writeHead(200, { "Content-Type": metricsRegistry.contentType }).end(body))
      .catch(() => res.writeHead(500).end());
  });
  server.listen(port, "0.0.0.0", () => new Logger("Metrics").log(`Số liệu Prometheus ở cổng ${port}`));
  // Không giữ tiến trình sống khi ứng dụng đã dừng.
  server.unref();
  return server;
}
