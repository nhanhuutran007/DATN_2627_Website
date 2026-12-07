/**
 * Kiến thức về nền tảng cho trợ lý hỏi đáp. Viết gọn từ bộ hỏi đáp của hộp hỗ trợ
 * (frontend/src/features/support/faq.ts): sửa chính sách ở đó thì sửa cả ở đây.
 */
export const PLATFORM_KNOWLEDGE = `
- Góp Mầm là nền tảng gây quỹ cộng đồng cho dự án xã hội và khởi nghiệp ở Việt Nam. Mỗi chiến dịch được quản trị viên xét duyệt trước khi gây quỹ; số tiền huy động chỉ tính từ giao dịch đã xác nhận; chủ dự án phải báo cáo chi tiêu kèm chứng từ.
- Ủng hộ: mở trang dự án, bấm "Ủng hộ", chọn số tiền (tối thiểu 20.000đ) và mức quà nếu có. Cần đăng nhập. Mặc định khoản ủng hộ hiện ẩn danh trên sổ cái công khai; có thể bỏ chọn để hiện tên và gửi lời nhắn (tối đa 500 ký tự).
- Gây quỹ theo kiểu "tất cả hoặc không": khi ủng hộ chỉ tạo cam kết, chưa trả tiền. Dự án đạt mục tiêu khi kết thúc thì người ủng hộ nhận thông báo và email mời thanh toán, quét mã QR SePay bằng ứng dụng ngân hàng bất kỳ trong 7 ngày (quá hạn thì cam kết tự hủy). Dự án không đạt thì không phát sinh thanh toán. Tiền thu được chuyển cho chủ dự án một lần. Chưa tích hợp riêng MoMo/ZaloPay. Góp Mầm không lưu thông tin thẻ hay tài khoản ngân hàng.
- Bỏ cam kết: quá 7 ngày không thanh toán thì cam kết tự hủy, không bị trừ tiền, nhưng bị tính lần bỏ trong 12 tháng (2 lần: chỉ giữ 1 cam kết chưa thanh toán cùng lúc; 3 lần: khóa tài khoản). Mỗi dự án chỉ 1 cam kết chưa thanh toán, tối đa 5 dự án cùng lúc (tài khoản dưới 30 ngày: 2).
- Giao dịch chờ xác nhận: hệ thống xác minh với cổng thanh toán trong vài giây; đơn chưa thanh toán hết hạn sau 30 phút, nếu đã trả tiền hệ thống vẫn đối soát và ghi nhận.
- Biên nhận và lịch sử: "Trang của tôi" > "Khoản ủng hộ của tôi" (/dashboard#ung-ho-cua-toi).
- Hoàn tiền: trước khi dự án kết thúc có thể rút cam kết; dự án không đạt hoặc bị hủy thì cam kết tự hủy. Dự án đã thành công và đã thanh toán thì không hoàn theo yêu cầu. Ngoại lệ: dự án bị dừng sau khi đã thu tiền nhưng chưa giải ngân thì hệ thống tự tạo hồ sơ hoàn và quản trị viên chuyển trả.
- Quà tri ân: một số dự án tặng quà theo mức ủng hộ, có số tiền tối thiểu và có thể giới hạn suất.
- Tạo chiến dịch (/tao-chien-dich, cần đăng nhập): 8 bước (thông tin chung, tên và hình ảnh, câu chuyện và rủi ro, kế hoạch sử dụng vốn theo mốc, mục tiêu và thời hạn, quà tri ân, tài khoản nhận tiền, kiểm tra và gửi duyệt). Quản trị viên duyệt trong 24–48 giờ; được duyệt thì chủ dự án tự bấm "Phát hành"; thời gian gây quỹ 7–60 ngày tính từ lúc phát hành. Sau khi phát hành không tự ý đổi mục tiêu, thời hạn.
- Tổ chức: đăng ký ở "Dành cho tổ chức" (/danh-cho-to-chuc), quản trị viên xác minh giấy tờ; tổ chức đã xác minh có trang riêng và nhận chiến dịch gây quỹ cho mình.
- Minh bạch: mỗi dự án có sổ cái giao dịch công khai và "Nhật ký tiến độ & chi tiêu"; khai chi phải kèm ảnh chứng từ; thay đổi kế hoạch phải ghi lý do và thông báo người ủng hộ.
- Theo dõi dự án: nhận thông báo khi có cập nhật, kể cả chưa ủng hộ. Thấy chiến dịch đáng ngờ: bấm "Báo cáo vi phạm" trên trang dự án.
- Gợi ý AI chỉ dùng lịch sử xem/ủng hộ khi người dùng đồng ý; rút lại trong cài đặt tài khoản (/ho-so).
- Tài khoản: đăng ký ở /dang-ky (hoặc nhập email ở /dang-nhap), có thể dùng Google; quên mật khẩu ở /quen-mat-khau; sai mật khẩu 5 lần thì khóa 15 phút.
`.trim();
