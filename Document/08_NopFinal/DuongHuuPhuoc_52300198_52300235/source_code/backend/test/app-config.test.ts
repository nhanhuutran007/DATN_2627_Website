import { deepEqual, doesNotThrow, throws } from "node:assert/strict";
import { describe, it } from "node:test";

import { assertProductionSecrets, readAppConfig } from "../src/config/app.config";

const STRONG_ACCESS = "a".repeat(32);
const STRONG_REFRESH = "b".repeat(40);

describe("TRUSTED_PROXIES", () => {
  const withProxies = (value: string | undefined, run: () => void) => {
    const previous = process.env.TRUSTED_PROXIES;
    if (value === undefined) delete process.env.TRUSTED_PROXIES;
    else process.env.TRUSTED_PROXIES = value;
    try {
      run();
    } finally {
      if (previous === undefined) delete process.env.TRUSTED_PROXIES;
      else process.env.TRUSTED_PROXIES = previous;
    }
  };

  it("đọc danh sách IP/CIDR, để trống thì dùng số hop", () => {
    withProxies("172.28.10.10, 10.0.0.0/16", () => deepEqual(readAppConfig().trustedProxies, ["172.28.10.10", "10.0.0.0/16"]));
    withProxies(undefined, () => deepEqual(readAppConfig().trustedProxies, []));
  });

  it("từ chối giá trị không phải IP/CIDR", () => {
    withProxies("nginx", () => throws(() => readAppConfig(), /TRUSTED_PROXIES/));
  });
});

describe("assertProductionSecrets", () => {
  it("does nothing outside production", () => {
    doesNotThrow(() => assertProductionSecrets({ NODE_ENV: "development" }));
  });

  it("accepts strong, distinct secrets in production", () => {
    doesNotThrow(() =>
      assertProductionSecrets({ NODE_ENV: "production", JWT_ACCESS_SECRET: STRONG_ACCESS, JWT_REFRESH_SECRET: STRONG_REFRESH }),
    );
  });

  it("rejects missing JWT secrets in production", () => {
    throws(() => assertProductionSecrets({ NODE_ENV: "production" }), /JWT_ACCESS_SECRET chưa được đặt/);
  });

  it("rejects the public compose defaults", () => {
    throws(
      () =>
        assertProductionSecrets({
          NODE_ENV: "production",
          JWT_ACCESS_SECRET: "local-access-secret-change-me-xxxxxxxx",
          JWT_REFRESH_SECRET: STRONG_REFRESH,
        }),
      /giá trị mặc định/,
    );
    throws(
      () =>
        assertProductionSecrets({
          NODE_ENV: "production",
          JWT_ACCESS_SECRET: STRONG_ACCESS,
          JWT_REFRESH_SECRET: STRONG_REFRESH,
          PAYMENT_WEBHOOK_SECRET: "local-webhook-secret-change-me",
        }),
      /PAYMENT_WEBHOOK_SECRET/,
    );
  });

  it("rejects short or shared secrets", () => {
    throws(
      () => assertProductionSecrets({ NODE_ENV: "production", JWT_ACCESS_SECRET: "short", JWT_REFRESH_SECRET: STRONG_REFRESH }),
      /ít nhất 32/,
    );
    throws(
      () => assertProductionSecrets({ NODE_ENV: "production", JWT_ACCESS_SECRET: STRONG_ACCESS, JWT_REFRESH_SECRET: STRONG_ACCESS }),
      /phải khác nhau/,
    );
  });
});
