import { vnDay } from "../../common/query/range";
import type { Milestone } from "../progress/entities/milestone.entity";

/**
 * Lịch mốc gắn với ngày kết thúc gây quỹ. Tiền chỉ thu được khi gây quỹ kết thúc và đạt mục tiêu, nên mọi
 * mốc phải có hạn sau ngày kết thúc; ngày này bị dời lúc phát hành thì các mốc dời theo. So sánh theo ngày
 * (giờ Việt Nam).
 */
type ScheduledMilestone = Pick<Milestone, "title" | "sortOrder" | "targetDate" | "isCompleted">;

const DAY_MS = 86_400_000;

function formatVnDay(date: Date): string {
  return vnDay(date).split("-").reverse().join("/");
}

/** Số ngày lịch từ `from` tới `to` (giờ Việt Nam). */
function daysBetween(from: Date, to: Date): number {
  return Math.round((Date.parse(vnDay(to)) - Date.parse(vnDay(from))) / DAY_MS);
}

/** Lỗi nếu hạn mốc không sau ngày kết thúc gây quỹ; hợp lệ thì trả `null`. */
export function milestoneBeforeFundingEnd(targetDate: Date, endDate: Date): string | null {
  if (daysBetween(endDate, targetDate) > 0) return null;
  return `Hạn của mốc phải sau ngày kết thúc gây quỹ (${formatVnDay(endDate)}), vì tới lúc đó dự án mới nhận được tiền.`;
}

/** Kiểm tra cả kế hoạch trước khi gửi duyệt: mốc sau ngày kết thúc gây quỹ và tăng dần. Hợp lệ thì trả `null`. */
export function milestoneScheduleProblem(milestones: ScheduledMilestone[], endDate: Date): string | null {
  const dated = [...milestones].sort((a, b) => a.sortOrder - b.sortOrder).filter((m) => m.targetDate);
  for (const [index, milestone] of dated.entries()) {
    const target = new Date(milestone.targetDate as Date);
    const problem = milestoneBeforeFundingEnd(target, endDate);
    if (problem) return `Mốc "${milestone.title}": ${problem}`;
    const previous = dated[index - 1];
    if (previous && daysBetween(new Date(previous.targetDate as Date), target) <= 0) {
      return `Hạn của mốc "${milestone.title}" phải sau ngày hạn của mốc "${previous.title}".`;
    }
  }
  return null;
}

/**
 * Dời hạn các mốc chưa hoàn thành khi phát hành, giữ nguyên khoảng cách giữa chúng: dời đúng số ngày mà ngày
 * kết thúc bị lùi. Hồ sơ duyệt từ trước khi có quy tắc trên có thể còn mốc nằm trong thời gian gây quỹ: khi đó
 * dời thêm để mốc sớm nhất rơi vào ngày liền sau ngày kết thúc. Trả về số ngày đã dời (0 = không đổi).
 */
export function shiftMilestones<T extends ScheduledMilestone>(
  milestones: T[],
  previousEnd: Date,
  nextEnd: Date,
): { days: number; moved: T[] } {
  const moved = milestones.filter((m) => m.targetDate && !m.isCompleted);
  if (moved.length === 0) return { days: 0, moved: [] };
  const first = new Date(Math.min(...moved.map((m) => new Date(m.targetDate as Date).getTime())));
  const days = Math.max(0, daysBetween(previousEnd, nextEnd), daysBetween(first, nextEnd) + 1);
  if (days === 0) return { days: 0, moved: [] };
  for (const milestone of moved) {
    milestone.targetDate = new Date(new Date(milestone.targetDate as Date).getTime() + days * DAY_MS);
  }
  return { days, moved };
}
