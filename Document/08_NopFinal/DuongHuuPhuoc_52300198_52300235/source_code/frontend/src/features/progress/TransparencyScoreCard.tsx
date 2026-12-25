"use client";

import {
  TRANSPARENCY_CRITERION_LABEL,
  TRANSPARENCY_GRADE_LABEL,
  TRANSPARENCY_GRADE_TONE,
  TRANSPARENCY_UNRATED_LABEL,
  type TransparencyCriterion,
  type TransparencyScore,
} from "@/lib/api/progress";
import { formatVnd } from "@/lib/format";
import { useT } from "@/lib/i18n/client";
import type { Translator } from "@/lib/i18n/translate";

/** Câu giải thích của tiêu chí, ghép từ số liệu theo ngôn ngữ đang chọn (server cũ: dịch nguyên câu). */
function criterionDetail(criterion: TransparencyCriterion, t: Translator): string {
  const f = criterion.facts;
  if (!f) return t(criterion.detail);
  const count = (n: number, one: string, other: string) => (n === 1 ? one : other);
  switch (criterion.key) {
    case "expense":
      return f.expected > 0
        ? t("Đã báo cáo {reported} trên {expected} cần giải trình", { reported: formatVnd(f.reported), expected: formatVnd(f.expected) })
        : t("Chưa có mốc hoàn thành nào cần giải trình chi tiêu");
    case "timeliness":
      return [
        f.onTime > 0 && count(f.onTime, t("1 mốc đúng hạn"), t("{n} mốc đúng hạn", { n: f.onTime })),
        f.completedLate > 0 && count(f.completedLate, t("1 mốc hoàn thành trễ"), t("{n} mốc hoàn thành trễ", { n: f.completedLate })),
        f.explained > 0 && count(f.explained, t("1 mốc chậm đã giải trình"), t("{n} mốc chậm đã giải trình", { n: f.explained })),
        f.unexplained > 0 && count(f.unexplained, t("1 mốc chậm chưa giải trình"), t("{n} mốc chậm chưa giải trình", { n: f.unexplained })),
        f.unproven > 0 &&
          count(f.unproven, t("1 mốc báo hoàn thành nhưng chưa có bằng chứng"), t("{n} mốc báo hoàn thành nhưng chưa có bằng chứng", { n: f.unproven })),
      ]
        .filter(Boolean)
        .join(", ");
    case "stability":
      return f.changes > 0
        ? count(f.changes, t("1 lần đổi hạn hoặc ngân sách sau khi phát hành"), t("{n} lần đổi hạn hoặc ngân sách sau khi phát hành", { n: f.changes }))
        : t("Chưa đổi hạn hoặc ngân sách sau khi phát hành");
    case "freshness":
      if (f.allCompleted) return t("Đã hoàn thành mọi mốc");
      if (f.noBaseline) return t("Chưa có mốc thời gian để so sánh");
      if (!f.hasUpdate) return count(f.days, t("Chưa có cập nhật sau 1 ngày"), t("Chưa có cập nhật sau {n} ngày", { n: f.days }));
      if (f.days === 0) return t("Vừa cập nhật hôm nay");
      return count(f.days, t("Cập nhật gần nhất 1 ngày trước"), t("Cập nhật gần nhất {n} ngày trước", { n: f.days }));
    default:
      return t(criterion.detail);
  }
}

type TransparencyScoreCardProps = {
  score: TransparencyScore;
  id?: string;
};

/** Điểm minh bạch kèm lý do từng tiêu chí; dùng chung trang dự án và trang chủ dự án. */
export function TransparencyScoreCard({ score, id }: TransparencyScoreCardProps) {
  const t = useT();
  if (score.status === "unrated") {
    return (
      <div className="transparency-card" id={id}>
        <h3>{t("Điểm minh bạch")}</h3>
        <p className="hint">{t(TRANSPARENCY_UNRATED_LABEL[score.reason])}</p>
      </div>
    );
  }

  return (
    <div className="transparency-card" id={id}>
      <div className="transparency-head">
        <h3>{t("Điểm minh bạch")}</h3>
        <p className="transparency-score"><b>{score.score}</b>/100</p>
        <span className={`tag ${TRANSPARENCY_GRADE_TONE[score.grade]}`}>{t(TRANSPARENCY_GRADE_LABEL[score.grade])}</span>
      </div>
      <ul className="transparency-criteria">
        {score.criteria.map((criterion) => {
          const percent = criterion.ratio === null ? null : Math.round(criterion.ratio * 100);
          return (
            <li key={criterion.key}>
              <span className="transparency-criterion-name">
                <b>{TRANSPARENCY_CRITERION_LABEL[criterion.key] ? t(TRANSPARENCY_CRITERION_LABEL[criterion.key]) : t(criterion.label)}</b>
                <span className="num">{percent === null ? t("Chưa áp dụng") : `${percent}%`}</span>
              </span>
              <span className="transparency-bar" aria-hidden="true">
                <span style={{ width: `${percent ?? 0}%` }} />
              </span>
              <small>{criterionDetail(criterion, t)}</small>
            </li>
          );
        })}
      </ul>
      <p className="section-note">
        {t("Tính tự động từ dữ liệu chủ dự án đã báo cáo. Tiêu chí chưa áp dụng không tính vào điểm. Điểm cho biết mức độ giải trình, không khẳng định chứng từ là thật.")}
      </p>
    </div>
  );
}
