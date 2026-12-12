import type { Translator } from "@/lib/i18n/translate";

/**
 * Thông báo được backend lưu sẵn bằng tiếng Việt (`notifications.title/message`), nên dịch ở giao diện
 * bằng cách khớp mẫu câu: mỗi mẫu là đúng câu gốc ở backend với chỗ điền `{tên}`; phần khớp được
 * (tên chiến dịch, số tiền, lý do… do người dùng nhập) giữ nguyên. Câu không khớp mẫu nào (dữ liệu cũ)
 * hiện nguyên văn. Giữ khớp với các chỗ gọi `notificationsService.notify` ở backend.
 */
export const NOTIFICATION_TEMPLATES = [
  // Trạng thái chiến dịch (backend/src/modules/campaigns/campaign-notifications.ts)
  "Chiến dịch đã được duyệt",
  "Chiến dịch \"{title}\" đã được duyệt. Vào Bảng điều khiển và bấm \"Phát hành\" khi bạn sẵn sàng mở gây quỹ — thời gian gây quỹ tính từ lúc phát hành.",
  "Chiến dịch được tiếp tục",
  "Chiến dịch \"{title}\" đã được mở lại và tiếp tục nhận ủng hộ.",
  "Chiến dịch bạn ủng hộ đã tiếp tục",
  "Chiến dịch \"{title}\" đã được mở lại sau thời gian tạm dừng.",
  "Chiến dịch đã được phát hành",
  "Chiến dịch \"{title}\" đã công khai và bắt đầu nhận ủng hộ.",
  "Chiến dịch chưa được duyệt",
  "Chiến dịch \"{title}\" chưa được duyệt. Lý do: {reason} Bạn có thể chỉnh sửa và gửi lại.",
  "Chiến dịch \"{title}\" chưa được duyệt. Bạn có thể chỉnh sửa và gửi lại.",
  "Chiến dịch cần bổ sung thông tin",
  "Quản trị viên cần bạn bổ sung thông tin cho chiến dịch \"{title}\". Lý do: {reason}",
  "Quản trị viên cần bạn bổ sung thông tin cho chiến dịch \"{title}\".",
  "Chiến dịch bị tạm dừng",
  "Chiến dịch \"{title}\" đã bị tạm dừng nhận ủng hộ. Lý do: {reason}",
  "Chiến dịch \"{title}\" đã bị tạm dừng nhận ủng hộ.",
  "Chiến dịch bạn ủng hộ bị tạm dừng",
  "Chiến dịch \"{title}\" tạm dừng nhận ủng hộ trong lúc quản trị viên xem xét.",
  "Chiến dịch đạt mục tiêu",
  "Chiến dịch \"{title}\" đã kết thúc và đạt mục tiêu gây quỹ. Hãy tiếp tục báo cáo tiến độ cho người ủng hộ.",
  "Chiến dịch bạn ủng hộ đã đạt mục tiêu",
  "Chiến dịch \"{title}\" đã kết thúc và đạt mục tiêu. Khoản cam kết của bạn sẽ được trừ tiền từ phương thức đã lưu. Cảm ơn bạn đã đồng hành!",
  "Chiến dịch kết thúc chưa đạt mục tiêu",
  "Chiến dịch \"{title}\" đã hết hạn nhưng chưa đạt mục tiêu gây quỹ. Theo nguyên tắc tất cả hoặc không, các khoản cam kết được hủy và người ủng hộ không bị trừ tiền.",
  "Chiến dịch bạn ủng hộ đã kết thúc",
  "Chiến dịch \"{title}\" đã hết hạn nhưng chưa đạt mục tiêu. Khoản cam kết của bạn được hủy, bạn không bị trừ tiền.",
  "Chiến dịch đã đóng",
  "Chiến dịch \"{title}\" đã được đóng.",
  // Chủ dự án tự hủy, dự án sắp ra mắt mở gây quỹ (campaigns.service.ts)
  "Bạn đã hủy chiến dịch",
  "Chiến dịch \"{title}\" đã được hủy. {n} khoản cam kết sẽ tự hủy trong vài phút và người ủng hộ được thông báo là không bị trừ tiền.",
  "Chiến dịch \"{title}\" đã được hủy.",
  "Dự án bạn chờ đã mở gây quỹ",
  "\"{title}\" đã chính thức mở gây quỹ. Ủng hộ sớm giúp dự án có đà ngay từ những ngày đầu.",
  // Tài khoản nhận tiền / tài khoản ngân hàng (campaign-payout.service.ts, user-bank-account.service.ts)
  "Đã lưu tài khoản nhận tiền",
  "Đã đổi tài khoản nhận tiền",
  "Tài khoản nhận tiền của “{title}” là {account}.",
  "Đã lưu tài khoản ngân hàng",
  "Đã đổi tài khoản ngân hàng",
  "Đã xóa tài khoản ngân hàng",
  "Tài khoản ngân hàng của bạn trên Góp Mầm là {account}.",
  "Tài khoản {account} đã bị xóa khỏi hồ sơ của bạn.",
  // Bình luận (comments.service.ts)
  "Chủ dự án đã trả lời bạn",
  "Có người trả lời bình luận của bạn",
  "{name} trả lời trong chiến dịch \"{title}\": {excerpt}",
  "Có câu hỏi mới về chiến dịch",
  "Có bình luận mới về chiến dịch",
  "{name} trong chiến dịch \"{title}\": {excerpt}",
  "Bình luận của bạn đã bị ẩn",
  "Bình luận trong chiến dịch \"{title}\" đã bị quản trị viên ẩn. Lý do: {reason}",
  // Cam kết và thanh toán (donations.service.ts, pledge-settlement.service.ts)
  "Dự án đã đạt mục tiêu — mời bạn thanh toán",
  "Chiến dịch \"{title}\" đã đạt mục tiêu! Vui lòng thanh toán khoản cam kết {amount} bằng QR SePay trước {date}. Quá hạn, cam kết sẽ tự hủy.",
  "Sắp hết hạn thanh toán cam kết",
  "Khoản cam kết {amount} cho \"{title}\" cần thanh toán trước {date}, nếu không sẽ tự hủy.",
  "Khoản cam kết đã bị hủy",
  "Khoản cam kết {amount} cho \"{title}\" chưa được thanh toán sau {n} ngày nên đã tự hủy. Bạn không bị trừ tiền.",
  "Dự án bạn ủng hộ đã bị hủy",
  "Dự án bạn ủng hộ đã bị đình chỉ",
  "Góp Mầm đã đình chỉ chiến dịch \"{title}\" (lý do: {reason}) nên khoản cam kết {amount} của bạn đã được hủy, bạn không cần thanh toán nữa. Nếu đã chuyển khoản, bạn sẽ được hoàn tiền.",
  "Chiến dịch \"{title}\" đã bị hủy nên khoản cam kết {amount} của bạn đã được hủy, bạn không cần thanh toán nữa. Nếu đã chuyển khoản, bạn sẽ được hoàn tiền.",
  "Chủ dự án đã hủy chiến dịch \"{title}\" (lý do: {reason}) nên khoản cam kết {amount} của bạn đã được hủy. Không có khoản tiền nào bị trừ.",
  "Bạn không bị trừ tiền",
  "Chiến dịch \"{title}\" không đạt mục tiêu nên khoản cam kết {amount} của bạn đã được hủy. Không có khoản tiền nào bị trừ.",
  "Không trừ được tiền cho khoản cam kết {amount} của chiến dịch \"{title}\" sau {n} ngày nên khoản này đã bị hủy. Bạn không bị trừ tiền.",
  "Khoản cam kết {amount} của bạn đã bị quản trị viên hủy do có dấu hiệu bất thường. Bạn không bị trừ tiền.",
  "Đã trừ tiền khoản ủng hộ",
  "Chiến dịch \"{title}\" đã đạt mục tiêu nên khoản cam kết {amount} của bạn vừa được trừ tiền. Cảm ơn bạn!",
  "Chưa trừ được tiền khoản ủng hộ",
  "Chiến dịch \"{title}\" đã đạt mục tiêu nhưng chưa trừ được {amount}. Vui lòng thử thanh toán lại trước {date}, nếu không khoản cam kết sẽ bị hủy.",
  "Đã ghi nhận cam kết ủng hộ",
  "Cam kết {amount} cho chiến dịch \"{title}\" đã được ghi nhận, bạn CHƯA phải trả tiền. Nếu chiến dịch đạt mục tiêu khi kết thúc ngày {date}, bạn sẽ nhận thông báo thanh toán bằng QR SePay (có {n} ngày để trả); không đạt thì không phát sinh thanh toán.",
  "Ủng hộ thành công",
  "Khoản ủng hộ {amount} cho chiến dịch \"{title}\" đã được xác nhận.",
  "Bổ sung tài khoản để nhận hoàn tiền",
  "Khoản ủng hộ sẽ được hoàn",
  "Chiến dịch \"{title}\" đã dừng trước khi giải ngân. Hệ thống đã tạo hồ sơ hoàn {amount} cho bạn — vui lòng bổ sung tài khoản ngân hàng nhận hoàn ở biên nhận.",
  "Chiến dịch \"{title}\" đã dừng trước khi giải ngân. Hệ thống đã tạo hồ sơ hoàn {amount} cho bạn, quản trị viên sẽ xử lý sớm.",
  // Ủng hộ mới gộp theo chiến dịch (notifications.service.ts)
  "Có khoản ủng hộ mới",
  "Chiến dịch \"{title}\" vừa nhận {amount} (đã xác nhận).",
  "Có {n} khoản ủng hộ mới",
  "Chiến dịch \"{title}\" đã nhận {n} khoản ủng hộ mới, tổng {amount} (đã xác nhận).",
  // Giải ngân, hoàn tiền (disbursements.service.ts, finance.service.ts)
  "Đã giải ngân tiền gây quỹ",
  "Góp Mầm đã chuyển {amount} ({n} khoản ủng hộ) của \"{title}\" về {account} — mã giao dịch {reference}.",
  "Yêu cầu hoàn tiền chưa được chấp nhận",
  "Quản trị viên đã xem xét và chưa chấp nhận yêu cầu hoàn tiền. Lý do: {reason}",
  "Khoản ủng hộ đã được hoàn",
  "Khoản {amount} cho chiến dịch \"{title}\" đã được hoàn bằng chuyển khoản về tài khoản bạn cung cấp (mã giao dịch {reference}).",
  "Khoản {amount} cho chiến dịch \"{title}\" đã được hoàn qua cổng thanh toán.",
  "Một khoản ủng hộ đã được hoàn",
  "Chiến dịch \"{title}\" vừa hoàn {amount} cho người ủng hộ; số tiền đã huy động được cập nhật.",
  // Theo dõi, báo cáo vi phạm (follows.service.ts, moderation.service.ts)
  "Dự án bạn theo dõi sắp kết thúc",
  "\"{title}\" chỉ còn khoảng {n} giờ gây quỹ. Ủng hộ ngay nếu bạn muốn đồng hành cùng dự án.",
  "Kết quả xử lý báo cáo vi phạm",
  "Báo cáo vi phạm của bạn đã được xử lý. Cảm ơn bạn đã giúp cộng đồng minh bạch hơn.",
  "Báo cáo vi phạm của bạn đã được xử lý; chiến dịch liên quan đang tạm dừng để xem xét. Cảm ơn bạn đã giúp cộng đồng minh bạch hơn.",
  "Sau khi xem xét, quản trị viên chưa ghi nhận vi phạm trong báo cáo của bạn. Cảm ơn bạn đã giúp cộng đồng minh bạch hơn.",
  // Tổ chức và cộng tác viên (organizations.service.ts, organization-members.service.ts)
  "Tổ chức đã được xác minh: {name}",
  "Trang tổ chức đã hiển thị công khai và mọi người có thể bắt đầu gây quỹ cho tổ chức của bạn.",
  "Hồ sơ tổ chức cần bổ sung: {name}",
  "Quản trị viên cần thêm thông tin để xác minh tổ chức. Xem ghi chú và cập nhật hồ sơ.",
  "Hồ sơ tổ chức chưa được chấp nhận: {name}",
  "Hồ sơ đăng ký tổ chức không đạt yêu cầu xác minh. Xem lý do trong trang tổ chức của bạn.",
  "Tổ chức tạm ngưng nhận gây quỹ: {name}",
  "Trang tổ chức tạm ẩn, không nhận chiến dịch mới và các dự án đang gây quỹ của tổ chức được tạm dừng (thời gian tạm dừng được bù khi mở lại). Xem lý do trong trang tổ chức của bạn.",
  "Tổ chức đã bị thu hồi xác minh: {name}",
  "Góp Mầm đã thu hồi xác minh của tổ chức. Các dự án mang danh tổ chức bị đình chỉ hoặc từ chối, cam kết của người ủng hộ được hủy và không ai bị trừ tiền.",
  "Bạn là người đại diện mới của tổ chức",
  "Bạn không còn là người đại diện của tổ chức",
  "Lời mời cộng tác tổ chức",
  "{name} mời bạn làm cộng tác viên \"{role}\" của tổ chức \"{org}\". Mở trang Tổ chức của tôi để chấp nhận hoặc từ chối.",
  "Cộng tác viên đã rời tổ chức",
  "{name} đã rời vị trí \"{role}\" của tổ chức \"{org}\".",
  "Lời mời cộng tác đã bị thu hồi",
  "Người đại diện tổ chức \"{org}\" đã thu hồi lời mời bạn làm cộng tác viên \"{role}\".",
  "Bạn không còn là cộng tác viên",
  "Người đại diện tổ chức \"{org}\" đã gỡ bạn khỏi vị trí cộng tác viên \"{role}\". Bạn không còn quyền với tổ chức và các chiến dịch của tổ chức.",
  "Cộng tác viên đã nhận lời",
  "{name} đã nhận lời làm \"{role}\" của tổ chức \"{org}\".",
  "Lời mời cộng tác bị từ chối",
  "{name} đã từ chối lời mời làm \"{role}\" của tổ chức \"{org}\".",
  // Bài cập nhật (posts.service.ts)
  "{name} đã trả lời bình luận của bạn",
  "Trong \"Cập nhật #{n}: {post}\" của chiến dịch \"{title}\": {excerpt}",
  "Người ủng hộ hỏi thêm ở \"Cập nhật #{n}\"",
  "Có bình luận mới ở \"Cập nhật #{n}\"",
  "Cập nhật #{n}: {post}",
  "Chiến dịch \"{title}\" vừa đăng bài cập nhật mới dành riêng cho người ủng hộ.",
  "Chiến dịch \"{title}\" vừa đăng bài cập nhật mới.",
  // Mốc và tiến độ (milestone-overdue.service.ts, progress.service.ts)
  "Mốc công việc đã quá hạn",
  "Mốc \"{milestone}\" của chiến dịch \"{title}\" đã quá hạn {n} ngày. Hãy đăng cập nhật giải trình hoặc đổi hạn kèm lý do — trang dự án đang hiển thị \"Chậm tiến độ\".",
  "Dự án bạn ủng hộ thay đổi kế hoạch",
  "Chiến dịch \"{title}\" đổi {changes} của mốc \"{milestone}\". Lý do: {reason}",
  "Dự án bạn ủng hộ vừa hoàn thành một mốc",
  "Chiến dịch \"{title}\" đã hoàn thành mốc \"{milestone}\".",
  "Có báo cáo tiến độ mới",
  "Chiến dịch \"{title}\" vừa cập nhật tiến độ mốc \"{milestone}\".",
  // Câu của phiên bản cũ vẫn còn trong dữ liệu (hoàn tiền tự động khi không đạt mục tiêu, duyệt cũ)
  "Chiến dịch \"{title}\" không đạt mục tiêu. Hệ thống đã tạo yêu cầu hoàn {amount} cho bạn, quản trị viên sẽ xử lý sớm.",
  "Chiến dịch \"{title}\" không đạt mục tiêu. Hệ thống đã tạo yêu cầu hoàn {amount} cho bạn — vui lòng bổ sung tài khoản ngân hàng nhận hoàn ở biên nhận.",
  "Chiến dịch \"{title}\" đã được quản trị viên duyệt và sẽ sớm được phát hành.",
  "Chiến dịch \"{title}\" đã hết hạn nhưng chưa đạt mục tiêu gây quỹ.",
  "Chiến dịch \"{title}\" đã hết hạn nhưng chưa đạt mục tiêu.",
] as const;

