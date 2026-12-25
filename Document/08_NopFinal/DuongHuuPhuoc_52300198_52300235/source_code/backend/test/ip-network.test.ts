import { deepEqual, equal, ok } from "node:assert/strict";
import { describe, it } from "node:test";

import { accessPointKey, isIpOrCidr, isPublicIp, normalizeIp, subnetKey } from "../src/common/network/ip-address";
import { classifyNetwork, IpIntelService } from "../src/common/network/ip-intel.service";

describe("địa chỉ IP", () => {
  it("chuẩn hóa IPv4 bọc trong IPv6 và từ chối chuỗi không phải IP", () => {
    equal(normalizeIp(" ::FFFF:14.161.2.3 "), "14.161.2.3");
    equal(normalizeIp("2001:EE0:1::1"), "2001:ee0:1::1");
    for (const bad of ["", "unknown", "1.2.3", "14.161.2.3:443", null, undefined]) equal(normalizeIp(bad), null);
  });

  it("chỉ nhận IP định tuyến được trên Internet", () => {
    for (const ip of ["203.113.10.5", "::ffff:14.161.2.3", "172.32.0.1", "100.128.0.1", "2001:ee0:4f00::1"]) ok(isPublicIp(ip), ip);
    for (const ip of [
      "127.0.0.1", "10.0.0.5", "192.168.1.2", "172.18.0.4", "172.31.255.255", "169.254.1.1",
      "100.64.0.1", "100.127.255.254", // CGNAT, RFC 6598
      "0.0.0.0", "224.0.0.1", "255.255.255.255", "::", "::1", "fd00::1", "fe80::1", "ff02::1", "", "unknown",
    ]) {
      ok(!isPublicIp(ip), ip);
    }
  });

  it("điểm truy cập: IPv4 nguyên địa chỉ, IPv6 theo /64", () => {
    equal(accessPointKey("14.161.2.3"), "14.161.2.3");
    // Hai thiết bị trong một nhà, phần định danh giao diện khác nhau (RFC 8981).
    equal(accessPointKey("2001:ee0:4f00:12::1"), accessPointKey("2001:ee0:4f00:12:a1b2:c3d4:e5f6:7"));
    ok(accessPointKey("2001:ee0:4f00:12::1") !== accessPointKey("2001:ee0:4f00:13::1"));
    equal(accessPointKey("2001:ee0::1"), "2001:ee0:0:0::/64");
  });

  it("dải mạng: IPv4 /24, IPv6 /48", () => {
    equal(subnetKey("14.161.2.3"), "14.161.2.0/24");
    equal(subnetKey("2001:ee0:4f00:12::1"), "2001:ee0:4f00::/48");
  });

  it("kiểm tra IP/CIDR của proxy đáng tin", () => {
    for (const value of ["172.28.10.10", "10.0.0.0/16", "fd00::/8", "::1"]) ok(isIpOrCidr(value), value);
    for (const value of ["nginx", "10.0.0.0/33", "10.0.0.0/", "10.0.0.0/8/8", "fd00::/129", ""]) ok(!isIpOrCidr(value), value);
  });
});

describe("phân loại mạng", () => {
  it("trung tâm dữ liệu, di động, nhà mạng cố định", () => {
    equal(classifyNetwork(14061, "DigitalOcean, LLC"), "hosting");
    equal(classifyNetwork(140766, "FPT Smart Cloud Company Limited"), "hosting");
    equal(classifyNetwork(131429, "MOBIFONE Corporation"), "mobile");
    equal(classifyNetwork(45899, "VNPT Corp"), "access");
    equal(classifyNetwork(null, null), null);
  });

  it("thiếu cơ sở dữ liệu thì tắt, không lỗi", async () => {
    const previous = process.env.GEOIP_DB_DIR;
    process.env.GEOIP_DB_DIR = "khong-ton-tai";
    try {
      const service = new IpIntelService();
      await service.onModuleInit();
      equal(service.available, false);
      deepEqual(service.lookup("14.161.2.3"), null);
    } finally {
      if (previous === undefined) delete process.env.GEOIP_DB_DIR;
      else process.env.GEOIP_DB_DIR = previous;
    }
  });
});
