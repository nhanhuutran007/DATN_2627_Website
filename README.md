<div align="center">

# GÓP MẦM

### Xây dựng nền tảng gây quỹ cộng đồng Góp Mầm ứng dụng Gradient Boosting dự đoán kết quả chiến dịch, phát hiện giao dịch bất thường và gợi ý dự án theo phương pháp lai

_Nền tảng gây quỹ cộng đồng cho các dự án xã hội và khởi nghiệp, tích hợp AI hỗ trợ ra quyết định_

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs)
![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.12-009688?logo=fastapi)
![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?logo=mysql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker_Compose-2496ED?logo=docker&logoColor=white)
![Terraform](https://img.shields.io/badge/Terraform-AWS-7B42BC?logo=terraform)

</div>

---

## Thông tin đồ án

| Mục                      | Nội dung                                                                |
| ------------------------ | ----------------------------------------------------------------------- |
| **Tên đề tài**           | Xây dựng nền tảng gây quỹ cộng đồng Góp Mầm ứng dụng Gradient Boosting dự đoán kết quả chiến dịch, phát hiện giao dịch bất thường và gợi ý dự án theo phương pháp lai |
| **Mã đề tài**            | DATN_2627                                                               |
| **Loại đồ án**           | Đồ án tốt nghiệp                                                        |
| **Sinh viên thực hiện**  | Trần Hữu Nhân, Nguyễn Nhật Hào                                          |
| **Giảng viên hướng dẫn** | _ThS. Dương Hữu Phước_                                                  |
| **Đơn vị**               | _Khoa Công nghệ thông tin , TDTU _                                      |
| **Năm thực hiện**        | 2026                                                                    |

---

## Mục lục

1. [Giới thiệu đề tài](#1-giới-thiệu-đề-tài)
2. [Mục tiêu](#2-mục-tiêu)
3. [Đối tượng và phạm vi](#3-đối-tượng-và-phạm-vi)
4. [Tác nhân và nhu cầu sử dụng](#4-tác-nhân-và-nhu-cầu-sử-dụng)
5. [Chức năng hệ thống](#5-chức-năng-hệ-thống)
6. [Quy trình nghiệp vụ trọng tâm](#6-quy-trình-nghiệp-vụ-trọng-tâm)
7. [Các mô-đun trí tuệ nhân tạo](#7-các-mô-đun-trí-tuệ-nhân-tạo)
8. [Kiến trúc và công nghệ](#8-kiến-trúc-và-công-nghệ)
9. [Thiết kế cơ sở dữ liệu](#9-thiết-kế-cơ-sở-dữ-liệu)
10. [Bảo mật và yêu cầu phi chức năng](#10-bảo-mật-và-yêu-cầu-phi-chức-năng)
11. [Cài đặt và chạy hệ thống](#11-cài-đặt-và-chạy-hệ-thống)
12. [Kiểm thử](#12-kiểm-thử)
13. [Triển khai](#13-triển-khai)
14. [Cấu trúc mã nguồn](#14-cấu-trúc-mã-nguồn)
15. [Kết quả, hạn chế và hướng phát triển](#15-kết-quả-hạn-chế-và-hướng-phát-triển)
16. [Tài liệu liên quan](#16-tài-liệu-liên-quan)

---

## 1. Giới thiệu đề tài

### 1.1. Bối cảnh

Gây quỹ cộng đồng (crowdfunding) là phương thức huy động nguồn lực giàu tiềm năng cho các nhóm khởi nghiệp, tổ chức xã hội, câu lạc bộ sinh viên và cá nhân có sáng kiến phục vụ cộng đồng. Thay vì phụ thuộc vào một nhà đầu tư lớn, chủ dự án trình bày ý tưởng trên nền tảng trực tuyến, đặt mục tiêu tài chính và tiếp cận nhiều người ủng hộ. Mô hình này vừa tạo nguồn vốn, vừa giúp kiểm chứng nhu cầu thị trường và lan tỏa giá trị xã hội của dự án.

### 1.2. Vấn đề đặt ra

Các nền tảng gây quỹ thông thường còn tồn tại một số hạn chế:

- **Người tài trợ** khó tìm được dự án thực sự phù hợp khi số lượng chiến dịch ngày càng lớn.
- **Chủ dự án** thiếu công cụ đánh giá chất lượng hồ sơ và khả năng đạt mục tiêu trước khi phát hành.
- **Ban quản trị** phải xử lý rủi ro từ thông tin sai lệch, giao dịch bất thường và chiến dịch có dấu hiệu gian lận.
- **Việc sử dụng quỹ** sau khi gây quỹ thiếu minh bạch, làm giảm niềm tin của cộng đồng.

### 1.3. Hướng giải quyết

Đề tài xây dựng nền tảng **Góp Mầm**, hỗ trợ toàn bộ vòng đời của một chiến dịch: khởi tạo và xét duyệt hồ sơ, kêu gọi tài trợ, thanh toán, cập nhật tiến độ, minh bạch nguồn quỹ và báo cáo. Ngoài cá nhân và nhóm khởi nghiệp, nền tảng còn cho phép **tổ chức xã hội đã được xác minh** (quỹ, tổ chức phi lợi nhuận, doanh nghiệp xã hội…) có trang riêng để cộng đồng gây quỹ thay cho họ. Điểm nổi bật là ba mô-đun AI độc lập, đóng vai trò **hỗ trợ ra quyết định** (không tự động kết luận) cho từng nhóm người dùng.

---

## 2. Mục tiêu

**Mục tiêu tổng quát:** Phân tích, thiết kế và triển khai một hệ thống web gây quỹ cộng đồng có quy mô phù hợp với đồ án tốt nghiệp, hoạt động theo kiến trúc nhiều lớp với các mô-đun AI độc lập; thể hiện được quy trình nghiệp vụ hoàn chỉnh, giao diện thân thiện, dữ liệu có khả năng truy vết và kết quả AI có thể đo lường.

**Mục tiêu cụ thể:**

1. Xây dựng cổng thông tin cho phép khám phá, tìm kiếm, theo dõi và tài trợ các dự án xã hội hoặc khởi nghiệp.
2. Cung cấp không gian quản lý để chủ dự án tạo hồ sơ chiến dịch, gửi xét duyệt, theo dõi số tiền đã nhận và cập nhật tiến độ sử dụng quỹ; cho phép tổ chức xã hội đăng ký, được xác minh và nhận gây quỹ từ cộng đồng.
3. Xây dựng quy trình kiểm duyệt và bảng điều khiển quản trị: người dùng, chiến dịch, tổ chức, giao dịch, báo cáo vi phạm và cảnh báo rủi ro.
4. Phát triển hệ thống gợi ý dự án dựa trên sở thích và hành vi của người dùng.
5. Xây dựng mô hình dự đoán xác suất chiến dịch đạt mục tiêu.
6. Phát hiện hành vi bất thường bằng cách kết hợp luật nghiệp vụ với học máy, cung cấp cảnh báo kèm bằng chứng thay vì tự động kết luận gian lận.
7. Đánh giá hệ thống theo tiêu chí phần mềm (đúng chức năng, bảo mật, khả dụng) và tiêu chí mô hình AI (độ chính xác, khả năng xếp hạng, tỷ lệ cảnh báo sai).

---

## 3. Đối tượng và phạm vi

**Đối tượng nghiên cứu:** quy trình gây quỹ cộng đồng theo mô hình nhận tài trợ trực tuyến; dữ liệu chiến dịch và hành vi người dùng; các phương pháp học máy cho bài toán gợi ý, phân loại và phát hiện bất thường.

| Trong phạm vi                                                  | Ngoài phạm vi                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Website responsive dùng được trên máy tính và thiết bị di động | Ứng dụng di động native                                                  |
| Toàn bộ vòng đời chiến dịch, từ bản nháp đến kết thúc          | Ký quỹ, giải ngân tự động cho chủ dự án/tổ chức (yêu cầu pháp lý với trung gian thanh toán) |
| Cam kết trước, trả tiền sau qua cổng **SePay** (QR chuyển khoản), IPN có xác thực; thanh toán thử khi chưa cấu hình SePay | Lưu trữ thông tin thẻ ngân hàng                                          |
| Ba mô-đun AI: gợi ý, dự đoán, phát hiện gian lận               | eKYC / xác thực danh tính pháp lý chuyên sâu                             |
| Xác minh tổ chức bằng giấy phép do quản trị viên đối chiếu     | Tra cứu tự động cơ sở dữ liệu đăng ký tổ chức của cơ quan nhà nước       |
| Kiểm duyệt có con người tham gia (human-in-the-loop)           | AI tự động khóa, từ chối hoặc xóa                                        |

---

## 4. Tác nhân và nhu cầu sử dụng

| Tác nhân           | Nhu cầu và quyền chính                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Khách truy cập** | Xem, tìm kiếm, lọc dự án; xem số liệu gây quỹ công khai; đăng ký tài khoản.                                                                     |
| **Người tài trợ**  | Nhận gợi ý cá nhân hóa; tài trợ; xem lịch sử giao dịch và tiến độ sử dụng quỹ; báo cáo vi phạm.                                                 |
| **Người tạo dự án** | Soạn và chỉnh sửa chiến dịch; **xác minh người tạo** (email, họ tên pháp lý, số điện thoại, đồng ý điều khoản) trước khi gửi xét duyệt; theo dõi số liệu; công bố cập nhật và mốc tiến độ. Không phải vai trò chọn lúc đăng ký: cùng một tài khoản vừa tài trợ vừa tạo dự án được. |
| **Người đại diện tổ chức** | Đăng ký hồ sơ tổ chức kèm ảnh giấy phép; bổ sung khi được yêu cầu; cập nhật logo, sứ mệnh, liên hệ; theo dõi các chiến dịch gây quỹ cho tổ chức. Là một tài khoản người dùng bình thường, không phải vai trò riêng. |
| **Quản trị viên**  | Xét duyệt, thu hồi duyệt, tạm dừng, đình chỉ và kết thúc chiến dịch; xác minh tổ chức; quản lý tài khoản (khóa/mở, đổi vai trò, xóa tài khoản chưa hoạt động); xử lý báo cáo vi phạm; xem cảnh báo rủi ro AI; tra cứu nhật ký kiểm toán; sao lưu/khôi phục dữ liệu. |
| **Hệ thống ngoài** | Cổng thanh toán SePay, trợ lý AI (Gemini API), dịch vụ email, lưu trữ tệp, đăng nhập Google. Được đóng gói qua interface để thay nhà cung cấp mà không ảnh hưởng nghiệp vụ lõi. |

Vai trò trong hệ thống chỉ có `user` và `admin` (như Kickstarter: một loại tài khoản cho cả người tài trợ lẫn người tạo dự án). Khác biệt giữa hai tác nhân nằm ở **xác minh người tạo** (điều kiện gửi duyệt dự án) và ở hoạt động thật của tài khoản: nhãn "Người tạo dự án"/"Người ủng hộ" tính từ dữ liệu, quyền quản lý dự án kiểm tra theo quyền sở hữu từng dự án. Người dùng **không thể tự đăng ký vai trò `admin`**.

---

## 5. Chức năng hệ thống

| Nhóm chức năng             | Nội dung đã triển khai                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Trạng thái |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------: |
| **Tài khoản & phân quyền** | Đăng ký, đăng nhập JWT (access + refresh token), phân quyền theo vai trò và quyền sở hữu, trang hồ sơ cá nhân `/ho-so` (ảnh đại diện, liên hệ), đăng xuất phía server (thu hồi token theo `jti`) và đăng xuất khỏi mọi thiết bị, **mỗi tài khoản chỉ một phiên đăng nhập** (đăng nhập ở máy mới thì máy cũ bị đăng xuất kèm thông báo lý do), khóa tạm thời sau 5 lần đăng nhập sai trong 15 phút. Trang đăng nhập nhập email trước: email đã có tài khoản → nhập mật khẩu, chưa có → tạo tài khoản ngay trong cùng thẻ; chính sách mật khẩu (≥ 8 ký tự, chữ hoa, chữ thường, chữ số, ký tự đặc biệt) kiểm tra ở cả trình duyệt và máy chủ; **đăng nhập bằng Google** (xác minh ID token phía server) hoạt động khi cấu hình `GOOGLE_CLIENT_ID`. **Refresh token xoay vòng** (mỗi token dùng một lần; dùng lại token cũ → vô hiệu mọi phiên). **Đổi mật khẩu qua email** như quên mật khẩu (gửi liên kết tới email tài khoản → đặt mật khẩu mới; dùng được cả cho tài khoản Google). **Xác minh bổ sung bằng mã OTP qua email** trước thao tác nhạy cảm: API đổi mật khẩu bằng mật khẩu cũ, yêu cầu hoàn tiền, admin duyệt/hoàn tiền, xuất danh sách tài khoản nhận hoàn, sao lưu/khôi phục dữ liệu, đổi vai trò và xóa tài khoản. |     ✅     |
| **Quản lý chiến dịch**     | Tạo chiến dịch toàn màn hình theo 8 bước (chọn gây quỹ cho dự án của mình hoặc cho một tổ chức đã xác minh), gửi duyệt, kiểm duyệt theo ma trận chuyển trạng thái, tạm dừng/tiếp tục, tự động chốt chiến dịch hết hạn (thành công/không đạt); lĩnh vực chiến dịch do quản trị viên quản lý; tìm kiếm và lọc **phía server** theo lĩnh vực, trạng thái, địa điểm, khoảng mục tiêu vốn, tỷ lệ hoàn thành, thời gian còn lại, sắp xếp theo mức phổ biến/thời gian/tỷ lệ hoàn thành, phân trang "Xem thêm"; bảng điều khiển chủ dự án có lượt xem thật (chống đếm trùng), tỷ lệ chuyển đổi, người theo dõi và biểu đồ số tiền/lượt xem theo ngày; trang **Bắt đầu gây quỹ** `/bat-dau-gay-quy` (các bước, lĩnh vực chọn sẵn khi tạo chiến dịch, hỏi đáp). |     ✅      |
| **Tài trợ & giao dịch**    | **Cam kết trước, trả tiền sau** (tất cả hoặc không): lúc ủng hộ chỉ ghi nhận cam kết (`pledged`, có idempotency key), tính ngay vào tiến độ và chưa thu tiền. Dự án hết hạn và đạt mục tiêu thì cam kết chuyển sang chờ thanh toán (`awaiting_payment`), người ủng hộ được mời quét **QR SePay** trong 7 ngày, nhắc một lần khi còn 2 ngày; quá hạn thì cam kết hết hiệu lực và bị trừ khỏi tổng. Dự án không đạt hoặc bị hủy thì cam kết được giải phóng, không thu đồng nào. Người ủng hộ rút hoặc đổi được cam kết trước khi dự án kết thúc (24 giờ cuối không được làm dự án tụt xuống dưới mục tiêu). Mỗi khoản từ 20.000đ đến 100 triệu đồng, mỗi dự án một cam kết mở; người tạo không tự ủng hộ dự án của mình. SePay: form ký HMAC ở server, IPN xác thực `X-Secret-Key` + đối chiếu số tiền, đối soát với API tra cứu khi IPN bị lỡ. Sổ cái công khai tách **Đã cam kết** và **Đã thu**; **lời động viên** hiển thị ở trang dự án. Kênh thẻ Stripe và ví Góp Mầm đã gỡ (09/12/2026). |     ✅     |
| **Mức quà tặng**           | Chủ dự án tạo mức ủng hộ kèm quà (số lượng giới hạn, ngày giao dự kiến, **ảnh minh họa, danh sách món "Bao gồm", quà cần giao tận nơi hay không, hạn chọn quà**); người ủng hộ chọn quà khi tài trợ và khai họ tên, số điện thoại, địa chỉ nhận quà (chỉ chủ dự án và quản trị viên xem được); suất quà chỉ được tính khi giao dịch đã xác nhận.                                                                                                                                                                                                                                                                                                                              |     ✅     |
| **Hoàn tiền & đối soát**   | Theo mô hình Kickstarter, người ủng hộ **không tự yêu cầu hoàn tiền**: rút cam kết trước khi dự án kết thúc, dự án không đạt thì cam kết tự giải phóng. Hoàn tiền chỉ là **ngoại lệ do quản trị viên xử lý** khi tiền đã thu nhưng chưa giải ngân (chiến dịch bị dừng sau khi thu: hệ thống mở hồ sơ hoàn cho từng khoản; quản trị viên chỉ đóng được chiến dịch thất bại khi đã xử lý hết hồ sơ đang chờ), biên nhận điện tử (`/bien-nhan/[id]`), lịch sử ủng hộ cá nhân (10 khoản gần nhất, "Xem thêm" từng 10 khoản), báo cáo đối soát và xuất CSV cho quản trị viên. SePay không có API hoàn tiền nên khoản qua SePay được **hoàn thủ công qua chuyển khoản**: người ủng hộ bổ sung tài khoản nhận hoàn vào hồ sơ, quản trị viên xuất danh sách CSV kèm tài khoản, chuyển khoản trả lại rồi nhập mã giao dịch thật (tùy chọn ảnh chứng từ) — hệ thống lưu mã này thay cho mã của cổng và ghi nhật ký kiểm toán. Việc bổ sung tài khoản nhận hoàn cần mã OTP.                                                                                                                                                                                                                                                                                                                               |     ✅     |
| **Tải ảnh lên**            | Tải ảnh bìa/ảnh chiến dịch (kiểm tra loại và dung lượng), lưu cục bộ hoặc Amazon S3 qua lớp lưu trữ trừu tượng.                                                                                                                                                                                                                                                                                                                                                                            |     ✅     |
| **Tiến độ & minh bạch**    | Mốc tiến độ, bài cập nhật và số liệu quỹ **sinh từ giao dịch đã xác minh**; khoản chi chỉ ghi được sau khi dự án kết thúc và đạt mục tiêu, phải kèm **ảnh chứng từ** (hóa đơn, biên lai) và tổng chi không vượt số tiền đã huy động; nhật ký tiến độ & chi tiêu công khai; trạng thái từng mốc (đúng hạn / **chậm tiến độ** / chậm nhưng đã giải trình) kèm nhắc chủ dự án tự động; sau khi phát hành, mọi thay đổi hạn/ngân sách phải nêu lý do, được lưu thành **lịch sử thay đổi kế hoạch** công khai và thông báo cho người ủng hộ. Ngoài báo cáo theo mốc, chủ dự án đăng **bài cập nhật dạng tin tức** (tiêu đề, ảnh, đánh số "Cập nhật #N"), chọn công khai hoặc chỉ người ủng hộ xem; người dùng thích được bài. |     ✅      |
| **Kiểm duyệt nội dung**    | Báo cáo vi phạm chiến dịch và bình luận (chặn tự báo cáo và báo cáo trùng), hàng đợi xử lý của quản trị viên, bắt buộc ghi chú kết luận, tùy chọn tạm dừng chiến dịch hoặc ẩn bình luận.                                                                                                                                                                                                                                                                                                   |     ✅     |
| **Quản trị**               | Dashboard tổng quan, quản lý người dùng (khóa/mở khóa; **đổi vai trò** và **xóa tài khoản chưa có hoạt động**, cả hai cần mã OTP, không tự đổi/xóa chính mình; tài khoản đã có giao dịch/nội dung chỉ được khóa để giữ lịch sử), duyệt chiến dịch theo đúng ma trận trạng thái (duyệt → kích hoạt, **thu hồi duyệt** trước khi phát hành, **tạm dừng/cho tiếp tục/kết thúc** chiến dịch đang gây quỹ — cho tiếp tục được bù thời gian tạm dừng, trong lúc tạm dừng người ủng hộ vẫn rút/đổi được cam kết, **đình chỉ** chiến dịch vi phạm để hủy mọi cam kết và hoàn khoản đã thu kể cả khi đã đạt mục tiêu hoặc đã thành công nhưng chưa giải ngân, đóng chiến dịch đã chốt; từ chối/đình chỉ phải dẫn chiếu quy tắc bị vi phạm; khóa tài khoản, kể cả hệ thống tự khóa vì bỏ cam kết, tự tạm dừng chiến dịch đang gây quỹ của người đó và tạm ngưng tổ chức người đó đại diện; nhắc chiến dịch tạm dừng quá 7 ngày), xử lý cảnh báo rủi ro (xếp theo điểm rủi ro), lọc giao dịch liên quan tới cảnh báo đang mở (kèm mức rủi ro), xem nhật ký kiểm toán (lọc theo đối tượng, hành động, người thực hiện), xem chi tiết từng giao dịch; số việc đang chờ hiển thị trên thanh điều hướng quản trị; chọn **dự án nổi bật** cho trang chủ, quản lý lĩnh vực (thêm, đổi tên, sắp xếp, ngừng nhận), **xuất thống kê CSV** theo chiến dịch và theo ngày đã ẩn dữ liệu cá nhân; **sao lưu và khôi phục** toàn bộ dữ liệu (file JSON nén, khôi phục trong một transaction và phải gõ xác nhận); cập nhật **thông tin liên hệ hỗ trợ** hiển thị ở trang `/lien-he`. |     ✅      |
| **Trí tuệ nhân tạo**       | Gợi ý dự án, dự đoán khả năng thành công, chấm điểm rủi ro gian lận; có giải thích, phiên bản mô hình và phương án dự phòng. Ước lượng thành công chỉ hiển thị cho chủ dự án (kèm gợi ý cải thiện) và quản trị viên (tham khảo khi xét duyệt), không công khai để tránh ảnh hưởng người ủng hộ; xác suất luôn kèm **mức so với mặt bằng chung** (khoảng 40% dự án trong dữ liệu huấn luyện đạt mục tiêu) thay vì đọc như ngưỡng đậu/rớt 50%. Chỉ ghi nhận hành vi khi người dùng **đồng ý** (opt-in, rút lại sẽ xóa lịch sử); lượt bấm vào dự án từ kết quả tìm kiếm cũng là một tín hiệu cho gợi ý. Cảnh báo gian lận ghi rõ được chấm bằng luật kết hợp mô hình hay chỉ bằng luật dự phòng. |     ✅      |
| **Giao diện**              | Trang chủ, danh sách và chi tiết dự án, đăng nhập/đăng ký, tạo chiến dịch (mô tả soạn bằng trình soạn thảo định dạng, HTML được làm sạch ở máy chủ), dashboard chủ dự án, trang quản trị; SEO (metadata, Open Graph, sitemap, JSON-LD). Bố cục tham khảo các nền tảng gây quỹ phổ biến: header ba phần có menu thả xuống, trang chi tiết dự án có thẻ gây quỹ dính bên phải (vòng tiến độ, người ủng hộ gần nhất/lớn nhất), trang ủng hộ riêng toàn màn hình, thẻ dự án tối giản (ảnh, tên, người tổ chức, thanh tiến độ, số đã nhận), footer gọn, hero trang chủ với dải ảnh các dự án đang gây quỹ tự trôi ngang (kéo được bằng chuột/ngón tay); trang khám phá theo lĩnh vực, trang riêng từng lĩnh vực, trang tìm kiếm `/tim-kiem` với bộ lọc dạng nút bo tròn, trang tạo chiến dịch toàn màn hình 8 bước, trang Cài đặt (tài khoản/thông báo, đổi tab chỉ thay phần nội dung, không tải lại trang), giao diện trên laptop/PC hiển thị ở mức 90%, **Trang của tôi** `/dashboard` (tổng số đã ủng hộ, dự án đã ủng hộ/đang theo dõi, chiến dịch của mình), thông báo quyền riêng tư lần đầu truy cập + trang `/chinh-sach-bao-mat`, hiệu ứng tải khi chuyển trang (che ngay trang cũ, không nháy nội dung mới); hộp hỗ trợ hỏi đáp nhanh ở góc màn hình (gõ câu hỏi tự do hoặc chọn gợi ý, **trợ lý AI** dùng Gemini trả lời câu gõ tự do dựa trên thông tin công khai của dự án khi có `CHATBOT_API_KEY`; chưa cấu hình hoặc gặp lỗi thì dùng bộ câu hỏi thường gặp soạn sẵn); đăng nhập xong quay lại trang đang xem. |     ✅     |
| **Thông báo**              | Thông báo trong ứng dụng (chuông trên thanh điều hướng, trang `/thong-bao`) và email cho các quyết định xét duyệt; thông báo khi dự án cập nhật tiến độ, hoàn thành hoặc đổi lịch mốc, nhắc chủ dự án khi mốc quá hạn; xác minh email, quên/đặt lại mật khẩu. |     ✅      |
| **Tương tác cộng đồng**    | Bình luận/hỏi đáp trên trang dự án, trả lời theo luồng (đánh dấu phản hồi của chủ dự án), báo cáo bình luận vi phạm; theo dõi dự án (nhận thông báo cập nhật như người ủng hộ; **nhắc một lần khi dự án còn dưới 48 giờ** nếu chưa ủng hộ) và chia sẻ (sao chép liên kết, Facebook, X, LinkedIn, Telegram, WhatsApp, email). |     ✅      |
| **Tổ chức thụ hưởng**      | Tổ chức (quỹ, NGO, doanh nghiệp xã hội…) đăng ký hồ sơ kèm ảnh giấy phép; quản trị viên xác minh, yêu cầu bổ sung, từ chối hoặc tạm ngưng (bắt buộc ghi lý do, ghi nhật ký kiểm toán, thông báo người đại diện). Sau khi xác minh, thông tin pháp lý bị khóa; ảnh giấy phép và ghi chú của quản trị viên không bao giờ lộ ra API công khai. Tổ chức đã xác minh có trang công khai `/to-chuc/[slug]` (sứ mệnh, thông tin pháp lý, số tiền đã huy động tính từ giao dịch đã xác nhận, các chiến dịch gây quỹ cho tổ chức) và danh bạ `/to-chuc` (tìm theo tên, lọc theo loại hình). Mọi người có thể **gây quỹ cho tổ chức**: trang `/gay-quy-cho-to-chuc` giới thiệu và liệt kê các chiến dịch đang gây quỹ cho tổ chức, nút "Gây quỹ cho tổ chức" mở form tạo chiến dịch với tổ chức đã chọn sẵn; trang dự án và trang ủng hộ hiện rõ đơn vị thụ hưởng. Trang `/danh-cho-to-chuc` hướng dẫn tổ chức đăng ký. Người đại diện **mời cộng tác viên** bằng email, gán chức danh và từng quyền (sửa hồ sơ, đăng cập nhật, báo cáo tiến độ, quản lý mức quà, tạo dự án cho tổ chức); người được mời chấp nhận/từ chối lời mời, trang tổ chức hiện đội ngũ. |     ✅      |

> ✅ Đã triển khai · 🔶 Triển khai một phần · ⏳ Kế hoạch

---

## 6. Quy trình nghiệp vụ trọng tâm

### 6.1. Vòng đời chiến dịch

Mọi chuyển trạng thái được kiểm tra ở server theo ma trận cho phép. Mỗi thay đổi đều ghi nhật ký kiểm toán (thời điểm, người thực hiện, giá trị trước/sau).

Quản trị viên chỉ **duyệt** (cam kết phản hồi trong 24–48 giờ); **chủ dự án tự bấm "Phát hành"** khi sẵn sàng (`POST /campaigns/:id/publish`). Chiến dịch "Đã duyệt" chưa công khai. Thời gian gây quỹ 7–60 ngày **tính từ lúc phát hành**; khi chọn ngày kết thúc lúc tạo hồ sơ, chủ dự án dự trù thêm 2–3 ngày chờ duyệt (gửi duyệt cần ngày kết thúc cách hôm nay 10–63 ngày) và được chọn lại ngày kết thúc khi phát hành nếu duyệt lâu.

```mermaid
stateDiagram-v2
    [*] --> BanNhap
    BanNhap: Bản nháp
    BanNhap --> ChoDuyet: Gửi hồ sơ
    ChoDuyet: Chờ duyệt
    ChoDuyet --> CanBoSung: Yêu cầu bổ sung
    CanBoSung: Cần bổ sung
    CanBoSung --> ChoDuyet: Gửi lại
    ChoDuyet --> DaDuyet: Phê duyệt
    ChoDuyet --> TuChoi: Từ chối kèm lý do
    TuChoi: Bị từ chối
    DaDuyet: Đã duyệt
    DaDuyet --> DangGayQuy: Chủ dự án phát hành
    DangGayQuy: Đang gây quỹ
    DangGayQuy --> TamDung: Có căn cứ tạm dừng
    TamDung: Tạm dừng
    TamDung --> DangGayQuy: Cho phép tiếp tục
    DangGayQuy --> ThanhCong: Hết hạn, đạt mục tiêu
    DangGayQuy --> KhongDat: Hết hạn, chưa đạt
    DangGayQuy --> KetThuc: Quản trị viên kết thúc sớm
    ThanhCong: Thành công
    KhongDat: Không đạt mục tiêu
    ThanhCong --> KetThuc: Hoàn tất báo cáo
    KhongDat --> KetThuc: Đóng sau khi xử lý hết yêu cầu hoàn tiền
    KetThuc: Kết thúc
    TuChoi --> [*]
    KetThuc --> [*]
```

### 6.2. Luồng tài trợ và xác nhận thanh toán

Người ủng hộ chỉ **cam kết** khi dự án đang gây quỹ và chỉ trả tiền khi dự án đạt mục tiêu. Khoản tiền được ghi nhận "đã thu" sau khi máy chủ **xác minh** IPN của SePay: khóa `X-Secret-Key` và đối chiếu số tiền (khi lỡ IPN, hệ thống đối soát bằng API tra cứu đơn của SePay).

```mermaid
sequenceDiagram
    autonumber
    actor D as Người ủng hộ
    participant FE as Frontend
    participant BE as Backend
    participant PG as SePay
    D->>FE: Chọn số tiền, mức quà
    FE->>BE: POST /donations (Idempotency-Key)
    BE->>BE: Kiểm tra dự án đang gây quỹ, giới hạn cam kết
    BE-->>FE: Đã cam kết (pledged), chưa thu tiền
    Note over BE: Dự án hết hạn, job tất toán chạy 2 phút/lần
    alt Đạt mục tiêu
        BE-->>D: Mời thanh toán trong 7 ngày (awaiting_payment)
        D->>FE: Mở trang thanh toán
        FE->>BE: POST /donations/:id/sepay-checkout
        BE-->>FE: Form thanh toán đã ký
        FE->>PG: Mở trang QR SePay
        D->>PG: Quét QR chuyển khoản
        PG->>BE: IPN (X-Secret-Key)
        BE->>BE: Xác minh, đối chiếu số tiền, chống xử lý trùng
        BE-->>D: Đã thu (completed)
    else Không đạt hoặc bị hủy
        BE-->>D: Giải phóng cam kết (released), không thu tiền
    end
```

Quá 7 ngày chưa trả, cam kết hết hiệu lực (`expired`) và bị trừ khỏi tổng. Nếu dự án bị đình chỉ sau khi đã thu tiền nhưng chưa giải ngân, hệ thống mở hồ sơ hoàn để quản trị viên chuyển khoản trả lại.

### 6.3. Xác minh tổ chức và gây quỹ cho tổ chức

Tổ chức chỉ xuất hiện công khai và nhận chiến dịch sau khi quản trị viên đối chiếu giấy phép. Mọi quyết định khác "xác minh" phải ghi lý do (từ 10 ký tự); quản trị viên không được tự xét tổ chức mình đại diện; mỗi quyết định ghi nhật ký kiểm toán và gửi thông báo kèm email cho người đại diện.

```mermaid
stateDiagram-v2
    [*] --> ChoXacMinh: Gửi hồ sơ kèm ảnh giấy phép
    ChoXacMinh: Chờ xác minh
    ChoXacMinh --> CanBoSung: Yêu cầu bổ sung
    CanBoSung: Cần bổ sung
    CanBoSung --> ChoXacMinh: Người đại diện sửa và gửi lại
    ChoXacMinh --> DaXacMinh: Xác minh
    CanBoSung --> DaXacMinh: Xác minh
    ChoXacMinh --> TuChoi: Từ chối kèm lý do
    CanBoSung --> TuChoi: Từ chối kèm lý do
    TuChoi: Bị từ chối
    TuChoi --> ChoXacMinh: Sửa và gửi lại
    DaXacMinh: Đã xác minh (công khai, khóa thông tin pháp lý)
    DaXacMinh --> TamNgung: Tạm ngưng
    TamNgung: Tạm ngưng
    TamNgung --> DaXacMinh: Mở lại
```

Khi một tổ chức đã xác minh, bất kỳ tài khoản nào cũng có thể mở chiến dịch gây quỹ cho tổ chức đó (nhân dịp sinh nhật, sự kiện, tưởng nhớ…). Chiến dịch vẫn đi qua đúng vòng đời ở mục 6.1. Trang dự án và trang ủng hộ ghi rõ đơn vị thụ hưởng; trang tổ chức tổng hợp số chiến dịch và số tiền đã huy động từ các giao dịch đã xác nhận. Ở phạm vi đồ án, tiền vẫn ghi nhận vào chiến dịch; người tổ chức cam kết chuyển cho tổ chức và báo cáo chi tiêu kèm chứng từ như mọi dự án.

---

## 7. Các mô-đun trí tuệ nhân tạo

Ba mô-đun chạy trong dịch vụ `ai-service` riêng (FastAPI + scikit-learn). Backend gọi AI qua lớp proxy, chỉ gửi dữ liệu tối thiểu đã chuẩn hóa. Mọi kết quả đều kèm **giải thích** và **phiên bản mô hình**. Khi dịch vụ AI gián đoạn, hệ thống có **phương án dự phòng** không dùng AI, và việc thanh toán không phụ thuộc vào AI.

| Mô-đun                          | Phương pháp                                                                                                                            | Người hưởng lợi          | Dự phòng                                  |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------- |
| **Gợi ý dự án**                 | Lọc theo nội dung (sở thích, danh mục) kết hợp tín hiệu cộng tác (xem, theo dõi, ủng hộ, bấm từ kết quả tìm kiếm), có suy giảm theo thời gian; độ tương đồng giữa các lĩnh vực **học từ hành vi quyên góp thật** (DonorsChoose); chỉ gợi ý chiến dịch đang nhận ủng hộ và không gợi ý chiến dịch của chính người xem; trả về lý do gợi ý. | Người tài trợ            | Danh sách dự án phổ biến                  |
| **Dự đoán khả năng thành công** | Gradient Boosting học từ **~332.000 dự án Kickstarter thật**, chỉ dùng thông tin có lúc tạo chiến dịch (lĩnh vực, mục tiêu, thời gian kêu gọi, số từ trong tên, tháng và thứ bắt đầu); so với đoán lớp đa số, Logistic Regression, Random Forest; hiển thị yếu tố ảnh hưởng **của riêng từng chiến dịch** (giá trị hiện tại đang cộng hay trừ bao nhiêu điểm so với mặt bằng); lĩnh vực không có trong dữ liệu huấn luyện (Môi trường, Y tế) được chấm bằng trung bình các lĩnh vực đã học và ghi chú rõ. | Chủ dự án, quản trị viên | Không hiển thị điểm, không chặn nghiệp vụ |
| **Phát hiện gian lận**          | Hai tầng: luật nghiệp vụ + mô hình có giám sát (HistGradientBoosting) học từ **~590.000 giao dịch thật có nhãn** (IEEE-CIS); mô hình chấm **từng cam kết** theo chính người ủng hộ (đúng như lúc huấn luyện, hiệu chỉnh theo số cam kết), nêu tên người có cam kết đáng ngờ nhất và đặc trưng mô hình dựa vào; điểm mô hình đổi thành phân vị rủi ro và chỉ chiếm 25% điểm cuối. Tần suất giao dịch tính theo **từng tài khoản** (chiến dịch được nhiều người ủng hộ cùng lúc không bị coi là bất thường), độ lệch số tiền tính trên thang log. Tạo cảnh báo rủi ro kèm nhóm nguyên nhân. | Quản trị viên            | Chỉ áp dụng tầng luật                     |

**Kết quả đánh giá** (huấn luyện trên dữ liệu công khai thật bằng notebook [`ai-service/notebooks/train_real_data_colab.ipynb`](ai-service/notebooks/train_real_data_colab.ipynb); dự đoán thành công và gian lận là bản `2026.12-real.8` ngày 18/12/2026, gợi ý là bản `2026.10-real.1` ngày 27/10/2026; mọi tập đều chia **theo thời gian**: 80/20, riêng dự đoán thành công là 70% huấn luyện / 10% chọn cấu hình / 20% kiểm tra):

| Mô-đun | Dữ liệu | Kết quả trên tập kiểm tra | So với mốc |
| ------ | ------- | ------------------------- | ---------- |
| Dự đoán thành công (HistGradientBoosting, 15 nhóm lĩnh vực Kickstarter, 7 đặc trưng gồm **số dự án chủ dự án từng phát hành**, có trọng số bù dự án thất bại bị thiếu) | Kickstarter 2009–2026 của Web Robots, 335.154 dự án (đợt thu thập 2018–12/2026) | ROC-AUC **0,854** (khoảng tin cậy 95% 0,851–0,856) · PR-AUC 0,940 · Brier (đã bù độ lệch) 0,154 · ECE 0,054; kiểm định chéo theo thời gian 0,763 ± 0,099 (lượt đầu học rất ít dữ liệu); dự án đầu tay 0,778 | Trên cùng tập kiểm tra: bản trước `2026.12-real.3` (chỉ Kaggle 2009–2017) 0,796 · Web Robots 6 đặc trưng 0,823 · thêm video 0,800 · cả video và số dự án 0,837. Riêng bộ Kaggle: bản `2026.12-real.3` đạt 0,728 (chi tiết: `ai-service/models/README.md`) |
| Dự đoán riêng cho lĩnh vực Giáo dục (HistGradientBoosting, ràng buộc xác suất giảm dần theo mục tiêu, `2026.12-edu.3`) | DonorsChoose 2013–2017, 810.368 dự án lớp học đủ tiền / hết hạn | ROC-AUC **0,707** · Brier 0,155 · ECE 0,023; vùng mục tiêu 10–200 triệu 0,649; kiểm định chéo 0,692 ± 0,030 | Mô hình chung (Giáo dục = Publishing + Journalism) trên cùng tập kiểm tra 0,536 · Brier 0,199; hồi quy logistic 0,704 |
| Phát hiện gian lận (có giám sát) | IEEE-CIS, 590.540 giao dịch thẻ, 3,5% gian lận | ROC-AUC **0,718** · PR-AUC 0,072; trong 1% giao dịch rủi ro nhất, tỷ lệ gian lận gấp **2,6 lần** ngẫu nhiên; kiểm định chéo 0,702 ± 0,026 | Isolation Forest không giám sát (phương án cũ) 0,491 — **đã loại** vì không tốt hơn ngẫu nhiên |
| Rủi ro lúc duyệt (chiến dịch giống dự án bị đình chỉ, `2026.12-susp.3`) | Kickstarter (Kaggle) 372.293 dự án, 0,5% bị đình chỉ | ROC-AUC 0,633; gắn cờ 2% rủi ro nhất: gấp **2,74 lần** (valid) / 2,44 lần (test) mặt bằng | Chỉ nhìn mục tiêu 0,516. **Không đưa vào hệ thống** vì dưới ngưỡng đặt trước (3 lần) |
| Gợi ý (dự đoán lĩnh vực lần quyên góp kế tiếp) | DonorsChoose, 3,55 triệu lượt quyên góp; 20.000 người đánh giá | Lịch sử + độ tương đồng: Hit@2 **0,722** · MRR 0,671 | Ngẫu nhiên 0,329 · Phổ biến 0,720 (Hit@1 của phổ biến 0,496 cao hơn 0,461) |

> **Giới hạn:** Bộ Web Robots là ảnh chụp trang khám phá của Kickstarter nên thiếu dự án thất bại; notebook đo mức thiếu trên dự án có trong cả bộ Kaggle (dự án thất bại được ghi lại ít hơn 1,63 lần, 2014–2017) và giả định mức này giữ nguyên các năm sau. Số dự án của người tạo chỉ đếm trong phần dữ liệu thu thập được. Dữ liệu là các nền tảng ở Mỹ (Kickstarter, DonorsChoose) và giao dịch thẻ thương mại điện tử (IEEE-CIS), khác thị trường và loại hình gây quỹ xã hội tại Việt Nam; Kickstarter không có lĩnh vực Môi trường và Y tế; DonorsChoose không có ngày quyên góp nên thời gian lấy theo ngày đăng dự án. Với gợi ý, người quyên góp hay quay lại lĩnh vực phổ biến nên cá nhân hóa theo lĩnh vực chỉ ngang mốc "phổ biến" — vì vậy thuật toán luôn kết hợp độ phổ biến của từng dự án. Khi nền tảng có dữ liệu thật, notebook cho phép huấn luyện lại mà không sửa code (hướng dẫn ở [`ai-service/data/`](ai-service/data/README.md)).

**Nguyên tắc AI có trách nhiệm:** AI chỉ hỗ trợ; mọi quyết định khóa, từ chối hoặc tạm dừng đều do quản trị viên xác nhận. Kết quả dự đoán không phải cam kết và không được dùng làm căn cứ duy nhất để từ chối chiến dịch. Hệ thống không công khai cáo buộc gian lận.

---

## 8. Kiến trúc và công nghệ

### 8.1. Kiến trúc tổng thể

Hệ thống gồm ba thành phần ứng dụng độc lập, giao tiếp qua REST API có phiên bản (`/api/v1`), đặt sau Nginx làm reverse proxy.

```mermaid
flowchart LR
    U([Người dùng]) --> NG[Nginx<br/>Reverse proxy]
    NG --> FE[Frontend<br/>Next.js 16 · SSR]
    NG --> BE[Backend API<br/>NestJS 12]
    FE -- SSR --> BE
    BE --> DB[(MySQL 8)]
    BE --> RD[(Redis 7<br/>Rate limit)]
    BE -- REST nội bộ --> AI[AI Service<br/>FastAPI + scikit-learn]
    BE --> PAY[Cổng thanh toán<br/>SePay]
    PAY -- IPN --> BE
    BE --> LLM[Gemini API<br/>Trợ lý hỏi đáp]
```

Kiến trúc backend theo mô-đun nghiệp vụ, mỗi mô-đun tổ chức theo lớp **Controller → Service → Repository (TypeORM) → Entity**. Các tích hợp ngoài (thanh toán, AI, email, lưu trữ) nằm trong `backend/src/integrations/` dưới dạng interface, luôn có bản giả lập (sandbox) để kiểm thử.

### 8.2. Công nghệ sử dụng

| Thành phần        | Công nghệ                                                    | Vai trò                                                     |
| ----------------- | ------------------------------------------------------------ | ----------------------------------------------------------- |
| **Frontend**      | Next.js 16, React 19, TypeScript                             | Giao diện responsive, render phía máy chủ, SEO              |
| **Backend**       | NestJS 12, TypeScript, TypeORM, class-validator              | Nghiệp vụ, xác thực/phân quyền, giao dịch, kiểm toán        |
| **AI Service**    | Python 3.12, FastAPI, scikit-learn, pandas, NumPy; Google Colab + Kaggle | Suy luận mô hình; huấn luyện ngoại tuyến trên dữ liệu công khai |
| **Cơ sở dữ liệu** | MySQL 8                                                      | Lưu trữ dữ liệu nghiệp vụ, migration có rollback            |
| **Bộ nhớ đệm**    | Redis 7                                                      | Giới hạn tần suất (tự chuyển về bộ nhớ trong nếu Redis lỗi) |
| **Hạ tầng**       | Docker Compose, Nginx, Terraform (AWS ECS Fargate, ALB, RDS) | Môi trường chạy thống nhất và triển khai đám mây            |
| **Tài liệu API**  | OpenAPI 3 / Swagger                                          | Mô tả hợp đồng dịch vụ                                      |

> **Ghi chú về quyết định kỹ thuật:** Đề cương ban đầu dự kiến backend Java Spring Boot. Trong quá trình thực hiện, backend được chuyển sang **NestJS** để frontend và backend dùng chung hệ sinh thái TypeScript, giảm số ngôn ngữ phải duy trì, trong khi vẫn giữ nguyên ranh giới nghiệp vụ và kiến trúc nhiều lớp. Lý do và hệ quả được ghi tại [ADR-001](docs/architecture/adr-001-backend-stack.md).

---

## 9. Thiết kế cơ sở dữ liệu

Các nhóm bảng chính:

| Nhóm                 | Bảng                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Tài khoản            | `users` (kèm trạng thái đồng ý cá nhân hóa AI), token xác minh email/đặt lại mật khẩu, `revoked_tokens` (token đã đăng xuất), `step_up_codes` (mã OTP cho thao tác nhạy cảm) |
| Tổ chức              | `organizations` (hồ sơ, giấy phép, người đại diện, trạng thái xác minh), `organization_members` (cộng tác viên và quyền); `campaigns.organization_id` trỏ tới tổ chức thụ hưởng |
| Chiến dịch & tiến độ | `campaigns`, `categories`, `milestones`, `milestone_updates`, `milestone_update_attachments` (chứng từ chi tiêu), `milestone_revisions` (lịch sử thay đổi kế hoạch), `campaign_posts` + `campaign_post_likes` (bài cập nhật dạng tin tức), `reward_tiers`, `media_files` |
| Giao dịch            | `donations` (kèm trạng thái cam kết `pledged`/`awaiting_payment`/`released`, không lưu thông tin thẻ), `refund_requests`, `reward_recipients` (người nhận quà, tách riêng để không lộ qua API giao dịch) |
| Cộng đồng            | `campaign_comments`, `campaign_follows` (kèm thời điểm đã nhắc sắp hết hạn), `campaign_view_daily`                                                  |
| Kiểm duyệt & rủi ro  | `reports`, `campaign_screenings` (kết quả duyệt tự động), `risk_alerts`, `network_alerts`, `network_blocks`                                                                                                     |
| AI                   | `behavior_events` (chỉ ghi khi người dùng đồng ý)                                                                            |
| Hệ thống             | `notifications`, `audit_logs`, `platform_settings` (cấu hình do quản trị viên chỉnh, như liên hệ hỗ trợ)                    |

Nguyên tắc thiết kế: khóa chính **UUID**; **xóa mềm** cho dữ liệu quan trọng; **nhật ký kiểm toán** cho mọi thay đổi quan trọng; schema chỉ thay đổi qua **migration có thứ tự và có rollback** (không dùng auto-sync), tương thích cả MySQL 8 và MariaDB.

Tài liệu chi tiết: [ERD](Document/02_TaiLieuThietKe/01_ERD/ERD_GopMam.png) · [Migration](backend/database/migrations/) · [Seed](backend/scripts/seed.ts).

---

## 10. Bảo mật và yêu cầu phi chức năng

**Bảo mật**

- Mật khẩu băm bcrypt; JWT access/refresh token; không bao giờ trả `passwordHash` hay thông tin khóa tài khoản ra API. Email và số điện thoại chỉ trả về ở API người dùng và quản trị.
- Phân quyền theo vai trò **và** quyền sở hữu, kiểm tra ở server (`JwtAuthGuard`, `RolesGuard`).
- Giới hạn tần suất yêu cầu; khóa tạm tài khoản khi đăng nhập sai nhiều lần.
- IPN SePay xác minh `X-Secret-Key` và đối chiếu số tiền (webhook ví demo: chữ ký HMAC, chống phát lại bằng timestamp), idempotent và cập nhật có điều kiện để tránh xử lý trùng khi có yêu cầu đồng thời.
- `helmet`, CORS giới hạn nguồn; kiểm tra dữ liệu đầu vào bằng DTO; ORM tham số hóa truy vấn để chống SQL injection.
- Bí mật (secret) nằm ngoài mã nguồn; repo chỉ chứa `.env.example` với giá trị giữ chỗ.
- Không lưu thông tin thẻ; chủ dự án không xem được thông tin thanh toán nhạy cảm của người tài trợ.

**Phi chức năng**

- _Hiệu năng:_ phân trang cho danh sách lớn; dịch vụ không lưu trạng thái, có thể mở rộng ngang.
- _Tin cậy:_ job định kỳ tự chốt chiến dịch hết hạn; AI có phương án dự phòng.
- _Truy vết:_ số liệu quỹ sinh từ giao dịch đã xác minh; nhật ký kiểm toán ghi thời điểm, người thực hiện và giá trị trước/sau.
- _Khả dụng:_ giao diện nhất quán, responsive, thông báo lỗi dễ hiểu.

---

## 11. Cài đặt và chạy hệ thống

### 11.1. Yêu cầu

- Node.js ≥ 22, npm
- Python 3.12
- Docker Desktop (khuyến nghị) hoặc MySQL 8 và Redis 7 cài riêng

### 11.2. Chạy toàn bộ bằng Docker Compose

```powershell
Copy-Item .env.example .env
docker compose --env-file .env -f infra/compose.yaml up --build -d
docker compose --env-file .env -f infra/compose.yaml exec backend node_modules/.bin/typeorm-ts-node-commonjs -d typeorm.config.ts migration:run
```

Compose khởi động 6 dịch vụ ứng dụng (`nginx`, `frontend`, `backend`, `ai-service`, `mysql`, `redis`) và `phpmyadmin` để xem cơ sở dữ liệu khi phát triển.

| Dịch vụ              | Địa chỉ                        |
| -------------------- | ------------------------------ |
| Qua Nginx            | `http://localhost:8080`        |
| Frontend (dev)             | `http://localhost:3000`        |
| Backend API (dev)          | `http://localhost:4000/api/v1` |
| AI Service – Swagger (dev) | `http://localhost:8000/docs`   |
| MySQL, Redis (dev) | `localhost:3307`, `localhost:6379` |
| phpMyAdmin           | `http://127.0.0.1:8888` (chỉ nghe trên localhost, đổi cổng bằng `PMA_PORT`) |

Mặc định **chỉ Nginx mở cổng ra ngoài**. Các địa chỉ ghi "(dev)" chỉ có khi chồng thêm `compose.dev.yaml`, và chỉ nghe trên `127.0.0.1`:

```powershell
docker compose --env-file .env -f infra/compose.yaml -f infra/compose.dev.yaml up --build -d
```

Docker Compose dùng để phát triển và kiểm thử. Tường lửa (AWS WAF), HTTPS và giám sát (CloudWatch) nằm ở bản chạy thật trên AWS. Phân vùng mạng, lớp biên và các luật phân tích IP: [docs/security/mang-va-phan-tich-ip.md](docs/security/mang-va-phan-tich-ip.md).

### 11.3. Chạy từng dịch vụ ở chế độ phát triển

```powershell
# 1. Cài đặt phụ thuộc
.\scripts\npm-local.cmd install
cd ai-service; ..\scripts\python-ai.cmd -m pip install -r requirements-dev.txt; cd ..

# 2. Tạo file môi trường
Copy-Item frontend/.env.example frontend/.env.local
Copy-Item backend/.env.example backend/.env

# 3. Khởi tạo cơ sở dữ liệu (MySQL phải đang chạy)
cd backend
..\scripts\npm-local.cmd run migration:run
..\scripts\npm-local.cmd run seed
cd ..
# Seed (chỉ chạy khi DB chưa có người dùng): 12 tài khoản mẫu, mật khẩu chung Test@123
#   admin@gopmam.com · owner1..3@gopmam.com (người tạo dự án đã xác minh) · user1..8@gopmam.com (người ủng hộ)
#   25 chiến dịch (6 lĩnh vực, đủ trạng thái), ~600 giao dịch trải 6–7 tháng, lượt xem theo ngày, theo dõi
#   7 chiến dịch có kế hoạch theo mốc kèm bài cập nhật (dự án đã thu tiền có khoản chi và chứng từ mẫu); lời động viên, hỏi đáp
#   5 tổ chức mẫu (4 đã xác minh, 1 chờ xác minh; số giấy phép là dữ liệu giả), 15 chiến dịch gây quỹ cho tổ chức,
#   10 cộng tác viên tổ chức, 24 mức quà tặng kèm người đã chọn quà
# Thêm riêng phần tổ chức/cộng tác viên/mức quà vào DB đã seed (bỏ qua phần đã có):
#   ..\scripts\npm-local.cmd run seed:extras
# 150 dự án mô phỏng đã kết thúc để thử cơ chế tự học của AI (có video/ảnh/câu chuyện ngẫu nhiên, ẩn khỏi trang công khai,
# không dùng khi ước lượng cho dự án thật):
#   ..\scripts\npm-local.cmd run seed:ai-history
# Bổ sung đủ trường hợp (chạy lặp lại an toàn): dự án cho 19 lĩnh vực còn trống, trạng thái bị từ chối/bị hủy,
# yêu cầu hoàn tiền + báo cáo vi phạm đang chờ, bình luận bị ẩn, bài chỉ cho người ủng hộ, tổ chức bị từ chối/
# tạm ngưng, tài khoản bị khóa user9, ví user3 có nạp tiền và đủ 3 kiểu yêu cầu rút:
#   ..\scripts\npm-local.cmd run seed:coverage
# Chuẩn bị demo trực tiếp (slide 29), chạy lại trước mỗi lần tập hoặc trình bày: dự án đang gây quỹ, dự án đã chi kèm
# chứng từ, khoản 50.000 ₫ chờ thanh toán của user1, ba bản nháp điền đủ 8 bước của chủ dự án, hồ sơ chờ duyệt, cảnh báo
# gian lận và dò mật khẩu:
#   scripts\demo-data.cmd                 (Docker đang chạy; thêm --kiem-tra để chỉ xem đã sẵn sàng chưa, --xoa để xóa)
#   infra\terraform\deploy.ps1 demo       (trên AWS)
# Đưa cả máy về bản dữ liệu chuẩn đã lưu (sau khi test tùy ý, trước buổi bảo vệ); ngày tháng tự dời tới hôm nay:
#   scripts\demo-snapshot.cmd nap         (chỉ Docker trên máy; tự sao lưu trước khi thay; "luu" để lưu bản chuẩn mới)
# Đưa DB mẫu cũ về đúng luồng cam kết trước, thu tiền sau (các script seed ở trên đã tự gọi):
#   ..\scripts\npm-local.cmd run seed:pledges

# 4. Chạy ba dịch vụ (mỗi lệnh một terminal)
.\scripts\npm-local.cmd run dev:frontend
.\scripts\npm-local.cmd run dev:backend
cd ai-service; ..\scripts\python-ai.cmd -m uvicorn app.main:app --reload
```

### 11.4. Thanh toán

Người ủng hộ cam kết trước và trả tiền qua **SePay** (QR chuyển khoản) khi dự án đạt mục tiêu. Để bật SePay, điền `SEPAY_ENV`, `SEPAY_MERCHANT_ID`, `SEPAY_SECRET_KEY` (và tùy chọn `SEPAY_IPN_SECRET`) trong `.env` (Docker) hoặc `backend/.env` (phát triển), rồi khai báo IPN URL `https://<tên-miền>/api/v1/payments/sepay/ipn` trên trang quản lý SePay. Khi chưa cấu hình SePay, môi trường demo cho **thanh toán thử** khoản đang chờ trả, không có tiền thật; cách này tự tắt khi SePay được bật. Với Docker, sửa `.env` xong phải tạo lại container (`docker compose --env-file .env -f infra/compose.yaml up -d backend`); `restart` không nạp lại biến môi trường.

Để thử webhook ví demo có chữ ký từ dòng lệnh:

```powershell
cd backend
..\scripts\npm-local.cmd run sign-webhook
```

### 11.5. Trợ lý AI của hộp hỗ trợ (tùy chọn)

Điền `CHATBOT_API_KEY` (Gemini API, tạo ở Google AI Studio) trong `.env` hoặc `backend/.env`; `CHATBOT_MODEL` mặc định là `gemini-3.8-flash`. Để trống thì hộp hỗ trợ chỉ dùng bộ câu hỏi thường gặp. Trợ lý chỉ đọc thông tin công khai của dự án, không đọc dữ liệu cá nhân hay giao dịch.

---

## 12. Kiểm thử

| Loại              | Công cụ                  | Phạm vi                                                                                                                                                                                     |
| ----------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit test backend | `node --test`            | Xác thực, người dùng, chiến dịch (chuyển trạng thái, tự chốt hết hạn), tài trợ, sổ cái, tiến độ (chứng từ chi tiêu, chậm tiến độ, lịch sử kế hoạch), kiểm duyệt, quản trị (dự án nổi bật, lĩnh vực, xuất thống kê, sao lưu/khôi phục), tổ chức (đăng ký, khóa thông tin pháp lý, ma trận xét duyệt, xung đột lợi ích, cộng tác viên), cam kết tất cả hoặc không (tất toán, trừ thẻ lỗi, giải phóng), bài cập nhật, nhắc người theo dõi, cảnh báo rủi ro, rate limit, kiểm toán, tuần tự hóa dữ liệu nhạy cảm |
| Test AI service   | `pytest`                 | Gợi ý (kể cả độ tương đồng lĩnh vực học được), dự đoán (chọn đúng tập đặc trưng của mô hình), phát hiện gian lận (mô hình có giám sát, phân vị rủi ro, chỉ nêu tín hiệu rõ làm lý do, dự phòng bằng luật), công thức dự phòng của dự đoán, health báo đúng mô hình đang dùng, bảo mật |
| Unit test frontend | `node --test`           | Hộp hỏi đáp nhanh, diễn giải và công thức cảnh báo rủi ro, bản dịch tiếng Anh, nguồn ủng hộ, tách mục câu chuyện dự án |
| Kiểm tra tĩnh     | TypeScript, ESLint, Ruff | Kiểu dữ liệu, quy ước mã                                                                                                                                                                    |
| Smoke test        | Docker Compose + Nginx   | Toàn bộ 6 dịch vụ                                                                                                                                                                           |
| Kiểm thử thủ công | Bộ test case [`TESTCASE_GOPMAM.xlsx`](Document/05_KiemThu/TESTCASE_GOPMAM.xlsx) | 204 test case trong 14 nhóm module: chức năng, phân quyền, bảo mật, giao diện/responsive, tích hợp, phi chức năng; chạy trên Docker Compose local với dữ liệu seed |

```powershell
.\scripts\npm-local.cmd run check          # typecheck + lint + unit test
.\scripts\npm-local.cmd run build          # build backend và frontend
.\scripts\python-ai.cmd -m pytest -q ai-service
.\scripts\python-ai.cmd -m ruff check ai-service
cd backend; ..\scripts\npm-local.cmd run test:coverage   # unit test backend kèm độ phủ mã
```

**Lần chạy ngày 26/12/2026:** backend 944 test, frontend 71 test, AI service 104 test đều đạt; typecheck và ESLint không báo lỗi (không build lại trong lần này). Ruff còn 97 cảnh báo về cách viết mã, gần hết là dòng dài quá 100 ký tự, nằm trong hai notebook, một script cào dữ liệu và `tests/test_fraud.py`; mã dịch vụ trong `app/` không có cảnh báo.

Độ phủ của unit test backend (đo ngày 14/11/2026, chưa đo lại) là 89,1% dòng lệnh, 79,3% nhánh và 83,3% hàm, tính trên các file được test nạp vào (service, guard, DTO); phần lớn controller được kiểm tra qua smoke test và kiểm thử thủ công nên không nằm trong phép đo này.

**Kết quả kiểm thử thủ công** (theo cột Trạng thái trong file test case, kịch bản cập nhật ngày 03/12/2026):

| Tổng số TC | Pass | Fail | Blocked | Chưa chạy | Tỷ lệ đã chạy | Tỷ lệ Pass / tổng |
| :--------: | :--: | :--: | :-----: | :-------: | :-----------: | :---------------: |
| 204        | 169  | 4    | 2       | 29        | 85,8%         | 82,8%             |

29 TC chưa chạy nằm ở bốn nhóm: Ủng hộ (9), Thanh toán SePay (8), Chiến dịch (6) và Hoàn tiền, biên nhận, mức quà (6). 4 TC Fail thuộc nhóm Chiến dịch (2), Tổ chức (1) và Phi chức năng (1); lỗi của đợt kiểm thử tháng 11 đã sửa ngày 17/11/2026 (xem [mục 15.1](#151-kết-quả-đạt-được)), cần chạy lại để cập nhật trạng thái.

**Kiểm chứng AI trên 50 ca có nhãn (25/12/2026):** 20 ca dự đoán lấy kết quả thật của dự án Việt Nam đã kết thúc; 20 tình huống gian lận và 10 ca gợi ý do hai thành viên gán nhãn độc lập trước khi chấm. File: [`KIEMCHUNG_AI_50CA_DaGhep.xlsx`](Document/05_KiemThu/KIEMCHUNG_AI_50CA_DaGhep.xlsx).

| Chức năng | Kết quả | Tiêu chí đặt trước | Kết luận |
| --------- | ------- | ------------------ | :------: |
| Dự đoán thành công | Đúng 45% (Comicola 7/10, GiveNow 2/10) | Cao hơn mốc đoán theo số đông (70%) | Chưa đạt |
| Gian lận: bắt được ca cần xem lại | 100% | ≥ 80% | Đạt |
| Gian lận: báo nhầm ca không cần | 30,8% | ≤ 20% | Chưa đạt |
| Gợi ý: nhãn nằm trong 2 vị trí đầu | 90% | ≥ 80% | Đạt |

Mẫu rất nhỏ nên bảng này chỉ minh họa quy trình; bằng chứng chính là các tập kiểm tra lớn ở [mục 7](#7-các-mô-đun-trí-tuệ-nhân-tạo).

Kịch bản kiểm thử đầu-cuối (E2E) tự động theo luồng _đăng ký chủ dự án → nộp hồ sơ → xét duyệt → phát hành → nhận tài trợ → cập nhật tiến độ_ chưa có; luồng này hiện được kiểm tra bằng bộ test case thủ công ở trên. Xem thêm [`docs/testing/`](docs/testing/README.md).

---

## 13. Triển khai

### 13.1. AWS với Terraform

Hạ tầng được mô tả dưới dạng mã (Infrastructure as Code) tại [`infra/terraform/`](infra/terraform):

- **Amazon ECS Fargate** chạy frontend, backend, AI service và Redis.
- **Application Load Balancer** định tuyến theo đường dẫn và chia tải cho frontend/backend: mỗi service chạy 2 task trên 2 vùng sẵn sàng, tự co giãn tới 4 task theo CPU và số request (`autoscaling.tf`); job định kỳ của backend chỉ chạy ở 1 task mỗi lượt nhờ bảng khóa `scheduler_locks`.
- **Amazon RDS** cho MySQL 8 (lớp `t4g.micro`).
- **Amazon ECR** lưu Docker image.
- **AWS WAF** chặn tấn công và giới hạn tần suất ở load balancer; **CloudWatch** theo dõi, cảnh báo và giữ nhật ký.
- **Mạng ba tầng:** chỉ ALB và NAT Gateway có IP công khai; các task ở subnet riêng, MySQL ở subnet không có tuyến Internet; mỗi dịch vụ một security group (frontend và backend nhận từ ALB; AI, Redis, MySQL chỉ nhận từ backend).
- **Phát hiện tấn công:** backend đọc VPC Flow Logs, nhật ký WAF và đăng nhập mỗi 2 phút; quản trị viên chặn IP có thời hạn bằng OTP ([chi tiết và kết quả đo](docs/security/mang-va-phan-tich-ip.md)).

```bash
cd infra/terraform
terraform init
# Tạo kho ECR trước để push image
terraform apply -target=aws_ecr_repository.frontend -target=aws_ecr_repository.backend -target=aws_ecr_repository.ai_service
# Build và push 3 image lên ECR, sau đó tạo toàn bộ hạ tầng
terraform apply
# Dọn tài nguyên khi không dùng để tránh phát sinh chi phí
terraform destroy
```

### 13.2. Hosting MySQL

Hướng dẫn đưa schema và dữ liệu mẫu lên hosting MySQL: [`docs/operations/`](docs/operations/README.md).

---

## 14. Cấu trúc mã nguồn

```
DATN_2627_Website/
├── frontend/                 # Next.js 16 – giao diện người dùng
│   └── src/
│       ├── app/              # Định tuyến: /, /du-an, /du-an/[slug], /du-an/[slug]/ung-ho,
│       │                     #   /tim-kiem, /dang-nhap, /tao-chien-dich, /bat-dau-gay-quy,
│       │                     #   /to-chuc, /to-chuc/[slug], /gay-quy-cho-to-chuc,
│       │                     #   /danh-cho-to-chuc, /dashboard, /admin, /thong-bao, ...
│       ├── features/         # Mô-đun giao diện theo nghiệp vụ
│       ├── components/       # Thành phần dùng chung
│       └── lib/api/          # Lớp gọi API backend
├── backend/                  # NestJS 12 – API nghiệp vụ
│   ├── src/
│   │   ├── modules/          # auth, users, campaigns, categories, organizations,
│   │   │                     #   donations, payments, progress, rewards, finance,
│   │   │                     #   comments, follows, posts, media, moderation, admin,
│   │   │                     #   ai, notifications, support, health,
│   │   │                     #   campaign-faqs, network-security
│   │   ├── integrations/     # ai, payment (SePay, demo), email, storage, network,
│   │   │                     #   identity (Google) — interface + bản giả lập
│   │   └── common/           # Guard, interceptor, tiện ích dùng chung
│   ├── database/migrations/  # Migration TypeORM có rollback
│   └── test/                 # Unit test
├── ai-service/               # FastAPI – mô-đun AI
│   ├── app/                  # API suy luận: recommend, predict, fraud
│   ├── notebooks/            # Huấn luyện trên dữ liệu thật (Google Colab)
│   ├── models/               # Mô hình đã huấn luyện + chỉ số đánh giá
│   ├── data/                 # Hướng dẫn dữ liệu; data/raw (không đưa vào Git)
│   └── tests/
├── infra/                    # Docker Compose, Nginx, Terraform
├── docs/                     # Tài liệu kỹ thuật: kiến trúc, API, cơ sở dữ liệu, bảo mật, kiểm thử, vận hành
├── Document/                 # Tài liệu báo cáo đồ án (Word/PDF/draw.io/LaTeX)
│   ├── 00_DeCuong/           # Đề cương gốc (main.pdf)
│   ├── 01_TaiLieuPhanTich/   # SRS, actor, use case, cơ chế AI
│   ├── 02_TaiLieuThietKe/    # ERD, kiến trúc hệ thống, wireframe/UI-UX
│   ├── 03_SoDoUML/           # Use case, activity, sequence, class, state
│   ├── 04_HuongDanSuDung/
│   ├── 05_KiemThu/           # Bộ test case TESTCASE_GOPMAM.xlsx, 50 ca kiểm chứng AI
│   ├── 06_ThuyetTrinh/       # Slide bảo vệ, kịch bản demo, hướng dẫn trả lời hội đồng
│   ├── 07_Bao_Cao/           # Báo cáo cuối kỳ (LaTeX, main.pdf)
│   └── 08_NopFinal/          # Bộ hồ sơ nộp: báo cáo, poster, mã nguồn, tài liệu
└── scripts/                  # Script chạy Node/Python cục bộ
```

---

## 15. Kết quả, hạn chế và hướng phát triển

### 15.1. Kết quả đạt được

- Hoàn thiện quy trình gây quỹ khép kín: tạo chiến dịch → xét duyệt → phát hành → tài trợ → xác nhận thanh toán → cập nhật tiến độ → kết thúc.
- Minh bạch nguồn quỹ nhờ sổ cái giao dịch công khai và số liệu tính từ giao dịch đã xác minh.
- Ba mô-đun AI độc lập, có giải thích, phiên bản mô hình và phương án dự phòng; quy trình kiểm duyệt có con người tham gia.
- Thông báo trong ứng dụng và email, bình luận/hỏi đáp có kiểm duyệt, theo dõi dự án, mức quà tặng, hoàn tiền và đối soát, tải ảnh lên; dữ liệu hành vi cho AI chỉ thu thập khi người dùng đồng ý.
- Thanh toán thật qua cổng SePay (QR chuyển khoản, IPN, đối soát khi mất IPN) và quy trình hoàn tiền thủ công có mã chuyển khoản thật cho các khoản này.
- Giải trình sử dụng quỹ bằng chứng từ chi tiêu, theo dõi chậm tiến độ và lịch sử thay đổi kế hoạch công khai.
- Điểm minh bạch 0-100 cho từng chiến dịch, kèm giải thích theo tiêu chí, tính từ dữ liệu giải trình công khai.
- Chống dùng lại chứng từ: chặn ảnh trùng y hệt, ảnh gần giống tạo cảnh báo để quản trị viên đối chiếu.
- Công cụ quản trị nội dung: dự án nổi bật, lĩnh vực, xuất thống kê ẩn danh, nhật ký kiểm toán có bộ lọc, sao lưu và khôi phục dữ liệu.
- Tổ chức xã hội đăng ký và được quản trị viên xác minh; cộng đồng gây quỹ cho tổ chức đã xác minh, trang tổ chức công khai số tiền đã huy động.
- Đăng nhập bằng Google (tùy chọn), luồng đăng nhập/đăng ký theo email và chính sách mật khẩu thống nhất giữa trình duyệt và máy chủ.
- Refresh token xoay vòng có phát hiện dùng lại; mã OTP qua email cho thao tác nhạy cảm (đổi mật khẩu, hoàn tiền).
- Giao diện người dùng được thiết kế lại theo hướng tối giản, tập trung vào thao tác ủng hộ và thông tin minh bạch: thẻ dự án gọn, "Trang của tôi" tổng hợp tác động của người ủng hộ, các trang tổ chức và gây quỹ cho tổ chức.
- Hệ thống chạy thống nhất bằng Docker Compose; hạ tầng AWS mô tả bằng Terraform; API mô tả đầy đủ bằng OpenAPI.
- Mô hình dự đoán dùng 7 đặc trưng (bản `2026.12-real.8`), kèm mô hình riêng cho lĩnh vực Giáo dục (`2026.12-edu.3`); giải thích yếu tố ảnh hưởng theo từng chiến dịch; gợi ý chỉ lấy chiến dịch đang gây quỹ; tín hiệu gian lận tính theo từng tài khoản.
- Báo cáo đối soát và các file xuất tính ranh giới ngày theo giờ Việt Nam; có trang 404 và trang báo lỗi riêng; dữ liệu mẫu đủ mốc tiến độ, khoản chi và chứng từ để trình diễn.
- Unit test backend đạt độ phủ 89% dòng lệnh trên các file nghiệp vụ được kiểm thử (đo ngày 14/11/2026).
- Bộ 204 test case thủ công đã chạy 175 TC (85,8%), 169 TC đạt; test tự chốt chiến dịch hết hạn kiểm tra cả thông báo cho chủ dự án và người ủng hộ.
- Sửa theo kết quả kiểm thử thủ công (17/11/2026):
  - `TC_NFR_011`: hồ sơ chưa phát hành (nháp, chờ duyệt, cần bổ sung, bị từ chối) chỉ chủ dự án và quản trị viên xem được; người khác nhận 404. Chủ dự án xem bản xem trước ngay tại trang dự án.
  - `TC_CAMP_011`: chủ dự án có nút **Sửa** để mở lại hồ sơ cần bổ sung, bị từ chối hoặc bản nháp trong trình tạo chiến dịch (nạp lại mốc, mức quà, tổ chức thụ hưởng, kèm lý do của quản trị viên) rồi gửi duyệt lại.
  - `TC_CAMP_020`: trang chủ hiển thị đủ 6 dự án nổi bật.
  - `TC_DON_010`: nút Hủy giao dịch không còn bị khóa khi đang mở lại trang thanh toán.
  - `TC_ORG_002`: chặn hai hồ sơ tổ chức còn hiệu lực dùng cùng một ảnh giấy phép (cùng đường dẫn hoặc ảnh tải lên lại trùng từng byte).
  - Góp ý trong các test case Pass: nút Đăng ký ở trang đăng nhập (`TC_AUTH_001`); bỏ CSS bị dán lẫn vào mô tả và cho "Kết quả đầu ra"/mô tả quà xuống dòng (`TC_CAMP_010`); **trang Liên hệ hỗ trợ** `/lien-he` do quản trị viên cập nhật, có trong header, footer và chính sách quyền riêng tư (`TC_CAMP_016`); **thông tin người nhận quà** (họ tên, điện thoại, địa chỉ) bắt buộc khi chọn quà, chỉ chủ dự án và quản trị viên xem được (`TC_DON_007`); bảng Số liệu/Tiến độ/Mức quà ở trang quản lý không còn chồng lên nhau (`TC_PROG_004`); giải thích khi tài khoản quản trị mở trang đăng ký tổ chức (`TC_ORG_006`); ngày trong CSV xuất thống kê tính theo giờ Việt Nam (`TC_ADMIN_009`); `GOOGLE_CLIENT_ID` trong Docker Compose đặt rỗng được để ẩn nút Google (`TC_AUTH_013`).
- Chỉnh giao diện và ủng hộ (20/11/2026):
  - Khoản ủng hộ **mặc định ẩn danh** trên sổ cái và lời động viên (ô "Không hiển thị tên tôi công khai" được chọn sẵn; API không gửi `isAnonymous` cũng coi là ẩn danh); người ủng hộ bỏ chọn nếu muốn hiện tên.
  - Thẻ dự án chỉ hiện số tiền đã nhận (bỏ chữ "đã nhận"); thẻ gây quỹ ở trang dự án dùng thanh tiến độ ngang thay cho vòng tròn, kèm % đạt mục tiêu.
  - Trang dự án có mục **Câu hỏi thường gặp** (cách ủng hộ, ẩn danh, thanh toán, giao dịch chờ xác nhận, minh bạch, hoàn tiền, báo cáo chiến dịch), lấy chung nội dung với hộp hỗ trợ.
- Tính năng gây quỹ theo mô hình Kickstarter (20/11/2026, migration `1790000000018`–`1790000000022`):
  - **Tất cả hoặc không** cho thẻ Stripe (test mode) và ví demo: cam kết lúc ủng hộ, job tất toán trừ tiền khi đạt mục tiêu hoặc giải phóng khi không đạt; trừ thẻ lỗi có 7 ngày đổi thẻ (`POST /donations/:id/retry-charge`); trang ủng hộ và biên nhận hiển thị trạng thái cam kết.
  - Khoản SePay của chiến dịch không đạt được tự tạo yêu cầu hoàn; người ủng hộ bổ sung tài khoản nhận hoàn (`PATCH /refund-requests/:id/bank`, cần OTP).
  - **Bài cập nhật** dạng tin tức có đánh số, công khai hoặc chỉ người ủng hộ, có nút thích (`/campaigns/:id/posts`, `/posts/:id`).
  - **Nhắc người theo dõi** khi dự án còn dưới 48 giờ (một lần, bỏ qua người đã ủng hộ).
  - **Cộng tác viên tổ chức**: mời bằng email, phân quyền từng mục, chấp nhận/từ chối lời mời, trang tổ chức hiện đội ngũ.
  - **Mức quà chi tiết**: ảnh, danh sách món, quà số/không cần giao, hạn chọn quà.
  - Nginx phân giải lại tên dịch vụ Docker (hết lỗi 502 sau khi build lại backend mà không cần khởi động lại Nginx).
- Thanh toán, dữ liệu mẫu và giao diện (22/11/2026):
  - SePay chuyển thành cổng **nạp tiền vào ví Góp Mầm**: trang ủng hộ bỏ kênh "Chuyển khoản QR · SePay", người ủng hộ dùng số dư ví (hoặc thẻ Stripe); câu hỏi thường gặp và chính sách quyền riêng tư sửa theo. Ghi chú dưới phần phương thức thanh toán viết lại thành câu giải thích tiền được giữ trong ví đến khi dự án kết thúc.
  - Dữ liệu mẫu bổ sung (`npm run seed:extras`, chạy lặp lại an toàn trên DB đã seed; `seed.ts` cũng gọi ở cuối): thêm tổ chức đã xác minh thứ 5, 10 cộng tác viên tổ chức (có lời mời đang chờ), 7 dự án do tổ chức thực hiện kèm giao dịch đã xác nhận, 24 mức quà tặng trên 10 chiến dịch cùng người đã chọn quà.
  - Trang dự án trên màn hình rộng (≥1280px) chia 3 cột như Kickstarter: mục lục "Trong trang này" dính bên trái (tô đậm mục đang đọc), nội dung ở giữa, thẻ gây quỹ và phần quà bên phải.
  - Dòng mô tả gợi ý "Có thể bạn sẽ quan tâm" không còn rớt một chữ xuống hàng dưới.
- Duyệt tự động, hoàn tiền tự động và giao diện (22–23/11/2026, migration `1790000000027`–`1790000000028`):
  - **Duyệt tự động** khi chủ dự án gửi hồ sơ: 4 bước kiểm tra bằng luật (đủ thông tin bắt buộc; giấy tờ và xác minh — email chủ dự án, giấy phép tổ chức; nội dung cấm theo từ khóa đã bỏ dấu; chấm điểm rủi ro 0–100), lưu ở bảng `campaign_screenings`. Admin chọn chế độ ở mục "Duyệt chiến dịch": **admin duyệt tất cả** (mặc định, hệ thống chỉ chấm điểm để xếp hồ sơ) hoặc **tự phát hành hồ sơ rủi ro thấp** (còn lại chờ admin). Hệ thống không bao giờ tự từ chối; hồ sơ duyệt hiện từng bước, điểm, đề xuất và nút "Kiểm tra lại". Bước nội dung cấm hiện là luật từ khóa, chưa có mô hình phân loại văn bản. **07/12/2026:** khi admin bật chế độ tự duyệt, hệ thống chấm lại mọi hồ sơ đang chờ và tự duyệt hồ sơ đủ điều kiện (`PATCH /admin/automation-settings` trả `autoReview` — giao diện báo "Đã tự duyệt N hồ sơ"); "Kiểm tra lại" một hồ sơ đang chờ khi chế độ đang bật cũng duyệt luôn nếu đủ điều kiện. Tự duyệt chỉ chuyển `pending → approved`, chủ dự án vẫn tự bấm Phát hành.
  - **Hoàn tiền tự động theo kết quả dự án**: dự án hết hạn không đạt mục tiêu hoặc bị hủy thì cam kết được trả về ví Góp Mầm, khoản đã thu qua ví được tự hoàn (job 10 phút/lần). Yêu cầu do người ủng hộ gửi, khoản SePay và rút tiền ví vẫn do admin kiểm tra và duyệt thủ công. Mục "Hoàn tiền" có khung theo dõi (`GET /admin/refunds/auto-summary`).
  - **Ảnh lĩnh vực**: đủ ảnh cho 25 lĩnh vực (12 ảnh mới chụp tại Việt Nam, thay 2 ảnh Y tế có bác sĩ nước ngoài, ghi nguồn ở `/nguon-anh`); admin đổi ảnh đại diện lĩnh vực trong mục "Lĩnh vực" (`categories.image_url`, ảnh `purpose=category_image` chỉ admin tải).
  - **Thẻ dự án kiểu Kickstarter**: bên trái thời gian còn lại, bên phải % đã đạt; % có thể vượt 100% vì dự án vẫn nhận ủng hộ tới hết hạn sau khi đạt mục tiêu (trang dự án hiện dòng "Đã đạt mục tiêu! Dự án vẫn tiếp tục nhận ủng hộ…"). Thẻ dự án của tổ chức dùng cùng kiểu.
  - Số tiền dự án rút gọn (100k, 1M, 1,5M; rê chuột xem số đầy đủ); vòng tròn % ở trang ủng hộ và khung chia sẻ đổi thành thanh ngang; số dư ví Góp Mầm hiển thị to hơn.
- Quản trị, AI và dữ liệu mẫu (24–25/11/2026, migration `1790000000029`–`1790000000031` cần chạy khi deploy):
  - **Cài đặt email**: admin bật/tắt 16 loại email gửi người dùng (xác minh, OTP, xét duyệt, ủng hộ, quyết toán cam kết, hoàn tiền, rút tiền…) hoặc tắt tất cả, để giữ hạn mức gửi của nhà cung cấp (Resend gói miễn phí 100 thư/ngày). Email bị tắt chỉ ghi log, thông báo trong web vẫn tạo; `GET/PATCH /admin/email-settings`, ghi nhật ký kiểm toán.
  - **Sidebar quản trị gọn lại** (16 → 11 mục): các mục gộp thành trang có tab — *Cài đặt* (Lĩnh vực, Email, Liên hệ hỗ trợ, Sao lưu), *Báo cáo & bình luận*, *Hoàn & rút tiền*; link cũ tự chuyển sang tab tương ứng; bỏ bớt ghi chú hướng dẫn dài.
  - **Thời gian gây quỹ tối đa 60 ngày** (như Kickstarter, cũng là vùng mô hình dự đoán có nhiều dữ liệu nhất): chặn khi tạo, sửa và gửi duyệt; form tạo chiến dịch giới hạn ngày; AI chỉ gợi ý thời hạn 30–60 ngày và ghi chú cho hồ sơ cũ vượt 60 ngày.
  - **AI học thêm từ nội dung** của dự án Góp Mầm đã kết thúc (Kickstarter không có): có video, từ 3 ảnh, câu chuyện từ 300 từ — hồi quy logistic có phạt trên phần chênh lệch so với mô hình gốc, cần ≥ 15 dự án mỗi nhóm mới học. Thử với 150 dự án mô phỏng có ảnh hưởng tự đặt: video học sát (+0,96 so với +0,8), ảnh/câu chuyện còn dao động; lặp với 1.500 dự án thì học lại gần đúng cả ba (chi tiết ở `ai-service/models/README.md`). Ước lượng trên web chỉ học từ dự án không mô phỏng; chưa đủ 15 dự án mỗi nhóm thì nội dung không cộng hay trừ điểm.
  - Notebook huấn luyện thêm **mô hình riêng cho Giáo dục** trên DonorsChoose (dự án đủ tiền / hết hạn), so với mô hình Kickstarter trên cùng tập kiểm tra (đưa vào ai-service ngày 08/12/2026, xem bên dưới).
  - Dữ liệu mẫu đủ trường hợp (`npm run seed:coverage`): đủ 25/25 lĩnh vực, đủ trạng thái chiến dịch (kể cả bị từ chối, bị hủy), yêu cầu hoàn tiền và báo cáo vi phạm đang chờ, ví có đủ kiểu yêu cầu rút. Tài liệu báo cáo gom về `Document/` (đề cương, bộ test case, wireframe, sơ đồ kiến trúc, kịch bản thuyết trình).

- Cam kết trả sau và giải ngân (25/11/2026, migration `1790000000032`–`1790000000036` cần chạy khi deploy):
  - **Ủng hộ chỉ tạo cam kết, chưa thu tiền** (như Kickstarter): khi dự án đạt mục tiêu, cam kết chuyển sang chờ thanh toán, người ủng hộ được báo qua thông báo/email để trả bằng QR SePay trong 7 ngày (nhắc 1 lần trước 2 ngày); quá hạn thì cam kết hết hiệu lực và bị trừ khỏi tổng; dự án thất bại thì cam kết được nhả. Ví Góp Mầm, Stripe và ví demo không nhận khoản ủng hộ mới (ví ẩn nhưng giữ lại, bật nạp bằng `WALLET_TOPUP_ENABLED`).
  - **Tài khoản nhận tiền theo chiến dịch**: bước riêng trong form tạo chiến dịch, bắt buộc trước khi gửi duyệt, lưu/đổi cần OTP. Mỗi tài khoản người dùng có thêm tài khoản ngân hàng mặc định (Cài đặt › Tài khoản), tự điền vào bước nhận tiền và form hoàn tiền.
  - **Giải ngân một lần**: tab "Giải ngân" của admin liệt kê dự án thành công (đã thu / còn thiếu, tài khoản nhận); ghi mã chuyển khoản + chứng từ (cần OTP), báo chủ dự án; sau giải ngân không hoàn tiền được nữa.
  - **Luật cam kết**: mỗi chiến dịch 1 cam kết mở, tối đa 5 chiến dịch cùng lúc (2 với tài khoản dưới 30 ngày), phải xác minh email; bỏ cam kết nhiều lần trong 12 tháng thì cảnh báo → giới hạn → khóa tài khoản. Trang dự án hiện tỷ lệ người ủng hộ từng trả tiền đúng hạn.
  - **Dò tài khoản clone** cho admin: trùng IP/tài khoản ngân hàng với chủ dự án, nhiều người ủng hộ chung IP (riêng dấu hiệu này tối đa mức Vừa), nhiều tài khoản đăng nhập luân phiên trên cùng IP + trình duyệt, tài khoản tạo sẵn không hoạt động dùng chung IP, tài khoản mới chỉ ủng hộ một chiến dịch, cam kết dồn dập, tỷ lệ bỏ cam kết cao (luật ở ai-service, có dự phòng ở backend, quét 6 giờ/lần); hộp "Tài khoản nghi vấn" để hủy cam kết và khóa tài khoản. Từ 18/12/2026 các dấu hiệu yếu (1 người chung IP chủ dự án, nhóm chung IP, tài khoản mới) chỉ giữ điểm khi nhóm đó nắm phần lớn số tiền cam kết: trên dữ liệu mô phỏng, báo nhầm mức Vừa giảm 52,6% → 15,7%. Thêm mô hình nhóm tài khoản ảo `2026.12-sim.1` (học trên dữ liệu mô phỏng, chỉ nâng tối đa mức Vừa): bắt thêm 14% nhóm clone né từng ngưỡng, báo nhầm 16,7% (`docs/security/mang-va-phan-tich-ip.md` mục 3.6–3.7).
- Duyệt và phát hành theo kiểu Kickstarter (26/11/2026, không cần migration):
  - Quản trị viên chỉ duyệt, không kích hoạt thay; hàng đợi gắn nhãn "Quá 48 giờ" cho hồ sơ chờ quá hạn cam kết. Chế độ tự duyệt rủi ro thấp chỉ chuyển sang "Đã duyệt", không tự phát hành.
  - Chủ dự án bấm **Phát hành** ở Trang của tôi (chọn lại ngày kết thúc được); chiến dịch "Đã duyệt" không hiện ở trang công khai, lượt xem, bình luận, sổ cái, theo dõi, báo cáo, trang tổ chức và mục nổi bật. Bài cập nhật và kế hoạch mốc soạn được ngay từ khi được duyệt.
  - Thời gian gây quỹ 7–60 ngày tính từ lúc phát hành (trước là từ 1 tháng tính từ lúc tạo); ô ngày kết thúc nhắc dự trù thêm 2–3 ngày chờ duyệt và ước tính số ngày gây quỹ; gợi ý thời hạn của AI trừ đi thời gian chờ duyệt.
- Cân bằng tải trên AWS (27–28/11/2026, migration `1790000000039`):
  - Frontend và backend mỗi service chạy tối thiểu 2 task trải trên 2 vùng sẵn sàng, tự co giãn tới 4 task theo CPU trung bình (60%) và số request mỗi task; ALB chọn task ít request đang xử lý nhất; deploy cuốn chiếu, task mới hỏng thì tự quay lại bản cũ.
  - Job định kỳ (chốt chiến dịch hết hạn, hết hạn giao dịch, tất toán cam kết, nhắc người theo dõi, dọn thông báo, cảnh báo rủi ro, mốc quá hạn) dùng khóa trong bảng `scheduler_locks` để chỉ một instance chạy mỗi lượt; lỗi CSDL thì bỏ lượt chứ không chạy trùng.
  - Đã deploy và thử trên AWS (2 + 2 task khỏe trên 2 vùng, `gopmam.com` hoạt động); sau đó hạ tầng được tắt (giữ ECR) để tiết kiệm chi phí.
- Cải tiến dự đoán thành công (02/12/2026, mô hình `2026.12-real.3`, không cần migration):
  - Notebook chia theo thời gian 70% huấn luyện / 10% chọn cấu hình / 20% kiểm tra; so sánh 6 nhóm với 15 nhóm lĩnh vực Kickstarter, có/không trọng số ưu tiên dữ liệu gần đây, thử hiệu chỉnh xác suất (isotonic/sigmoid) và chỉ thay mô hình khi tốt hơn bản đang chạy.
  - Chọn HistGradientBoosting 15 nhóm + trọng số gần đây: ROC-AUC 0,728 (bản trước 0,708), Brier 0,207; hiệu chỉnh không tốt hơn nên không dùng. Lĩnh vực Góp Mầm được ánh xạ sang nhóm Kickstarter theo tên (backend gửi thêm `categoryName`).
  - Demo Streamlit `ai-service/demo/` (dự đoán thử, thử thay mục tiêu/số ngày/lĩnh vực, biểu đồ hiệu chuẩn) chạy trên máy hoặc mục 7 của notebook Colab; test kiểm tra bản demo cho kết quả khớp ai-service.
- Thêm dữ liệu huấn luyện công khai (03/12/2026, mô hình `2026.12-real.4`, không cần migration):
  - Mục 2b: Kickstarter của Web Robots (mỗi năm 1 đợt thu thập 2018–2026, 334.567 dự án 2009–2026), thử 2 đặc trưng mới `has_video` và `owner_campaign_count` (dự án thứ mấy của người tạo). Bộ này thiếu dự án thất bại nên notebook đo mức thiếu trên các dự án có trong cả bộ Kaggle (hệ số 1,63) và đặt trọng số cho dự án thất bại.
  - Kết quả: chọn 7 đặc trưng (thêm số dự án của chủ, không lấy video vì làm kết quả kém đi trên tập kiểm tra), ROC-AUC 0,856 so với 0,796 của bản `2026.12-real.3` trên cùng tập kiểm tra, Brier đã bù độ lệch 0,154 (cũ 0,206). Số dự án của chủ là yếu tố quan trọng nhất; backend chỉ đếm chiến dịch **đã phát hành** (không tính bản nháp, chờ duyệt, bị từ chối) để không tăng điểm bằng cách tạo nhiều bản nháp.
  - Mục 5b: mô hình thử nghiệm cho dự án sinh kế trên Kiva (655.196 khoản vay 2014–2017, 93,6% đủ tiền): ROC-AUC 0,827 với đặc trưng giống Góp Mầm (0,896 khi thêm kỳ hạn, cách trả, số người vay), chưa đưa vào hệ thống.
  - Backend gửi `ownerCampaignCount` = thứ tự chiến dịch trong các dự án đã phát hành của chủ (theo ngày bắt đầu, cả với lịch sử dự án đã kết thúc); ai-service, demo và thẻ dự đoán hiểu 2 đặc trưng mới, gộp yếu tố "video" của mô hình với phần tự học từ Góp Mầm.
  - Bản sao các bộ dữ liệu gốc (Kickstarter Kaggle + Web Robots, Kiva, IEEE-CIS, DonorsChoose; ~7,5 GB) lưu ở `ai-service/data/datasets/` (không đưa lên Git) bằng `ai-service/scripts/download_datasets.py`, kèm `MANIFEST.md`, `SOURCE.json` (nguồn, giấy phép, SHA-256) và 1.000 dòng đầu mỗi file để trình bày.
- Thu gọn hoàn tiền theo mô hình Kickstarter (03/12/2026, không cần migration):
  - Bỏ API người ủng hộ tự yêu cầu hoàn (`POST /donations/:id/refund-request`, quy tắc 7 ngày) và job tự hoàn tiền (`finance.auto-refund`). Thay vào đó: rút cam kết trước khi dự án kết thúc; dự án không đạt hoặc bị hủy thì cam kết tự giải phóng, không trừ tiền.
  - Hoàn tiền chỉ còn là ngoại lệ do admin xử lý khi tiền đã thu nhưng chưa giải ngân: hệ thống mở hồ sơ hoàn cho khoản đã thu của chiến dịch bị dừng (thất bại/hủy/từ chối), admin chuyển khoản trả lại rồi duyệt (OTP, audit); admin vẫn hoàn trực tiếp được một khoản. Chính sách ghi ở chú thích đầu `FinanceService`.
  - Biên nhận chỉ hiện hồ sơ hoàn (nếu có) và ô bổ sung tài khoản nhận; FAQ, trang liên hệ, chính sách bảo mật, thông báo chiến dịch thất bại sửa theo.
- Giao diện tiếng Anh + đăng ký + trình tự tạo chiến dịch (06–07/12/2026, không cần migration):
  - Chọn ngôn ngữ Tiếng Việt / English ở chân trang (cookie `gm_lang`, `<html lang>` theo lựa chọn). Từ điển `frontend/src/lib/i18n/en.ts` (khóa là câu tiếng Việt, câu chưa dịch giữ tiếng Việt); `getT()` cho component server, `useT()` cho client. Đợt 1 dịch phần người ủng hộ thấy: header, footer, trang chủ, đăng nhập/đăng ký, trang dự án, trang ủng hộ, hộp hỏi đáp, thông báo quyền riêng tư, trang lỗi. Nội dung do người dùng viết (tên, câu chuyện dự án), thông báo lỗi từ máy chủ, trang quản trị và trình tạo chiến dịch vẫn tiếng Việt. Test `src/lib/i18n/en.test.mjs` kiểm tra mọi câu `t("…")` đều có bản dịch và giữ đủ chỗ điền `{tên}`.
  - `/dang-ky` dùng chung thẻ của `/dang-nhap` (bỏ `RegisterForm`).
  - Tạo chiến dịch 8 bước theo thứ tự: thông tin chung → giới thiệu dự án (tên, mô tả ngắn, ảnh, video) → câu chuyện và rủi ro → mục tiêu và thời hạn → kế hoạch sử dụng vốn theo mốc (tổng ngân sách các mốc so với mục tiêu) → quà tri ân → tài khoản nhận tiền → kiểm tra và gửi duyệt.
  - Mỗi lĩnh vực ở `/bat-dau-gay-quy` có biểu tượng riêng; sửa chữ rớt dòng ở tiêu đề trang chủ và trang tạo chiến dịch.
- Giao diện tiếng Anh đợt 2 (07/12/2026, không cần migration): mọi trang ngoài khu quản trị đã có bản tiếng Anh — trình tạo chiến dịch, dashboard, cài đặt, thông báo, tổ chức, biên nhận, tìm kiếm, trang tĩnh; tiêu đề tab (`generateMetadata`), tên lĩnh vực, nhãn bộ lọc, loại hình tổ chức, chú thích ảnh, thông báo kiểm tra ô nhập; số tiền rút gọn theo ngôn ngữ (`formatVndShort(value, locale)`: "2,9 tỷ" / "2.9 billion ₫"). Còn tiếng Việt: trang quản trị, thông báo lỗi từ máy chủ, nội dung người dùng. Kèm: tiêu đề h1–h4 `text-wrap: pretty`, tắt nút con mắt có sẵn của Edge ở ô mật khẩu, bỏ phụ đề mục nổi bật trang chủ, câu dẫn trang đăng ký mới.
- Giao diện tiếng Anh cho trang quản trị (07/12/2026): mọi mục admin, hộp thoại, tiêu đề tab, nhãn trạng thái/vai trò/nhật ký kiểm toán, tên loại email (từ máy chủ) đều có bản tiếng Anh; giữ tiếng Việt cho cụm xác nhận "KHÔI PHỤC", tên lĩnh vực ở mục Cài đặt, lý do cảnh báo AI và lỗi từ máy chủ. Trang tạo chiến dịch hiện logo kèm chữ "GÓP MẦM" như header.
- Tính năng theo Kickstarter (07/12/2026, **migration `1790000000041`**: `campaigns.prelaunch_at`, `donations.ref_source`):
  - **Trang "Sắp ra mắt"**: chủ dự án đã được duyệt bật trong ô Phát hành ở dashboard (`PATCH /campaigns/:id/prelaunch`) → trang dự án công khai bản rút gọn với nút "Báo tôi khi mở gây quỹ" (dùng bảng theo dõi); khi phát hành, người đăng ký nhận thông báo + email. Chưa nhận ủng hộ/bình luận/báo cáo trước khi phát hành.
  - **Nguồn ủng hộ**: liên kết chia sẻ gắn `?ref=` theo kênh (Facebook, X, Zalo, Email, link sao chép…), trình duyệt ghi nguồn lần đầu theo chiến dịch (hoặc suy từ trang trước: trong Góp Mầm/trang khác/trực tiếp) và gửi kèm khoản ủng hộ; panel "Số liệu" có biểu đồ "Nguồn ủng hộ" + số người đăng ký trước khi mở và đã chuyển thành ủng hộ.
  - **Hồ sơ người tạo** `/nguoi-tao/[id]` (`GET /creators/:id`): số dự án đã phát hành/đạt mục tiêu/bài cập nhật, tổ chức đại diện, danh sách dự án; **huy hiệu** tự tính theo ngưỡng (tổ chức đã xác minh, đã gây quỹ thành công, người tạo quay lại ≥2 dự án, cập nhật đều đặn ≥3 bài, người ủng hộ tích cực ≥10 dự án công khai/12 tháng — khoản ẩn danh không tính). Khối "Người tổ chức" ở trang dự án hiện huy hiệu + liên kết hồ sơ.
  - Nhãn **"Góp Mầm chọn"** cho dự án nổi bật (thẻ + trang dự án); **lọc nhanh** ở `/tim-kiem` (`?nhanh=`: Góp Mầm chọn, Sắp đạt mục tiêu, Sắp kết thúc, Mới mở, Sắp ra mắt) với tham số mới `featured`, `launchedWithinDays`, `upcoming`; mục **"Rủi ro và thách thức"** tách khỏi câu chuyện (`splitRisks`).
- Chỉnh luồng gây quỹ cho tổ chức (08/12/2026, **migration `1790000000043`**: `organization_members.can_create_campaigns`; thành viên đã có giữ quyền tạo dự án):
  - Tổ chức bị tạm ngưng: dự án đã duyệt không phát hành/bật trang sắp ra mắt được, dự án đang gây quỹ tạm dừng nhận khoản mới (trang dự án ẩn nút ủng hộ); người đại diện vẫn đăng cập nhật, báo cáo tiến độ.
  - Người đại diện quản lý cả dự án cộng tác viên tạo: sửa và gửi duyệt hồ sơ (không đổi đơn vị thụ hưởng, không xóa), xem tài khoản nhận tiền, phát hành, đăng cập nhật/tiến độ/mức quà/FAQ — trong "Tổ chức của tôi" (`GET /campaigns/collaborator-campaigns` thay `awaiting-publish`).
  - Quyền mới **"Tạo dự án cho tổ chức"** cho cộng tác viên (mời mới mặc định tắt).
  - Dự án bỏ gắn tổ chức thì gỡ tài khoản nhận tiền của tổ chức, người tạo phải khai tài khoản riêng.
- AI: mô hình riêng cho lĩnh vực Giáo dục và kiểm chứng trên dữ liệu Việt Nam (08/12/2026, không cần migration):
  - Trước đây Giáo dục được chấm bằng trung bình hai nhóm Publishing và Journalism của Kickstarter, nên luôn thấp hơn mọi lĩnh vực khác. Nay dùng mô hình `2026.12-edu.3` học trên DonorsChoose (notebook mục 5 sửa để đọc đúng bản Kaggle): trên cùng tập kiểm tra ROC-AUC 0,707 so với 0,536 của mô hình chung. Mô hình có ràng buộc mục tiêu lớn hơn không làm xác suất tăng (bản không ràng buộc cho dự án đầu tay từ 80 triệu trở lên 79–87%).
  - ai-service chỉ dùng mô hình khi `education_success_metrics.json` ghi `recommended: true`, kể cả khi chấm lịch sử cho lớp tự học; "Xuất bản" vẫn theo Publishing; `/health` báo `education_prediction` (thiếu thì không chuyển sang `degraded`); thẻ dự đoán ghi nguồn DonorsChoose.
  - Script cào dữ liệu công khai của GiveNow, Comicola (`ai-service/scripts/scrape_*.py`) và đánh giá mô hình trên đó (`evaluate_vietnam.py`, `evaluate_kickstarter_vietnam.py`): GiveNow 161 chiến dịch đã đóng ROC-AUC 0,651, Comicola gần ngẫu nhiên; với 21 chiến dịch Giáo dục của GiveNow, dự đoán trung bình 57% thay vì 70% (thực tế 14%), mẫu còn quá nhỏ để kết luận về khả năng xếp hạng.
- AI: gọn notebook và đánh giá mô hình rủi ro lúc duyệt (09/12/2026, không cần migration):
  - Notebook `2026.12-real.5`: chỉ huấn luyện các mô hình đang dùng (mục 2 gộp 2b với cấu hình đã chốt; bỏ các phương án đã so xong, Isolation Forest, Kiva), bảng lịch sử thay đổi làm mới. Huấn luyện lại cho mô hình trùng khớp bản cũ, chỉ đổi nhãn phiên bản trong metrics.
  - Mô hình rủi ro lúc duyệt `2026.12-susp.3` (giống dự án bị Kickstarter đình chỉ; bản này xóa mọi hậu tố "(Suspended)" lặp trong tên, bản susp.2 còn lọt nhãn): ngưỡng gắn cờ chọn trên tập valid, chiến dịch bị gắn cờ được nâng lên mức Vừa (không bao giờ lên mức Cao). Kết quả ROC-AUC test 0,633 (chỉ nhìn mục tiêu 0,516), nhưng trên valid cả mức 1% và 2% đều dưới 3 lần mặt bằng (2,53 và 2,74) nên **không xuất mô hình**; ai-service giữ cảnh báo lúc duyệt theo luật. Ghi trong báo cáo chương 4.
- Bỏ vai trò "chủ dự án" tự khai, thay bằng **xác minh người tạo dự án** theo cách Kickstarter (09/12/2026, **migration `1790000000047`**):
  - `users.role` chỉ còn `user` | `admin`; thêm `legal_name`, `creator_verified_at`. Migration đánh dấu đã xác minh cho người đã có dự án gửi duyệt hoặc đại diện/cộng tác cho tổ chức, rồi chuyển `campaign_owner` về `user`.
  - Đăng ký không còn ô "Tôi muốn gây quỹ"; ai cũng soạn nháp được, nhưng `POST /campaigns/:id/submit` cần đã xác minh (403 `creator_verification_required` kèm mục còn thiếu). `GET/POST /users/me/creator-verification`: cần email đã xác minh, họ tên pháp lý đủ họ tên, số điện thoại, đồng ý điều khoản người tạo; xác minh một lần, họ tên pháp lý khóa sau đó; audit `user.creator_verify` không ghi dữ liệu cá nhân.
  - Giao diện: dòng "Người tạo dự án" ở Cài đặt › Tài khoản, khung xác minh ở bước Kiểm tra của trình tạo dự án, nhãn ở menu tài khoản theo trạng thái xác minh. Admin lọc người dùng theo xác minh người tạo, chỉ còn cấp/thu quyền quản trị, xem họ tên pháp lý trong hồ sơ tài khoản.
- Gỡ hẳn kênh thẻ Stripe và dọn CSDL (09/12/2026, **migration `1790000000048`**): bỏ gói `stripe`, endpoint `stripe-checkout`/`stripe-sync`/`POST /payments/stripe/webhook`, biến `STRIPE_*` (env, compose, Terraform); bỏ 4 cột `donations.payment_customer_ref`, `payment_method_ref`, `setup_session_ref`, `charge_attempts` và bảng sao lưu `campaign_totals_backup_1780000000000`; khoản cũ `payment_method = 'balance'` (ví Góp Mầm đã gỡ) chuyển về `wallet`.

- Siết kiểm duyệt theo Kickstarter (12/12/2026, **migration `1790000000049`–`1790000000050`**):
  - Chiến dịch: thu hồi duyệt, tạm dừng có bù thời gian (cam kết vẫn rút/đổi được khi tạm dừng), đình chỉ kèm mã quy tắc hủy mọi cam kết và hoàn khoản đã thu, kể cả dự án đã thành công nhưng chưa giải ngân (khoản chờ thanh toán tự hủy, tiền chuyển muộn tự mở hồ sơ hoàn).
  - Tổ chức: tạm ngưng kéo theo tạm dừng dự án, **thu hồi xác minh** vĩnh viễn (đình chỉ dự án đang gây quỹ, từ chối hồ sơ chưa phát hành), quản trị viên đổi người đại diện.
  - Khóa tài khoản (tay hoặc tự động vì bỏ cam kết) tạm dừng dự án của người đó, tạm ngưng tổ chức họ đại diện và gỡ trang "Sắp ra mắt"; thanh điều hướng quản trị nhắc chiến dịch tạm dừng quá 7 ngày.
- Bảo mật mạng và giám sát trên AWS (16/12/2026, không có migration mới), đã chạy tại gopmam.com:
  - **AWS WAF** gắn vào load balancer: chặn SQL injection, XSS, đọc file hệ thống và giới hạn yêu cầu theo IP; mỗi dịch vụ một **security group** (AI, Redis, MySQL chỉ nhận kết nối từ backend; load balancer chỉ nhận từ Cloudflare); bảng **CloudWatch** 8 biểu đồ và 7 cảnh báo. Thay cho ModSecurity và Prometheus/Grafana vốn chỉ chạy được ở Docker. Kiểm tra lại bằng `node infra/scripts/verify-aws.mjs https://gopmam.com`.
  - Phân tích IP người ủng hộ theo dải mạng, nhà mạng và quốc gia (GeoIP đóng sẵn trong image backend); hộp thoại "Tài khoản nghi vấn" nêu người góp khoản lớn bất thường và minh chứng chung IP, cùng dải mạng, trung tâm dữ liệu/VPN, trùng ngân hàng và các lần đổi quốc gia.
  - Mỗi tài khoản chỉ giữ một phiên đăng nhập; thiết bị cũ được báo lý do bị đăng xuất.
  - Giao dịch SePay thật trên AWS được xác nhận qua IPN: cam kết → dự án đạt mục tiêu → quét QR → "Đã thu".
- Sổ cái theo luồng cam kết trước, thu tiền sau (16/12/2026): tách tổng **Đã cam kết** và **Đã thu**, mỗi khoản có trạng thái và ngày thu; `npm run seed:pledges` đưa dữ liệu mẫu cũ về đúng luồng (mỗi người một cam kết cho mỗi dự án).

- Mạng ba tầng và phát hiện tấn công (16/12/2026, migration `1790000000052`): tầng công khai, ứng dụng, dữ liệu tách riêng, chiều ra qua NAT Gateway; mục **An ninh mạng** trong Cảnh báo rủi ro cho quản trị viên xem cảnh báo và chặn IP có thời hạn bằng OTP. Kết quả diễn tập tấn công, đo tải, tự co giãn và tắt thử một task ở [tài liệu bảo mật mạng](docs/security/mang-va-phan-tich-ip.md); chạy lại bằng `infra/scripts/attack-drill.mjs` và `load-test.mjs`.
- Minh chứng an ninh mạng (17/12/2026): mỗi cảnh báo có phần **Minh chứng** (nguồn nhật ký, điều kiện báo, số sự kiện, luật, cổng, đích); `node infra/scripts/demo-attack-local.mjs` diễn tập dò mật khẩu ngay trên Docker; [bảng minh chứng và câu hỏi dễ gặp](docs/security/minh-chung-an-ninh-mang.md). Thanh bên trang quản trị tự co theo chiều cao màn hình để không che mục cuối.
- Kiểm thử lại phần mạng trên AWS (17/12/2026, không có migration mới): tường lửa và phân vùng mạng đạt; diễn tập lần hai phát hiện đủ 5 kịch bản trong 52–168 giây, không báo nhầm truy cập bình thường. Đã che mã OTP trong nhật ký gửi email. Báo cáo và sơ đồ kiến trúc cập nhật theo mạng ba tầng. Hạ tầng AWS **đã tắt** để tiết kiệm chi phí (giữ image, kho ảnh và bản sao lưu CSDL).

- Huấn luyện lại mô hình (18/12/2026): dự đoán thành công và gian lận lên bản `2026.12-real.8`; thêm mô hình nhóm tài khoản ảo `2026.12-sim.1` học trên dữ liệu mô phỏng.
- Giải thích luồng tiền cho người dùng (19/12/2026): trang `/bat-dau-gay-quy` có mục mô tả cam kết → xét mục tiêu → 7 ngày thanh toán → giải ngân một lần, thêm 2 câu hỏi thường gặp; các bước ở trang chủ sửa theo.
- Sửa câu chữ (23/12/2026): nhật ký kiểm toán có nhãn cho mọi hành động, sửa nội dung hộp nhập mã OTP và tên trang gợi ý cá nhân hóa.
- Kiểm chứng AI trên 50 ca có nhãn (25/12/2026), kết quả ở [mục 12](#12-kiểm-thử).
- Khoản chi theo đúng luồng thu tiền (31/12/2026, không có migration mới): dự án chưa kết thúc gây quỹ chỉ đăng được tiến độ, chưa ghi được khoản chi; dữ liệu mẫu cũ sửa theo bằng `npm run seed:pledges`. Mục dòng tiền ở `/bat-dau-gay-quy` rút gọn; các ô "Bước 1–4" ở trang này và hai trang gây quỹ cho tổ chức bỏ nền tối, thành thẻ trắng nền minh họa nhạt.
- Xử lý cảnh báo rủi ro (31/12/2026): cảnh báo quản trị viên đã xác nhận hoặc bỏ qua chỉ mở lại khi dữ liệu xấu đi rõ; hộp thoại **Tài khoản nghi vấn** nêu được người liên quan với mọi loại lý do và hoàn được từng khoản đã trả khi dự án chưa giải ngân; thẻ cảnh báo về chủ dự án có nút xem chủ dự án và tạm dừng dự án; cảnh báo nghi lách lệnh khóa nêu rõ trùng với tài khoản nào. Cảnh báo của dự án đang tạm dừng được giữ lại tới khi quản trị viên kết luận; danh sách tách rõ cảnh báo quản trị viên đã xác nhận với cảnh báo hệ thống tự đóng; cảnh báo về tài khoản có nút khóa tài khoản. Công thức điểm và ngưỡng mức cảnh báo không đổi.

> Các mục có ngày ở trên là nhật ký thay đổi, mô tả hệ thống tại thời điểm đó. Phần đã bị thay thế về sau (ví Góp Mầm, thẻ Stripe, tự hoàn tiền) không còn trong bản hiện tại; cách hoạt động hiện nay xem mục 5 và 6.

_Cập nhật lần cuối: 31/12/2026._

### 15.2. Hạn chế

- Mô hình AI được huấn luyện trên dữ liệu công khai của nền tảng nước ngoài (Kickstarter, DonorsChoose, IEEE-CIS); hiệu năng trên người dùng Việt Nam cần đánh giá lại khi nền tảng có dữ liệu thật.
- Hoàn tiền khoản SePay phải chuyển khoản thủ công (SePay không có API hoàn tiền); giải ngân cho chủ dự án là admin chuyển khoản thủ công rồi ghi mã chuyển khoản, chưa chuyển tiền tự động hay trực tiếp tới tổ chức thụ hưởng.
- Xác minh tổ chức dựa trên ảnh giấy phép do quản trị viên đối chiếu thủ công; chưa tra cứu được nguồn dữ liệu đăng ký chính thức.
- Chưa có kiểm thử đầu-cuối tự động; 29 test case thủ công (chủ yếu về ủng hộ, thanh toán SePay, hoàn tiền) chưa chạy.
- Chống trùng ảnh giấy phép tổ chức chỉ so khớp từng byte (SHA-256): ảnh chụp lại hay cắt/nén khác đi vẫn qua được, quản trị viên vẫn phải đối chiếu bằng mắt. Ảnh tải lên trước ngày 17/11/2026 chưa có dấu vân nên chỉ so được theo đường dẫn.
- Chưa có kênh thẻ (Stripe chưa hỗ trợ pháp nhân Việt Nam nên đã gỡ). Người ủng hộ có thể không trả tiền sau khi dự án đạt mục tiêu, nên số thực thu có thể thấp hơn số cam kết.
- Trên 50 ca kiểm chứng, mô hình dự đoán chưa hơn cách đoán theo số đông với dự án Việt Nam, và cảnh báo gian lận còn báo nhầm 30,8% ca bình thường; quản trị viên phải xem lại trước khi quyết định.
- File CSV xuất thống kê không đặt được độ rộng cột: mở bằng Excel, cột ngày có thể hiện `#####` cho tới khi nới rộng cột.

### 15.3. Hướng phát triển

- Thêm kênh thẻ qua cổng hỗ trợ Việt Nam, thêm ví điện tử và eKYC qua nhà cung cấp chuyên nghiệp; ký quỹ và giải ngân theo mốc tiến độ.
- Thông báo đẩy (push) và email tóm tắt cập nhật cho người theo dõi.
- Luồng "nhận trang tổ chức" (tìm tổ chức có sẵn trong danh bạ rồi gửi yêu cầu quản lý) và chuyển tiền trực tiếp cho tổ chức thụ hưởng.
- Cập nhật mô hình AI định kỳ, giám sát trôi dữ liệu (drift), đánh giá công bằng giữa các nhóm dự án; phân tích mạng lưới để phát hiện nhóm tài khoản thông đồng.
- Ứng dụng di động, đa ngôn ngữ và đa loại tiền tệ.

---

## 16. Tài liệu liên quan

| Tài liệu               | Đường dẫn                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| Đặc tả API (OpenAPI)   | [`docs/api/openapi.yaml`](docs/api/openapi.yaml)                                           |
| Cấu trúc dự án         | [`docs/architecture/project-structure.md`](docs/architecture/project-structure.md)         |
| Quyết định kiến trúc   | [`docs/architecture/adr-001-backend-stack.md`](docs/architecture/adr-001-backend-stack.md) |
| Thiết kế cơ sở dữ liệu | [`docs/database/`](docs/database/README.md)                                                |
| Kiểm thử               | [`docs/testing/`](docs/testing/README.md)                                                  |
| Bộ test case thủ công  | [`TESTCASE_GOPMAM.xlsx`](Document/05_KiemThu/TESTCASE_GOPMAM.xlsx)                         |
| Vận hành               | [`docs/operations/`](docs/operations/README.md)                                            |
| Bảo mật mạng           | [`mang-va-phan-tich-ip.md`](docs/security/mang-va-phan-tich-ip.md) · [`minh-chung-an-ninh-mang.md`](docs/security/minh-chung-an-ninh-mang.md) |
| Báo cáo cuối kỳ        | [`Document/07_Bao_Cao/main.pdf`](Document/07_Bao_Cao/main.pdf)                             |
| Hạ tầng                | [`infra/README.md`](infra/README.md)                                                       |
| Dữ liệu và mô hình AI  | [`ai-service/data/README.md`](ai-service/data/README.md)                                   |

---

<div align="center">

**Góp Mầm** · Đồ án tốt nghiệp · 2026

</div>