/**
 * Đoạn backend nối vào cuối câu (tùy trường hợp): tách ra dịch riêng rồi ghép lại, để không phải
 * liệt kê mọi tổ hợp câu chính + đoạn cuối.
 */
export const NOTIFICATION_SUFFIXES = [
  " Cảm ơn bạn!",
  " Phần quà: {reward}.",
  " Mức quà bạn chọn vừa hết suất nên khoản ủng hộ được ghi nhận không kèm quà.",
  " Nếu không phải bạn thực hiện, hãy đổi mật khẩu và liên hệ Góp Mầm ngay.",
  " Ghi chú: {notes}",
  " Bạn đã bỏ {n} cam kết không thanh toán nên tài khoản đã bị khóa và các cam kết còn lại bị hủy. Liên hệ quản trị viên Góp Mầm nếu muốn mở lại.",
  " Bạn đã bỏ {n} cam kết nên từ nay chỉ giữ được 1 cam kết chưa thanh toán cùng lúc. Bỏ thêm {left} lần nữa, tài khoản sẽ bị khóa.",
  " Lưu ý: bỏ nhiều cam kết sẽ bị giới hạn rồi khóa tài khoản. Mỗi cam kết bạn thanh toán đủ sẽ xóa bớt một lần bỏ.",
] as const;

