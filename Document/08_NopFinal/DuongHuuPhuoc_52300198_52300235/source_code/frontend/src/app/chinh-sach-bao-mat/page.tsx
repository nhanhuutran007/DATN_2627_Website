import type { Metadata } from "next";
import Link from "next/link";

import { DocHeader } from "@/components/layout/DocHeader";
import { Icon, type IconName } from "@/components/ui/Icon";
import { fetchSupportContact, type SupportContact } from "@/lib/api/support";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("Chính sách quyền riêng tư"),
    description: t("Góp Mầm thu thập dữ liệu gì, lưu gì trên trình duyệt của bạn và bạn kiểm soát dữ liệu của mình ra sao."),
    alternates: { canonical: "/chinh-sach-bao-mat" },
  };
}

// Email liên hệ ở mục cuối do quản trị viên cập nhật: luôn đọc bản mới nhất.
export const dynamic = "force-dynamic";

async function loadContact(): Promise<SupportContact | null> {
  try {
    return await fetchSupportContact();
  } catch {
    return null;
  }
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

/** Mục lục: id khớp với id của từng section bên dưới. */
const SECTIONS = [
  { id: "thu-thap", title: "Dữ liệu chúng tôi thu thập" },
  { id: "su-dung", title: "Chúng tôi dùng dữ liệu để làm gì" },
  { id: "chia-se", title: "Chia sẻ với bên thứ ba" },
  { id: "trinh-duyet", title: "Dữ liệu lưu trên trình duyệt của bạn" },
  { id: "luot-xem", title: "Lượt xem dự án" },
  { id: "nhan-qua", title: "Thông tin nhận quà" },
  { id: "goi-y", title: "Gợi ý dự án theo sở thích" },
  { id: "chong-gian-lan", title: "Phòng chống gian lận" },
  { id: "bao-ve", title: "Bảo vệ tài khoản" },
  { id: "quyen", title: "Quyền của bạn" },
  { id: "lien-he", title: "Liên hệ" },
];

const SUMMARY: { icon: IconName; text: string }[] = [
  { icon: "shield", text: "Không bán dữ liệu, không cookie quảng cáo, không công cụ theo dõi của bên thứ ba." },
  { icon: "wallet", text: "Không lưu thông tin thẻ hay tài khoản bạn dùng để thanh toán." },
  { icon: "eye-off", text: "Ủng hộ ẩn danh thì tên bạn không hiện trên trang dự án và sổ cái." },
  { icon: "settings", text: "Bạn tự sửa, tắt gợi ý cá nhân hóa hoặc xóa tài khoản bất cứ lúc nào." },
];

export default async function PrivacyPolicyPage() {
  const t = await getT();
  const contact = await loadContact();
  const n = (id: string) => SECTIONS.findIndex((s) => s.id === id) + 1;
  const heading = (id: string) => {
    const section = SECTIONS.find((s) => s.id === id);
    return (
      <h2>
        <span className="doc-num">{n(id)}.</span> {t(section?.title ?? "")}
      </h2>
    );
  };

  return (
    <main className="legal-page">
      <DocHeader
        eyebrow={t("Chính sách")}
        title={t("Chính sách quyền riêng tư")}
        crumbs={[{ href: "/", label: "Trang chủ" }, { label: "Chính sách quyền riêng tư" }]}
      >
        <p className="doc-meta">{t("Cập nhật lần cuối: 15/12/2026")}</p>
      </DocHeader>

      <div className="container legal-layout">
        <aside className="legal-toc" aria-label={t("Mục lục")}>
          <p className="legal-toc-title">{t("Mục lục")}</p>
          <ol>
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{t(section.title)}</a>
              </li>
            ))}
          </ol>
        </aside>

        <article className="legal-article policy">
          <p className="legal-intro">
            {t("Chính sách này giải thích Góp Mầm thu thập những dữ liệu nào khi bạn dùng nền tảng, dùng chúng vào việc gì, chia sẻ với ai và bạn kiểm soát dữ liệu của mình ra sao.")}
          </p>

          <div className="legal-summary">
            <p className="legal-summary-title">{t("Tóm tắt")}</p>
            <ul>
              {SUMMARY.map((item) => (
                <li key={item.text}>
                  <Icon name={item.icon} size={18} />
                  <span>{t(item.text)}</span>
                </li>
              ))}
            </ul>
          </div>

          <section id="thu-thap">
            {heading("thu-thap")}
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
              <li>
                <strong>{t("Nhật ký thao tác:")}</strong> {t("thời điểm, loại thao tác và địa chỉ IP của các thao tác quan trọng như đăng nhập, đổi mật khẩu, thay đổi hay hủy cam kết.")}
              </li>
            </ul>
          </section>

          <section id="su-dung">
            {heading("su-dung")}
            <ul>
              <li>{t("Vận hành tài khoản, chiến dịch và các khoản cam kết của bạn.")}</li>
              <li>{t("Gửi email cần thiết: mã xác minh, mời thanh toán khi dự án đạt mục tiêu, hoàn tiền, thay đổi của dự án bạn ủng hộ.")}</li>
              <li>{t("Giữ minh bạch tài chính: sổ cái công khai chỉ hiện số tiền và tên người ủng hộ (hoặc “Ẩn danh”).")}</li>
              <li>{t("Phát hiện gian lận và bảo vệ người ủng hộ (mục 8).")}</li>
              <li>{t("Gợi ý dự án phù hợp, chỉ khi bạn đồng ý (mục 7).")}</li>
            </ul>
          </section>

          <section id="chia-se">
            {heading("chia-se")}
            <p>{t("Góp Mầm không bán hay cho thuê dữ liệu cá nhân. Chúng tôi chỉ gửi phần dữ liệu cần thiết cho các dịch vụ sau:")}</p>
            <div className="policy-table-wrap">
              <table className="policy-table">
                <thead>
                  <tr>
                    <th scope="col">{t("Bên nhận")}</th>
                    <th scope="col">{t("Dữ liệu")}</th>
                    <th scope="col">{t("Mục đích")}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>SePay</td>
                    <td>{t("Số tiền và mã thanh toán")}</td>
                    <td>{t("Xác nhận chuyển khoản khi bạn thanh toán cam kết.")}</td>
                  </tr>
                  <tr>
                    <td>{t("Dịch vụ gửi email")}</td>
                    <td>{t("Email và nội dung thông báo")}</td>
                    <td>{t("Gửi mã xác minh và email thông báo.")}</td>
                  </tr>
                  <tr>
                    <td>Google</td>
                    <td>{t("Mã tài khoản Google và email")}</td>
                    <td>{t("Đăng nhập bằng Google, khi bạn chọn cách này.")}</td>
                  </tr>
                  <tr>
                    <td>Google Gemini</td>
                    <td>{t("Nội dung câu hỏi bạn gõ vào hộp hỏi đáp")}</td>
                    <td>{t("Tạo câu trả lời cho hộp hỏi đáp. Góp Mầm không lưu lại hội thoại; đừng nhập thông tin cá nhân vào đây.")}</td>
                  </tr>
                  <tr>
                    <td>{t("Chủ dự án")}</td>
                    <td>{t("Thông tin nhận quà (mục 6)")}</td>
                    <td>{t("Gửi quà cho bạn.")}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section id="trinh-duyet">
            {heading("trinh-duyet")}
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
                      <td>{t(item.lifetime)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="luot-xem">
            {heading("luot-xem")}
            <p>
              {t("Mỗi lượt xem trang dự án được cộng vào số liệu theo ngày của dự án đó. Để không đếm trùng trong 30 phút, máy chủ dùng mã tài khoản (nếu bạn đã đăng nhập) hoặc một mã băm từ địa chỉ IP và trình duyệt; địa chỉ IP gốc không được lưu lại.")}
            </p>
          </section>

          <section id="nhan-qua">
            {heading("nhan-qua")}
            <p>
              {t("Khi chọn một mức quà, bạn cung cấp họ tên, số điện thoại và địa chỉ người nhận. Thông tin này chỉ chủ dự án đó và quản trị viên xem được để gửi quà, kể cả khi bạn ủng hộ ẩn danh; nó không xuất hiện trên sổ cái hay trang dự án.")}
            </p>
          </section>

          <section id="goi-y">
            {heading("goi-y")}
            <p>
              {t("Góp Mầm chỉ ghi nhận các dự án bạn xem để gợi ý cá nhân hóa khi bạn đã đăng nhập và bấm đồng ý. Bạn có thể tắt bất cứ lúc nào trong")} <Link href="/dashboard">{t("Trang quản lý")}</Link>{t("; khi tắt, lịch sử đã ghi sẽ bị xóa.")}
            </p>
          </section>

          <section id="chong-gian-lan">
            {heading("chong-gian-lan")}
            <p>
              {t("Để phát hiện tài khoản ảo cam kết cho chính dự án của mình, hệ thống đối chiếu địa chỉ IP trong nhật ký thao tác (180 ngày gần nhất), gồm dải mạng, quốc gia và nhà mạng suy ra từ IP, cùng số tài khoản ngân hàng giữa người ủng hộ và chủ dự án. Việc tra quốc gia và nhà mạng thực hiện ngay trên máy chủ, không gửi IP cho bên thứ ba. Kết quả chỉ quản trị viên xem được và chỉ là cảnh báo: mọi quyết định xử lý đều do quản trị viên đưa ra sau khi xem bằng chứng, không có hình phạt tự động.")}
            </p>
          </section>

          <section id="bao-ve">
            {heading("bao-ve")}
            <p>
              {t("Tài khoản bị tạm khóa sau nhiều lần đăng nhập sai liên tiếp, các thao tác quan trọng (xét duyệt, hoàn tiền, thay đổi vai trò…) được ghi vào nhật ký thao tác, và bạn có thể đăng xuất khỏi mọi thiết bị.")}
            </p>
          </section>

          <section id="quyen">
            {heading("quyen")}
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

          <section id="lien-he">
            {heading("lien-he")}
            <p>
              {t("Mọi câu hỏi về chính sách này hoặc yêu cầu liên quan đến dữ liệu của bạn, hãy gửi qua trang")} <Link href="/lien-he">{t("Liên hệ hỗ trợ")}</Link>
              {contact?.email ? (
                <>
                  {" "}{t("hoặc email")} <a href={`mailto:${contact.email}`}>{contact.email}</a>.
                </>
              ) : (
                "."
              )}
            </p>
          </section>
        </article>
      </div>
    </main>
  );
}
