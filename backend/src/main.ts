import { ClassSerializerInterceptor, ValidationPipe } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import helmet from "helmet";

import { AppModule } from "./app.module";
import { httpMetricsMiddleware, startMetricsServer } from "./common/metrics/metrics";
import { requestContextMiddleware } from "./common/audit/request-context";
import { readAppConfig } from "./config/app.config";

async function bootstrap(): Promise<void> {
  const config = readAppConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Chỉ tin `X-Forwarded-For` từ reverse proxy đã khai báo (theo IP/CIDR, không có thì theo số hop) để
  // `req.ip` (audit log, rate limit, phân tích rủi ro) là IP thật của client và không giả mạo được.
  app.set("trust proxy", config.trustedProxies.length > 0 ? config.trustedProxies : config.trustProxyHops);
  app.use(httpMetricsMiddleware);
  app.use(helmet());
  app.use(requestContextMiddleware);
  app.setGlobalPrefix("api/v1");
  // Không có middleware CSRF: xác thực dùng Bearer JWT trong header
  // Authorization, lưu ở localStorage phía FE (frontend/src/lib/api.ts),
  // không dùng cookie — trình duyệt không tự đính token nên không có tấn
  // công CSRF theo mô hình dựa trên cookie truyền thống.
  app.enableCors({
    credentials: true,
    origin: config.corsOrigins,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Signature", "X-Step-Up-Token"],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      forbidNonWhitelisted: true,
      transform: true,
      whitelist: true,
    }),
  );
  // Áp dụng @Exclude/@Expose của entity khi trả response (vd. không bao giờ
  // trả passwordHash, ẩn email/phone của owner trong API công khai).
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  app.enableShutdownHooks();

  await app.listen(config.port, "0.0.0.0");
  if (config.metricsPort) startMetricsServer(config.metricsPort);
}

void bootstrap();
