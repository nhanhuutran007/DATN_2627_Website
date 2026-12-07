import type { Metadata } from "next";
import Link from "next/link";

import { PageBanner } from "@/components/layout/PageBanner";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Chính sách quyền riêng tư"),
    description: t("Góp Mầm thu thập dữ liệu gì, lưu gì trên trình duyệt của bạn và bạn kiểm soát dữ liệu của mình ra sao."),
    alternates: { canonical: "/chinh-sach-bao-mat" },
  };
}

type StorageItem = { key: string; where: string; purpose: string; lifetime: string };

/** Mọi thứ Góp Mầm ghi vào trình duyệt; giữ khớp với code trong `lib/api.ts`, `lib/api/campaign-stats.ts`, `features/privacy`. */
const BROWSER_STORAGE: StorageItem[] = [
  {
    key: "gopmam.accessToken, gopmam.refreshToken, gopmam.user",
    where: "localStorage",
    purpose: "Giữ phiên đăng nhập và tên hiển thị của bạn.",
    lifetime: "Xóa khi bạn đăng xuất.",
  },
  {
    key: "gopmam.viewedCampaigns",
    where: "sessionStorage",
    purpose: "Nhớ các dự án vừa xem để không đếm trùng lượt xem.",
    lifetime: "Mất khi đóng tab.",
  },
  {
    key: "gopmam.privacyNotice",
    where: "localStorage",
    purpose: "Ghi nhớ bạn đã xem thông báo quyền riêng tư.",
    lifetime: "Đến khi bạn xóa dữ liệu trang web.",
  },
];

