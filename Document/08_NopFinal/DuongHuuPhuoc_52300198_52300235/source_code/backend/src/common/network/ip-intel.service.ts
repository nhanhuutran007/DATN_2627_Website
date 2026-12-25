import { join } from "node:path";

import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { type AsnResponse, type CountryResponse, open, type Reader } from "maxmind";

import { isPublicIp, normalizeIp } from "./ip-address";

/**
 * Loại mạng của một IP:
 * - `hosting`: trung tâm dữ liệu / đám mây / VPN — người dùng thường không truy cập từ đây;
 * - `mobile`: mạng di động, nhiều thuê bao ra Internet chung một IPv4 (CGNAT);
 * - `access`: nhà mạng cố định hoặc không phân biệt được. Viettel (AS7552) và VNPT (AS45899) dùng chung một
 *   ASN cho cáp quang lẫn 4G nên rơi vào đây; CGNAT của họ nhận biết bằng số tài khoản thấy trên IP
 *   (`pledge-integrity.service.ts`), không bằng ASN.
 */
export type NetworkKind = "hosting" | "mobile" | "access";

export type IpNetwork = {
  /** Mã quốc gia ISO 3166-1 alpha-2, vd. "VN". */
  country: string | null;
  asn: number | null;
  /** Đơn vị sở hữu ASN, vd. "VNPT Corp". */
  org: string | null;
  kind: NetworkKind | null;
};

/** ASN trung tâm dữ liệu mà tên đơn vị không nói rõ (đã đối chiếu với DB-IP ASN Lite 2026-12). */
const HOSTING_ASNS = new Set([
  8075, // Microsoft
  9009, // M247
  12876, // Scaleway
  13335, // Cloudflare
  14061, // DigitalOcean
  14618, // Amazon
  15169, // Google
  16276, // OVH
  16509, // Amazon
  20473, // Vultr (The Constant Company)
  20940, // Akamai
  24940, // Hetzner
  28753, // Leaseweb
  30633, // Leaseweb
  31898, // Oracle
  36183, // Akamai
  36352, // HostPapa / ColoCrossing
  38244, // VNG
  45102, // Alibaba Cloud
  51167, // Contabo
  53667, // FranTech (BuyVM)
  54113, // Fastly
  60781, // Leaseweb
  62240, // Clouvider
  63760, // AZDIGI
  63949, // Linode (Akamai)
  131353, // Nhân Hòa
  132203, // Tencent Cloud
  197540, // netcup
  209103, // Proton (VPN)
  212238, // Datacamp
  396982, // Google Cloud
]);
const HOSTING_NAME =
  /\b(hosting|webhost\w*|vps|cloud|data ?cent(?:er|re)s?|datacamp|colocation|servers?|vpn|prox(?:y|ies))\b/i;
const MOBILE_NAME = /\b(mobile|mobifone|vietnamobile|cellular)\b/i;

export function classifyNetwork(asn: number | null, org: string | null): NetworkKind | null {
  if (asn === null) return null;
  if (HOSTING_ASNS.has(asn) || (org && HOSTING_NAME.test(org))) return "hosting";
  return org && MOBILE_NAME.test(org) ? "mobile" : "access";
}

/**
 * Tra quốc gia và nhà mạng của IP bằng cơ sở dữ liệu MMDB đặt sẵn trên máy chủ: không gửi IP của người dùng
 * cho bên thứ ba. Thư mục `GEOIP_DB_DIR` chứa `country.mmdb` và `asn.mmdb` (DB-IP Lite tải bằng
 * `backend/scripts/download-geoip.mjs`, hoặc GeoLite2 cùng cấu trúc). Thiếu file thì `available` = false và các
 * luật cần dữ liệu này tự tắt.
 */
@Injectable()
export class IpIntelService implements OnModuleInit {
  private readonly logger = new Logger(IpIntelService.name);
  private countries: Reader<CountryResponse> | null = null;
  private asns: Reader<AsnResponse> | null = null;

  async onModuleInit(): Promise<void> {
    const dir = process.env.GEOIP_DB_DIR?.trim();
    if (!dir) return;
    try {
      const [countries, asns] = await Promise.all([
        open<CountryResponse>(join(dir, "country.mmdb")),
        open<AsnResponse>(join(dir, "asn.mmdb")),
      ]);
      this.countries = countries;
      this.asns = asns;
      this.logger.log(`Đã nạp dữ liệu GeoIP/ASN (bản ${asns.metadata.buildEpoch.toISOString().slice(0, 10)})`);
    } catch (error) {
      this.logger.warn(`Không nạp được GeoIP/ASN, tắt các luật dùng quốc gia và nhà mạng: ${(error as Error).message}`);
    }
  }

  get available(): boolean {
    return this.countries !== null && this.asns !== null;
  }

  /** null khi chưa có dữ liệu, IP không công khai hoặc không có trong cơ sở dữ liệu. */
  lookup(raw: string): IpNetwork | null {
    const ip = normalizeIp(raw);
    if (!ip || !isPublicIp(ip) || !this.countries || !this.asns) return null;
    const country = this.countries.get(ip)?.country?.iso_code ?? null;
    const record = this.asns.get(ip);
    const asn = record?.autonomous_system_number ?? null;
    const org = record?.autonomous_system_organization ?? null;
    if (country === null && asn === null) return null;
    return { country, asn, org, kind: classifyNetwork(asn, org) };
  }
}
