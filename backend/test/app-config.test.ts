import { doesNotThrow, throws } from "node:assert/strict";
import { describe, it } from "node:test";

import { assertProductionSecrets } from "../src/config/app.config";

const STRONG_ACCESS = "a".repeat(32);
const STRONG_REFRESH = "b".repeat(40);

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