/** Các phần của `{changes}` khi chủ dự án đổi hạn / ngân sách của mốc (progress.service.ts). */
export const MILESTONE_CHANGE_PARTS = ["hạn từ {from} sang {to}", "ngân sách từ {from} sang {to}"] as const;

type Pattern = { template: string; regex: RegExp; keys: string[] };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compile(template: string, anchorStart: boolean): Pattern {
  const keys: string[] = [];
  const body = template
    .split(/(\{\w+\})/)
    .map((part) => {
      const key = /^\{(\w+)\}$/.exec(part)?.[1];
      if (!key) return escape(part);
      keys.push(key);
      return "([\\s\\S]*?)";
    })
    .join("");
  return { template, regex: new RegExp(`${anchorStart ? "^" : ""}${body}$`), keys };
}

const FULL = NOTIFICATION_TEMPLATES.map((template) => compile(template, true));
const SUFFIX = NOTIFICATION_SUFFIXES.map((template) => compile(template, false));
const CHANGE_PARTS = MILESTONE_CHANGE_PARTS.map((template) => compile(template, true));

function fill(pattern: Pattern, match: RegExpExecArray, t: Translator): string {
  const params: Record<string, string> = {};
  pattern.keys.forEach((key, index) => {
    const value = match[index + 1];
    params[key] = key === "changes" ? translateChanges(value, t) : value;
  });
  return t(pattern.template, params);
}

function translateChanges(value: string, t: Translator): string {
  return value
    .split(", ")
    .map((part) => {
      for (const pattern of CHANGE_PARTS) {
        const match = pattern.regex.exec(part);
        if (match) return fill(pattern, match, t);
      }
      return part;
    })
    .join(", ");
}

function translateOrNull(text: string, t: Translator, depth = 0): string | null {
  for (const pattern of FULL) {
    const match = pattern.regex.exec(text);
    if (match) return fill(pattern, match, t);
  }
  if (depth >= 3) return null;
  for (const pattern of SUFFIX) {
    const match = pattern.regex.exec(text);
    if (!match) continue;
    const head = translateOrNull(text.slice(0, match.index), t, depth + 1);
    if (head !== null) return head + fill(pattern, match, t);
  }
  return null;
}

/** Tiêu đề hoặc nội dung thông báo theo ngôn ngữ đang chọn; không khớp mẫu thì thử từ điển rồi giữ nguyên. */
export function notificationText(text: string, t: Translator): string {
  return translateOrNull(text, t) ?? t(text);
}