export default async function PrivacyPolicyPage() {
  const t = await getT();
  return (
    <main>
      <PageBanner
        title={t("Chính sách quyền riêng tư")}
        crumbs={[{ href: "/", label: t("Trang chủ") }, { label: t("Chính sách quyền riêng tư") }]}
      >
        <p className="page-banner-lead">{t("Cập nhật ngày 17/11/2026.")}</p>
      </PageBanner>
      <div className="container block-tight policy">
        <section>
          <h2>{t("Dữ liệu chúng tôi thu thập")}</h2>
          <ul>
            <li>
              <strong>{t("Tài khoản:")}</strong> {t("họ tên, email, số điện thoại (nếu bạn nhập), ảnh đại diện. Mật khẩu chỉ được lưu dưới dạng băm, không ai đọc được mật khẩu gốc. Nếu đăng nhập bằng Google, chúng tôi lưu mã tài khoản Google và email để liên kết với tài khoản Góp Mầm.")}
            </li>
            <li>
              <strong>{t("Chiến dịch và nội dung:")}</strong> {t("hồ sơ chiến dịch, cập nhật tiến độ, chứng từ chi tiêu, bình luận và báo cáo vi phạm bạn gửi.")}
            </li>
            <li>
              <strong>{t("Giao dịch ủng hộ:")}</strong> {t("số tiền, thời gian, trạng thái và lời nhắn. Ủng hộ là cam kết trả sau: chỉ khi dự án đạt mục tiêu bạn mới thanh toán bằng chuyển khoản qua cổng SePay; Góp Mầm không lưu thông tin thẻ hay tài khoản dùng để thanh toán. Nếu một khoản đã chuyển khoản cần được hoàn (dự án bị dừng trước khi giải ngân), chúng tôi lưu ngân hàng, số tài khoản và tên chủ tài khoản bạn cung cấp để chuyển trả, và chỉ quản trị viên xem được.")}
            </li>
          </ul>
        </section>

        <section>
          <h2>{t("Dữ liệu lưu trên trình duyệt của bạn")}</h2>
          <p>
            {t("Góp Mầm không đặt cookie quảng cáo và không dùng công cụ phân tích hay theo dõi của bên thứ ba. Trang chỉ ghi các mục sau vào bộ nhớ trình duyệt:")}
          </p>
          <div className="policy-table-wrap">
            <table className="policy-table">
              <thead>
                <tr>
                  <th scope="col">{t("Tên")}</th>
                  <th scope="col">{t("Nơi lưu")}</th>
                  <th scope="col">{t("Mục đích")}</th>
                  <th scope="col">{t("Thời hạn")}</th>
                </tr>
              </thead>
              <tbody>
                {BROWSER_STORAGE.map((item) => (
                  <tr key={item.key}>
                    <td><code>{item.key}</code></td>
                    <td>{item.where}</td>
                    <td>{t(item.purpose)}</td>
                    <td>{item.lifetime}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2>{t("Lượt xem dự án")}</h2>
          <p>
            {t("Mỗi lượt xem trang dự án được cộng vào số liệu theo ngày của dự án đó. Để không đếm trùng trong 30 phút, máy chủ dùng mã tài khoản (nếu bạn đã đăng nhập) hoặc một mã băm từ địa chỉ IP và trình duyệt; địa chỉ IP gốc không được lưu lại.")}
          </p>
        </section>

        <section>
          <h2>{t("Thông tin nhận quà")}</h2>
          <p>
            {t("Khi chọn một mức quà, bạn cung cấp họ tên, số điện thoại và địa chỉ người nhận. Thông tin này chỉ chủ dự án đó và quản trị viên xem được để gửi quà, kể cả khi bạn ủng hộ ẩn danh; nó không xuất hiện trên sổ cái hay trang dự án.")}
          </p>
        </section>

        <section>
          <h2>{t("Gợi ý dự án theo sở thích")}</h2>
          <p>
            {t("Góp Mầm chỉ ghi nhận các dự án bạn xem để gợi ý cá nhân hóa khi bạn đã đăng nhập và bấm đồng ý. Bạn có thể tắt bất cứ lúc nào trong")} <Link href="/dashboard">{t("Trang quản lý")}</Link>{t("; khi tắt, lịch sử đã ghi sẽ bị xóa.")}
          </p>
        </section>

        <section>
          <h2>{t("Bảo vệ tài khoản")}</h2>
          <p>
            {t("Tài khoản bị tạm khóa sau nhiều lần đăng nhập sai liên tiếp, các thao tác quan trọng (xét duyệt, hoàn tiền, thay đổi vai trò…) được ghi vào nhật ký kiểm toán, và bạn có thể đăng xuất khỏi mọi thiết bị.")}
          </p>
        </section>

        <section>
          <h2>{t("Quyền của bạn")}</h2>
          <ul>
            <li>{t("Xem và sửa thông tin cá nhân trong")} <Link href="/ho-so">{t("Cài đặt tài khoản")}</Link>.</li>
            <li>{t("Rút lại đồng ý gợi ý cá nhân hóa trong")} <Link href="/dashboard">{t("Trang quản lý")}</Link>.</li>
            <li>{t("Xóa dữ liệu Góp Mầm trên trình duyệt bằng cách đăng xuất hoặc xóa dữ liệu trang web trong cài đặt trình duyệt.")}</li>
            <li>
              {t("Tự xóa tài khoản trong")} <Link href="/ho-so">{t("Cài đặt tài khoản")}</Link> {t("(cần mã xác minh qua email). Tài khoản được ẩn danh hóa: tên của bạn trên bình luận và danh sách ủng hộ được thay bằng “Người dùng đã xóa”, dữ liệu cá nhân phụ bị xóa. Góp Mầm vẫn giữ chứng từ giao dịch và một dấu vết đã mã hóa (không đọc ngược được) của email, số điện thoại, số tài khoản ngân hàng để giải quyết khiếu nại và chống lách lệnh cấm: tài khoản từng bị khóa vì vi phạm không thể đăng ký lại bằng các thông tin này.")}
            </li>
            <li>{t("Yêu cầu khóa tài khoản hoặc hỗ trợ khác qua kênh trên trang")} <Link href="/lien-he">{t("Liên hệ hỗ trợ")}</Link>.</li>
          </ul>
        </section>
      </div>
    </main>
  );
}
