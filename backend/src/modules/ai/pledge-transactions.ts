/**
 * Đặc trưng của từng cam kết cho mô hình giao dịch bất thường, tính đúng như lúc huấn luyện
 * (mục 3 của `ai-service/notebooks/train_real_data_colab.ipynb`, hàm `build_fraud_features`).
 *
 * Mô hình học trên giao dịch của từng khách hàng (một thẻ) trong IEEE-CIS, nên mỗi cam kết được
 * tính theo NGƯỜI ỦNG HỘ đã cam kết, không theo số liệu gộp của cả chiến dịch:
 * - `contribution_count_1h`: số lần người đó ủng hộ (mọi chiến dịch) trong 1 giờ tính tới cam kết này;
 * - `total_payment_count`: số lần người đó đã ủng hộ tới cam kết này (gồm cả nó);
 * - `amount_z_score`: số tiền lệch so với các lần ủng hộ TRƯỚC của chính người đó (cần ≥ 2 lần),
 *   chưa đủ lịch sử thì so với phân phối log(1 + số tiền) của toàn nền tảng; kẹp trong ±10;
 * - `new_account_days`: tuổi tài khoản người đó lúc cam kết (IEEE-CIS: số ngày từ lần đầu dùng thẻ);
 * - `failed_payment_count`: 0 như lúc huấn luyện (IEEE-CIS không có giao dịch thất bại).
 */

export type PledgeRecord = { id: string; userId: string; amount: number; createdAt: Date };

export type LogAmountStats = { mean: number; std: number };

export type PledgeTransaction = { ref: string; features: Record<string, number> };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const Z_LIMIT = 10;

const byTime = (a: PledgeRecord, b: PledgeRecord) =>
  a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);

function personalZ(amount: number, previous: readonly PledgeRecord[]): number | null {
  if (previous.length < 2) return null;
  const amounts = previous.map((record) => record.amount);
  const mean = amounts.reduce((sum, value) => sum + value, 0) / amounts.length;
  const variance = amounts.reduce((sum, value) => sum + (value - mean) ** 2, 0) / amounts.length;
  const std = Math.sqrt(variance);
  if (!Number.isFinite(std) || std <= 0) return null;
  return (amount - mean) / std;
}

export function buildPledgeTransactions(
  pledges: readonly PledgeRecord[],
  historyByDonor: ReadonlyMap<string, readonly PledgeRecord[]>,
  accountCreatedAt: ReadonlyMap<string, Date>,
  globalLog: LogAmountStats | null,
): PledgeTransaction[] {
  const sorted = new Map<string, PledgeRecord[]>();
  for (const [donor, records] of historyByDonor) sorted.set(donor, [...records].sort(byTime));

  return pledges.map((pledge) => {
    const history = sorted.get(pledge.userId) ?? [];
    let index = history.findIndex((record) => record.id === pledge.id);
    // Cam kết chưa có trong lịch sử (không nên xảy ra): coi như lần mới nhất.
    const own = index < 0 ? [...history.filter((record) => byTime(record, pledge) < 0), pledge] : history;
    if (index < 0) index = own.length - 1;

    const time = pledge.createdAt.getTime();
    const upTo = own.slice(0, index + 1);
    const lastHour = upTo.filter((record) => record.createdAt.getTime() > time - HOUR_MS).length;

    let z = personalZ(pledge.amount, own.slice(0, index));
    if (z === null && globalLog && globalLog.std > 0) {
      z = (Math.log1p(Math.max(0, pledge.amount)) - globalLog.mean) / globalLog.std;
    }

    const created = accountCreatedAt.get(pledge.userId);
    const features: Record<string, number> = {
      contribution_count_1h: lastHour,
      failed_payment_count: 0,
      total_payment_count: index + 1,
    };
    if (z !== null && Number.isFinite(z)) {
      features.amount_z_score = Number(Math.max(-Z_LIMIT, Math.min(Z_LIMIT, z)).toFixed(6));
    }
    // Cam kết ghi ngày trước khi có tài khoản (dữ liệu nhập/seed lùi ngày) thì không biết tuổi tài
    // khoản lúc đó: bỏ đặc trưng, đừng ép về 0 vì mô hình sẽ hiểu là "tài khoản vừa tạo".
    if (created && time >= created.getTime()) {
      features.new_account_days = Math.floor((time - created.getTime()) / DAY_MS);
    }
    return { ref: pledge.userId, features };
  });
}
