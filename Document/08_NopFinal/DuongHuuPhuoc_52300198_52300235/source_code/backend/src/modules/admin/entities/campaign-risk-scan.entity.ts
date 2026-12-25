import { Column, Entity, PrimaryColumn } from "typeorm";

/** Lần quét rủi ro gần nhất của một chiến dịch (chọn chiến dịch cho lần quét sau). */
@Entity("campaign_risk_scans")
export class CampaignRiskScan {
  @PrimaryColumn({ name: "campaign_id", type: "char", length: 36 })
  campaignId!: string;

  @Column({ name: "scanned_at", type: "datetime", precision: 6 })
  scannedAt!: Date;
}
