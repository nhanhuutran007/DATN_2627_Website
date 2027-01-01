# KỊCH BẢN GIỚI THIỆU WEBSITE GÓP MẦM

> Đề tài: **Xây dựng nền tảng gây quỹ cộng đồng Góp Mầm ứng dụng Gradient Boosting dự đoán kết quả chiến dịch, phát hiện giao dịch bất thường và gợi ý dự án theo phương pháp lai** (DATN_2627)
> SV: Trần Hữu Nhân, Nguyễn Nhật Hào · GVHD: ThS. Dương Hữu Phước
> Thời lượng dự kiến: **20–25 phút** (nói + demo) + phần hỏi đáp

**Quy ước trong kịch bản:**
- Đoạn in nghiêng trong ngoặc kép là **lời nói** — đọc tự nhiên, không cần thuộc từng chữ.
- `[DEMO]` là **thao tác trên màn hình** song song khi nói.
- `[Mẹo]` là lưu ý riêng cho người trình bày, không nói ra.

---

## 0. Chuẩn bị trước buổi giới thiệu (làm tối nay / sáng mai)

- [ ] Bật Docker, build lại nếu vừa pull, chạy đủ 7 dịch vụ (nginx, frontend, backend, ai-service, mysql, redis, phpmyadmin). Mở `http://localhost:8080`.
- [ ] **Seed lại dữ liệu sát giờ trình bày** (ngày trong seed tính theo lúc chạy — để các chiến dịch "sắp hết hạn", "mốc quá hạn" hiện đúng). Cảnh báo "Bếp cơm 0 đồng" không có trong bộ seed chính: trong `backend/` chạy thêm `npm run seed:risk-test -- --tong-hop`, rồi vào **Cảnh báo rủi ro** bấm **Quét lại**.
- [ ] Kiểm tra AI: `http://localhost:8000/api/v1/health` (cần chạy kèm `-f infra/compose.dev.yaml`) báo `ready`, mô hình dự đoán và gian lận `2026.12-real.8`, nhóm tài khoản ảo `2026.12-sim.1`.
- [ ] Chuẩn bị **3 cửa sổ ở 3 trình duyệt riêng**, cửa sổ 2 và 3 đăng nhập sẵn cho đỡ mất thời gian gõ. Không mở nhiều cửa sổ ẩn danh của cùng một trình duyệt: chúng dùng chung phiên, đăng nhập tài khoản sau sẽ đè tài khoản trước.
  | Cửa sổ | Tài khoản | Vai trò |
  |---|---|---|
  | 1 (Chrome) | (chưa đăng nhập) → sau đó `user1@gopmam.com` | Khách → Người ủng hộ |
  | 2 (Chrome ẩn danh) | `owner2@gopmam.com` (Trần Thị Bích) | Chủ dự án — có chiến dịch demo "Hỗ trợ nông dân trồng rau sạch hữu cơ" |
  | 3 (Edge) | tài khoản quản trị | Quản trị viên |
  Mật khẩu chung: `Test@123`.
- [ ] Mở sẵn hộp thư (hoặc log backend) để lấy **mã OTP** khi demo thao tác nhạy cảm của admin.
- [ ] Chuẩn bị sẵn 1 chiến dịch **đã đạt mục tiêu** có khoản cam kết ở trạng thái **chờ thanh toán** (để demo quét QR SePay một khoản nhỏ), và 1 chiến dịch đang gây quỹ để demo cam kết mới.
- [ ] Trước phần an ninh mạng khoảng 5 phút, chạy `node infra/scripts/demo-attack-local.mjs` để có sẵn cảnh báo dò mật khẩu.
- [ ] Mở sẵn: README, file `TESTCASE_GOPMAM.xlsx` (sheet `ThongKe`), sơ đồ kiến trúc, notebook Colab (phòng khi thầy hỏi AI).
- [ ] Zoom trình duyệt hợp lý cho máy chiếu (web đã tự hiển thị 90% trên laptop).

---

## 1. Mở đầu (≈ 1 phút)

> *"Em chào thầy. Hôm nay nhóm em xin giới thiệu đồ án tốt nghiệp với đề tài **Xây dựng nền tảng gây quỹ cộng đồng Góp Mầm ứng dụng Gradient Boosting dự đoán kết quả chiến dịch, phát hiện giao dịch bất thường và gợi ý dự án theo phương pháp lai**. Góp Mầm là nền tảng gây quỹ cộng đồng cho các dự án xã hội và khởi nghiệp, có ba mô-đun trí tuệ nhân tạo hỗ trợ ra quyết định."*
>
> *"Phần trình bày gồm 6 nội dung: bài toán đặt ra, các tác nhân và vai trò trong hệ thống, kiến trúc và công nghệ, sau đó là demo trực tiếp theo từng vai trò, phần AI, và cuối cùng là kiểm thử, hạn chế, hướng phát triển."*

---

## 2. Bài toán và hướng giải quyết (≈ 2 phút)

> *"Gây quỹ cộng đồng giúp các nhóm khởi nghiệp, câu lạc bộ, tổ chức xã hội huy động vốn từ nhiều người thay vì phụ thuộc một nhà đầu tư lớn. Tuy nhiên các nền tảng hiện nay còn 4 vấn đề:"*
>
> 1. *"**Người ủng hộ** khó tìm được dự án phù hợp khi số chiến dịch ngày càng nhiều."*
> 2. *"**Chủ dự án** không biết hồ sơ của mình có khả năng đạt mục tiêu hay không trước khi phát hành."*
> 3. *"**Ban quản trị** phải tự xử lý thông tin sai lệch, giao dịch bất thường, nguy cơ gian lận."*
> 4. *"Và quan trọng nhất là **tiền sau khi gây quỹ được dùng thế nào thì thiếu minh bạch**, làm giảm niềm tin."*
>
> *"Góp Mầm giải quyết bằng cách hỗ trợ **trọn vòng đời chiến dịch**: tạo hồ sơ → xét duyệt → kêu gọi ủng hộ → thanh toán → cập nhật tiến độ kèm chứng từ chi tiêu → kết thúc. Ngoài cá nhân, hệ thống còn cho phép **tổ chức xã hội đã xác minh** nhận gây quỹ. Điểm nhấn là **3 mô-đun AI**: gợi ý dự án, dự đoán khả năng thành công và phát hiện gian lận — với nguyên tắc **AI chỉ hỗ trợ, quyết định cuối cùng luôn do con người**."*

---

## 3. Tác nhân và vai trò trong hệ thống (≈ 3 phút)

> *"Trước khi demo, em xin trình bày các tác nhân. Hệ thống có **6 tác nhân**, nhưng về mặt phân quyền chỉ có **2 vai trò** lưu trong cơ sở dữ liệu: `user` – người dùng và `admin` – quản trị viên. Chủ dự án là người dùng đã được **xác minh người tạo**, không phải vai trò riêng."*

| # | Tác nhân | Là ai | Làm được gì |
|---|---|---|---|
| 1 | **Khách truy cập** | Chưa đăng nhập | Xem trang chủ, khám phá theo lĩnh vực, tìm kiếm + lọc dự án, xem chi tiết dự án, sổ cái giao dịch công khai, nhật ký chi tiêu, danh bạ tổ chức; đăng ký tài khoản |
| 2 | **Người ủng hộ** (`user`) | Tài khoản đã đăng nhập | Cam kết ủng hộ (trả sau bằng QR SePay khi dự án đạt mục tiêu), rút cam kết trước hạn, chọn quà, gửi lời động viên, theo dõi dự án, bình luận – hỏi đáp, báo cáo vi phạm, nhận gợi ý AI cá nhân hóa (khi đồng ý), xem biên nhận, lịch sử ủng hộ |
| 3 | **Chủ dự án** | Tài khoản `user` đã xác minh người tạo | Tạo chiến dịch 8 bước, gửi duyệt, sửa khi bị yêu cầu bổ sung, tự bấm phát hành khi được duyệt, hủy chiến dịch (có điều kiện), khai tài khoản nhận tiền, quản lý mốc tiến độ, mức quà, đăng cập nhật + khai chi kèm chứng từ, xem số liệu (lượt xem, chuyển đổi, người theo dõi), xem ước lượng AI kèm gợi ý cải thiện. **Một chủ dự án vẫn có thể ủng hộ dự án khác** |
| 4 | **Người đại diện tổ chức** | Là tài khoản thường, **không phải vai trò riêng** | Đăng ký hồ sơ tổ chức kèm ảnh giấy phép, bổ sung khi được yêu cầu, cập nhật logo/sứ mệnh/liên hệ, mời cộng tác viên và gán từng quyền, theo dõi các chiến dịch gây quỹ cho tổ chức |
| 5 | **Quản trị viên** (`admin`) | Ban vận hành nền tảng | Duyệt – tạm dừng – kết thúc chiến dịch; giải ngân một lần (OTP); xác minh tổ chức; quản lý người dùng; xử lý báo cáo vi phạm, bình luận; xem cảnh báo rủi ro AI và cảnh báo an ninh mạng, chặn IP (OTP); xử lý hoàn tiền ngoại lệ, đối soát; quản lý lĩnh vực, dự án nổi bật, liên hệ hỗ trợ; nhật ký thao tác; sao lưu/khôi phục |
| 6 | **Hệ thống ngoài** | Dịch vụ bên thứ ba | Cổng thanh toán **SePay** (QR chuyển khoản, IPN), dịch vụ email, lưu trữ tệp (local/Amazon S3), đăng nhập Google, và **AI service** |

> *"Có hai điểm em muốn nhấn mạnh về phân quyền:"*
> - *"Người dùng **không thể tự đăng ký làm admin** — vai trò admin chỉ do admin khác cấp, và phải xác thực bằng mã OTP."*
> - *"Phân quyền kiểm tra ở server theo **cả vai trò lẫn quyền sở hữu**: ví dụ chủ dự án A không sửa được chiến dịch của chủ dự án B, hồ sơ chưa phát hành thì người ngoài nhận lỗi 404."*

---

## 4. Kiến trúc và công nghệ (≈ 2 phút)

`[DEMO]` Mở sơ đồ kiến trúc trong README (mục 8.1).

> *"Hệ thống gồm 3 ứng dụng độc lập đặt sau **một cổng vào duy nhất** (Nginx ở môi trường staging, bộ cân bằng tải ALB trên AWS):"*
> - *"**Frontend** Next.js 16, React 19 – render phía server để tối ưu SEO."*
> - *"**Backend** NestJS 12 với TypeORM – chia theo mô-đun nghiệp vụ: auth, users, campaigns, donations, payments, progress, organizations, finance, moderation, admin, network-security, ai… (21 mô-đun); mỗi mô-đun theo lớp Controller → Service → Repository → Entity."*
> - *"**AI service** viết bằng FastAPI + scikit-learn, tách riêng để nếu AI lỗi thì nghiệp vụ chính, nhất là thanh toán, vẫn chạy."*
> - *"Dữ liệu lưu ở **MySQL 8**, **Redis 7** dùng giới hạn tần suất truy cập."*
>
> *"Hệ thống có hai môi trường dùng chung một bộ image Docker. Môi trường **staging** chạy bằng Docker Compose để kiểm thử trước; môi trường **production** chạy chính thức trên **AWS** (ECS Fargate, ALB, RDS), dựng bằng Terraform: mạng chia ba tầng, cơ sở dữ liệu không có đường ra Internet, có tường lửa AWS WAF, giám sát CloudWatch và tự co giãn từ 2 tới 4 bản."*
>
> *"Cơ sở dữ liệu có 40 bảng, khóa chính UUID, xóa mềm cho dữ liệu quan trọng, thay đổi schema chỉ qua migration có rollback, và mọi thay đổi quan trọng đều ghi **nhật ký thao tác**."*

`[Mẹo]` Nếu thầy hỏi vì sao không dùng Spring Boot như đề cương: chuyển sang NestJS để dùng chung TypeScript với frontend, giữ nguyên kiến trúc nhiều lớp (ADR-001).

---

## 5. DEMO THEO TỪNG VAI TRÒ (≈ 12–14 phút)

> *"Sau đây em demo theo đúng hành trình của một chiến dịch, lần lượt qua từng vai trò."*

### 5.1. Khách truy cập (≈ 2 phút) — Cửa sổ 1, chưa đăng nhập

`[DEMO]` Trang chủ `/`
> *"Đây là trang chủ. Phần đầu là dải ảnh các dự án đang gây quỹ tự trôi, có thể kéo bằng chuột. Bên dưới là **6 dự án nổi bật** do quản trị viên chọn, và các dự án theo lĩnh vực."*

`[DEMO]` Vào **Khám phá** `/du-an` → chọn một lĩnh vực → vào **Tìm kiếm** `/tim-kiem`, lọc theo lĩnh vực, địa điểm, tỷ lệ hoàn thành, sắp xếp.
> *"Tìm kiếm và lọc được xử lý **phía server**: theo lĩnh vực, trạng thái, địa điểm, khoảng mục tiêu, tỷ lệ hoàn thành, thời gian còn lại, có phân trang 'Xem thêm'."*

`[DEMO]` Mở chiến dịch **"Hỗ trợ nông dân trồng rau sạch hữu cơ"**.
> *"Trang chi tiết dự án có thẻ gây quỹ dính bên phải: vòng tiến độ, số đã cam kết, người ủng hộ gần nhất / lớn nhất. Bấm vào đây sẽ mở **sổ cái giao dịch công khai**, tách riêng tổng **Đã cam kết** và **Đã thu**, mỗi khoản có trạng thái và ngày thu. Các con số đều **tính từ giao dịch**, không ai nhập tay được."*
>
> *"Kéo xuống có **Kế hoạch và ngân sách** theo từng mốc, **Nhật ký tiến độ & chi tiêu** — mỗi khoản chi đều kèm ảnh hóa đơn, chứng từ — và **điểm minh bạch** 0–100 của chiến dịch. Tiếp theo là Cập nhật, Chia sẻ, Người tổ chức, Lời động viên và Hỏi đáp."*

`[DEMO]` Bấm **Chia sẻ** (sao chép link, Facebook, X, …), mở hộp **hỏi đáp nhanh** góc phải dưới, gõ thử "dự án không đạt mục tiêu thì sao". Đổi ngôn ngữ Việt/Anh nếu còn thời gian.
> *"Khách có thể chia sẻ dự án và hỏi nhanh trong hộp hỗ trợ — gõ câu hỏi tự do, trợ lý trả lời; khi dịch vụ AI không dùng được, hệ thống khớp với các câu hỏi thường gặp."*

`[DEMO]` Mở `/to-chuc` (danh bạ tổ chức) → một trang tổ chức.
> *"Đây là danh bạ các **tổ chức đã xác minh**. Mỗi tổ chức có trang riêng: sứ mệnh, thông tin pháp lý, tổng tiền đã huy động và các chiến dịch gây quỹ cho tổ chức."*

### 5.2. Đăng ký / đăng nhập và bảo mật tài khoản (≈ 1 phút)

`[DEMO]` Bấm Ủng hộ → bị chuyển sang `/dang-nhap`. Nhập email → mật khẩu.
> *"Muốn ủng hộ phải đăng nhập. Trang đăng nhập hỏi email trước: email đã có tài khoản thì nhập mật khẩu, chưa có thì tạo tài khoản ngay. Mật khẩu phải đủ 8 ký tự, có hoa, thường, số và ký tự đặc biệt — kiểm tra ở cả trình duyệt và server. Có hỗ trợ **đăng nhập Google**."*
>
> *"Về bảo mật: đăng nhập sai 5 lần trong 15 phút sẽ bị khóa tạm; dùng JWT với **refresh token xoay vòng** — nếu ai đó dùng lại token cũ thì toàn bộ phiên bị thu hồi; mỗi tài khoản chỉ có **một phiên**, đăng nhập ở máy mới thì máy cũ bị đăng xuất. Đăng nhập xong, hệ thống đưa người dùng **quay về đúng trang đang xem**."*

### 5.3. Người ủng hộ (≈ 3 phút) — Cửa sổ 1, `user1@gopmam.com`

`[DEMO]` Trên trang dự án bấm **Ủng hộ** → trang `/du-an/[slug]/ung-ho`: chọn số tiền, chọn mức quà (nhập người nhận quà), viết lời động viên → **Cam kết ủng hộ** (chưa trừ tiền).
> *"Trang ủng hộ là trang riêng toàn màn hình. Người ủng hộ chọn số tiền, có thể chọn **mức quà** — khi chọn quà phải nhập họ tên, điện thoại, địa chỉ nhận, và thông tin này chỉ chủ dự án và admin xem được. Có thể gửi **lời động viên công khai**."*
>
> *"Góp Mầm theo mô hình **tất cả hoặc không**: người ủng hộ chỉ **cam kết**, khoản cam kết được tính ngay vào tiến độ nhưng chưa thu tiền. Khi chiến dịch **đạt mục tiêu**, hệ thống gửi email mời thanh toán; người ủng hộ có **7 ngày** để quét **QR SePay** (nhắc khi còn 2 ngày) — nhóm đã thử với **tiền thật**. Quá hạn thì khoản đó hết hạn và bị trừ khỏi tiến độ; chiến dịch không đạt hoặc bị hủy thì mọi cam kết được **nhả**, không ai mất tiền. Trạng thái chỉ đổi khi server **xác minh** IPN của SePay (khóa bí mật, đúng mã chuyển khoản, đúng số tiền); lỡ mất IPN thì hệ thống tự **đối soát** bằng API tra cứu. Mỗi cam kết có idempotency key, và có giới hạn số cam kết đang mở cùng số lần bỏ không trả để chống cam kết ảo."*

`[DEMO]` Màn hình cam kết thành công → quay lại trang dự án thấy tiến độ tăng + lời động viên. Sang chiến dịch đã đạt mục tiêu → khoản **chờ thanh toán** → **Thanh toán ngay** → quét QR → **Biên nhận** `/bien-nhan/[id]`.

`[DEMO]` Bấm **Theo dõi** dự án; viết một câu **hỏi đáp**; mở menu **Báo cáo chiến dịch** (chỉ cho xem form, có thể không gửi).
> *"Người ủng hộ có thể theo dõi dự án để nhận thông báo cập nhật, đặt câu hỏi cho chủ dự án, và **báo cáo vi phạm** nếu thấy dấu hiệu bất thường — hệ thống chặn tự báo cáo dự án của mình và báo cáo trùng."*

`[DEMO]` Mở **Trang của tôi** `/dashboard`: tổng đã ủng hộ, khoản ủng hộ của tôi, dự án đang theo dõi, **gợi ý AI**.
> *"Ở Trang của tôi, người ủng hộ thấy tổng số đã đóng góp, lịch sử ủng hộ, các dự án đang theo dõi, và **dự án được AI gợi ý** kèm lý do gợi ý. Lưu ý: hệ thống chỉ ghi nhận hành vi để cá nhân hóa khi người dùng **chủ động đồng ý**; rút lại đồng ý thì lịch sử hành vi bị xóa."*

> *"Người ủng hộ **không cần yêu cầu hoàn tiền**: trước hạn thì tự rút cam kết, chiến dịch không đạt hoặc bị hủy thì cam kết được nhả, chưa ai bị trừ tiền. Hoàn tiền chỉ là ngoại lệ do quản trị viên xử lý, ví dụ chiến dịch bị dừng sau khi đã thu tiền mà chưa giải ngân; khi đó người dùng khai tài khoản nhận hoàn."*

`[DEMO]` Chuông thông báo + `/thong-bao`, trang **Cài đặt** `/ho-so` (hồ sơ, ảnh đại diện, thông tin liên hệ công khai, tùy chọn thông báo, đồng ý AI).

### 5.4. Chủ dự án (≈ 3 phút) — Cửa sổ 2, `owner2@gopmam.com`

`[DEMO]` Bấm **Tạo chiến dịch** → trình tạo 8 bước (chỉ lướt qua các bước, không cần tạo hết).
> *"Chủ dự án tạo chiến dịch qua **8 bước toàn màn hình**: gây quỹ cho mình hay cho một tổ chức đã xác minh, lĩnh vực, địa điểm, mục tiêu tiền và thời gian, câu chuyện soạn bằng trình soạn thảo định dạng — HTML được làm sạch ở server để chống XSS —, ảnh bìa, kế hoạch theo mốc với ngân sách từng mốc, mức quà tặng, tài khoản nhận tiền (xác thực OTP), rồi xem lại và gửi duyệt. Muốn gửi duyệt, tài khoản phải được **xác minh người tạo**. Khi gửi duyệt hệ thống **sàng lọc** hồ sơ (điểm rủi ro, khuyến nghị) cho admin; được duyệt thì chủ dự án tự bấm **Phát hành** để bắt đầu gây quỹ 7–60 ngày."*

`[DEMO]` Vào `/dashboard` → mục chiến dịch của tôi: chỉ ra các trạng thái (nháp, chờ duyệt, cần bổ sung, đang gây quỹ…), nút **Sửa** ở hồ sơ cần bổ sung.
> *"Vòng đời chiến dịch: **Bản nháp → Chờ duyệt → (Cần bổ sung ⇄ Chờ duyệt) → Đã duyệt → Đang gây quỹ → Tạm dừng / Thành công / Không đạt → Kết thúc**. Mọi chuyển trạng thái đều kiểm tra theo ma trận ở server. Khi admin yêu cầu bổ sung, chủ dự án bấm Sửa, xem lý do của admin rồi gửi lại. Khi hết hạn, một **job tự động** chốt chiến dịch thành công hoặc không đạt và gửi thông báo."*

`[DEMO]` Chiến dịch "rau sạch" → panel **Số liệu**: lượt xem, tỷ lệ chuyển đổi, người theo dõi, biểu đồ theo ngày + **thẻ dự đoán AI**.
> *"Chủ dự án xem số liệu thật: lượt xem có chống đếm trùng, tỷ lệ chuyển đổi, biểu đồ tiền và lượt xem theo ngày. Đây là **ước lượng khả năng thành công** của AI, kèm so sánh với mặt bằng chung và yếu tố nào đang cộng / trừ điểm cho riêng chiến dịch này, cùng gợi ý cải thiện. Ước lượng này **không công khai** cho người ủng hộ để tránh ảnh hưởng quyết định của họ."*

`[DEMO]` Panel **Tiến độ**: đánh dấu mốc, đăng cập nhật kèm khoản chi + tải ảnh chứng từ. Panel **Mức quà** (danh sách người nhận quà).
> *"Đây là phần minh bạch: chủ dự án đăng cập nhật, mỗi khoản chi **bắt buộc kèm ảnh chứng từ**, tổng chi không được vượt số đã thu, một ảnh không dùng lại được cho khoản khác. Nếu mốc trễ hạn, hệ thống tự nhắc chủ dự án và hiển thị 'chậm tiến độ' công khai. Sau khi phát hành, muốn đổi hạn hay ngân sách mốc phải ghi lý do — lưu thành **lịch sử thay đổi kế hoạch** công khai và thông báo cho người ủng hộ."*

`[Mẹo]` Có thể mở thêm chiến dịch "Phòng khám lưu động cho người cao tuổi" để chỉ ví dụ mốc **quá hạn**.

### 5.5. Người đại diện tổ chức (≈ 1,5 phút)

`[DEMO]` Trang `/danh-cho-to-chuc` → `/to-chuc/dang-ky` (lướt form) → `/to-chuc/cua-toi`.
> *"Một tài khoản bình thường có thể đăng ký làm **người đại diện tổ chức** — quỹ, tổ chức phi lợi nhuận, doanh nghiệp xã hội. Họ nộp hồ sơ: tên, loại hình, số giấy phép, ảnh giấy phép, sứ mệnh, liên hệ. Mỗi tài khoản tối đa 3 hồ sơ, không trùng số giấy phép và không trùng ảnh giấy phép."*
>
> *"Trạng thái hồ sơ: **Chờ xác minh → Cần bổ sung / Đã xác minh / Bị từ chối**, tổ chức đã xác minh có thể bị **tạm ngưng** (dự án của tổ chức tạm dừng theo) hoặc **thu hồi** vĩnh viễn. Sau khi xác minh, thông tin pháp lý bị khóa, và ảnh giấy phép **không bao giờ lộ ra API công khai**."*

`[DEMO]` `/gay-quy-cho-to-chuc` → trang một tổ chức → nút **Gây quỹ cho tổ chức** (mở wizard với tổ chức chọn sẵn).
> *"Khi tổ chức đã xác minh, **bất kỳ ai** cũng có thể mở chiến dịch gây quỹ cho tổ chức đó — dịp sinh nhật, sự kiện, tưởng nhớ. Chiến dịch vẫn đi qua đúng quy trình duyệt, và trang dự án ghi rõ **đơn vị thụ hưởng**."*

### 5.6. Quản trị viên (≈ 3 phút) — Cửa sổ 3, tài khoản quản trị

`[DEMO]` `/admin` → **Tổng quan**.
> *"Trang quản trị có 11 mục: Tổng quan và 3 nhóm **Kiểm duyệt**, **Tài chính**, **Hệ thống**. Số việc đang chờ hiển thị ngay trên thanh điều hướng."*

**Nhóm Kiểm duyệt**

`[DEMO]` **Duyệt chiến dịch**: mở một hồ sơ chờ duyệt → xem thông tin, mốc, mức quà, **ước lượng AI (nhãn "Chỉ tham khảo")** → Phê duyệt / Yêu cầu bổ sung / Từ chối (có lý do). Với chiến dịch đã duyệt → **Thu hồi duyệt**; đang gây quỹ → **Tạm dừng / Kết thúc / Đình chỉ** (chọn mã quy tắc).
> *"Admin xét duyệt theo đúng ma trận trạng thái. Ước lượng AI chỉ là tham khảo, **không phải căn cứ duy nhất để từ chối**. Hệ thống có thể tự duyệt hồ sơ rủi ro thấp nhưng không bao giờ tự từ chối. Được duyệt rồi, chủ dự án tự bấm Phát hành. Từ chối, đình chỉ phải chọn mã quy tắc; mọi quyết định đều ghi lý do và gửi thông báo, email cho chủ dự án."*

`[DEMO]` **Xác minh tổ chức** → xem ảnh giấy phép → Xác minh / Yêu cầu bổ sung (ghi chú ≥ 10 ký tự).
> *"Admin đối chiếu giấy phép bằng mắt. Admin không được tự xét tổ chức mà chính mình đại diện — tránh xung đột lợi ích."*

`[DEMO]` **Cảnh báo rủi ro**, tab **Gian lận ủng hộ** → mở cảnh báo "Bếp cơm 0 đồng…", xem phần "góp X" của từng lý do → **Tài khoản nghi vấn**.
> *"Đây là đầu ra của **mô-đun phát hiện gian lận**. Mỗi cảnh báo có điểm rủi ro, nhóm nguyên nhân và cho biết chấm bằng luật kết hợp mô hình hay chỉ bằng luật dự phòng. AI **không tự khóa ai** — admin xem bằng chứng rồi mới quyết định."*

`[DEMO]` Tab **An ninh mạng** → bấm **Minh chứng** ở cảnh báo "Dò mật khẩu" → chỉ nút **Chặn IP**.
> *"Cứ 2 phút hệ thống đọc nhật ký để tìm năm kiểu tấn công: quét cổng, kết nối trái phép nội bộ, dò mật khẩu, tấn công web và gửi dồn dập. Cảnh báo này do em vừa cho một máy giả lập đăng nhập sai liên tục; mở ra thấy nguồn nhật ký, điều kiện báo và số sự kiện. Hệ thống không tự chặn: admin chọn thời hạn, nhập lý do và OTP. Trên máy này chỉ có nhật ký đăng nhập, bốn kiểu còn lại đã diễn tập trên AWS."*

`[DEMO]` **Báo cáo vi phạm** và **Bình luận**: xử lý một báo cáo (pending → reviewing → resolved/dismissed), tùy chọn tạm dừng chiến dịch hoặc ẩn bình luận.

**Nhóm Tài chính**

`[DEMO]` **Giao dịch** (lọc giao dịch bị gắn cờ), **Hoàn tiền** (hồ sơ ngoại lệ: duyệt → nhập OTP; nhập mã chuyển khoản thật), **Giải ngân** (chuyển một lần cho chủ dự án vào tài khoản nhận tiền đã khai, nhập OTP + mã giao dịch + chứng từ; sau giải ngân không hoàn tiền được nữa), **Đối soát** (chọn 7 ngày / 30 ngày / tháng này, xuất CSV).
> *"SePay không có API hoàn tiền, nên khoản qua SePay được hoàn **thủ công**: admin xuất danh sách kèm tài khoản nhận, chuyển khoản trả lại rồi nhập mã giao dịch thật làm bằng chứng. Báo cáo đối soát tính ranh giới ngày theo giờ Việt Nam."*

**Nhóm Hệ thống**

`[DEMO]` **Người dùng** (khóa/mở; đổi vai trò, xóa tài khoản cần OTP), **Lĩnh vực** (thêm, đổi tên, ngừng nhận), chọn **dự án nổi bật**, **xuất thống kê CSV** ẩn danh, **Liên hệ hỗ trợ** (hiện ở `/lien-he`), **Sao lưu dữ liệu**, **Nhật ký thao tác** (lọc theo đối tượng, hành động, người thực hiện).
> *"Admin không tự đổi vai trò hay xóa chính mình; tài khoản đã có giao dịch chỉ được khóa chứ không xóa để giữ lịch sử. Mọi thao tác quan trọng — duyệt, khóa, hoàn tiền, đổi vai trò — đều nằm trong **nhật ký thao tác** với thời điểm, người thực hiện, giá trị trước và sau."*

`[DEMO]` Mở nhật ký thao tác, lọc theo chiến dịch vừa duyệt để thấy đúng thao tác vừa làm.

---

## 6. Ba mô-đun AI (≈ 3 phút)

> *"Phần AI chạy trong dịch vụ riêng. Cả 3 mô-đun đều được **huấn luyện trên dữ liệu công khai thật** bằng notebook Google Colab, mọi kết quả đều kèm **lời giải thích** và có **phương án dự phòng** khi AI lỗi."*

| Mô-đun | Dữ liệu huấn luyện | Phương pháp | Kết quả | Ai dùng | Dự phòng |
|---|---|---|---|---|---|
| **Dự đoán khả năng thành công** | 335.154 dự án Kickstarter (Web Robots, 2009–2026); riêng Giáo dục: 810.368 dự án DonorsChoose | HistGradientBoosting, 7 đặc trưng có sẵn lúc tạo chiến dịch (lĩnh vực, mục tiêu, thời gian, số từ trong tên, tháng, thứ bắt đầu, số dự án chủ dự án từng phát hành) + tự hiệu chỉnh theo dự án Góp Mầm đã kết thúc | ROC-AUC **0,854** (khoảng tin cậy 95% 0,851–0,856), Brier 0,132 (đã bù 0,154) (trên cùng tập kiểm tra và cùng phần dữ liệu học: 0,848 so với Logistic Regression 0,832); Giáo dục 0,707 | Chủ dự án, admin | Công thức dự phòng, không chặn nghiệp vụ |
| **Phát hiện gian lận** | ~590.000 giao dịch có nhãn (IEEE-CIS) | 2 tầng: 19 luật nghiệp vụ (18 đang chạy) + HistGradientBoosting chấm từng cam kết (tối đa 25% điểm); dấu hiệu yếu chỉ tính khi nhóm nghi vấn nắm phần lớn số tiền; mô hình nhóm tài khoản ảo học trên dữ liệu mô phỏng, chỉ nâng tới mức Vừa | ROC-AUC **0,718** (0,710–0,725); top 1% rủi ro có tỷ lệ gian lận **gấp 2,6 lần** ngẫu nhiên; báo nhầm mức Vừa trên mô phỏng 52,6% → 16,7% | Admin | Chỉ dùng luật |
| **Gợi ý dự án** | 3,55 triệu lượt quyên góp (DonorsChoose) | Lọc nội dung + tín hiệu hành vi (xem, theo dõi, ủng hộ), độ tương đồng lĩnh vực học từ dữ liệu thật | Hit@2 **0,722** | Người ủng hộ | Danh sách phổ biến |

> *"Nhóm em muốn trình bày trung thực về giới hạn: dữ liệu học đến từ nền tảng nước ngoài; kiểm tra trên GiveNow đạt ROC-AUC 0,660, trên Comicola 0,439 với chỉ 49 dự án, nên kết quả chỉ để tham khảo; với gợi ý, kết quả cá nhân hóa chỉ **ngang mốc 'phổ biến'** nên thuật toán luôn kết hợp độ phổ biến. Nhóm cũng đã thử Isolation Forest cho gian lận nhưng ROC-AUC chỉ 0,491 — không hơn ngẫu nhiên — nên **đã loại bỏ**."*
>
> *"Nguyên tắc **AI có trách nhiệm**: AI không tự khóa, từ chối hay tạm dừng; dự đoán không công khai; hệ thống không công khai cáo buộc gian lận; hành vi chỉ thu thập khi người dùng đồng ý."*

---

## 7. Bảo mật — tóm tắt (≈ 1 phút)

> *"Tóm lại các biện pháp bảo mật đã làm:"*
> - *"Mật khẩu băm bcrypt, API không bao giờ trả về hash mật khẩu; email, số điện thoại chỉ trả ở API cá nhân và quản trị."*
> - *"JWT + refresh token xoay vòng, khóa tạm khi đăng nhập sai, một phiên cho mỗi tài khoản, OTP qua email cho thao tác nhạy cảm."*
> - *"Phân quyền theo vai trò và quyền sở hữu ở server; hồ sơ chưa phát hành người ngoài không xem được."*
> - *"Webhook thanh toán xác minh chữ ký, chống phát lại, idempotent, cập nhật có điều kiện chống xử lý trùng."*
> - *"Rate limit bằng Redis, helmet, CORS giới hạn, validate DTO, ORM chống SQL injection, làm sạch HTML chống XSS; **không lưu thông tin thẻ**."*
> - *"Mạng chia ba tầng, chỉ backend kết nối được cơ sở dữ liệu. Trên AWS, tường lửa chặn 7/7 mẫu tấn công và không chặn nhầm yêu cầu nào trong 278 yêu cầu hợp lệ; diễn tập phát hiện đúng cả 5 kịch bản tấn công."*

`[Mẹo]` Câu hỏi về an ninh mạng: xem `docs/security/minh-chung-an-ninh-mang.md`.

---

## 8. Kiểm thử và kết quả (≈ 1,5 phút)

`[DEMO]` Mở `TESTCASE_GOPMAM.xlsx` sheet `ThongKe`.

> *"Về kiểm thử:"*
> - *"Unit test tự động: **backend 944 test, AI service 104 test, frontend 71 test** (18/12/2026), tất cả đều đạt. Độ phủ backend đo ngày 14/11 là **89% dòng lệnh** trên các file nghiệp vụ được test."*
> - *"Bộ **198 test case thủ công** chia 14 nhóm module. Đợt 14–16/11 đã chạy 171 ca: **164 Pass, 5 Fail, 2 Blocked**. Ngày 17/11 nhóm đã sửa cả 5 lỗi Fail, ví dụ người ngoài xem được hồ sơ chưa phát hành."*
> - *"Ngoài ra đã kiểm thử ma trận phân quyền 38 endpoint × 4 nhóm người dùng (khách, người dùng, chủ dự án đã xác minh, quản trị viên), và đo tải trên AWS tới 200 người dùng ảo: ở 100 người chỉ lỗi 0,05% nhưng trang bắt đầu chậm, ở 200 người khoảng 10–12% yêu cầu lỗi do CPU của frontend."*

---

## 9. Hạn chế và hướng phát triển (≈ 1 phút)

> *"Hạn chế hiện tại:"*
> - *"Mô hình AI học trên dữ liệu nước ngoài, cần huấn luyện lại khi có dữ liệu thật của nền tảng — notebook đã sẵn sàng để huấn luyện lại không cần sửa code."*
> - *"Giải ngân và hoàn tiền là chuyển khoản thủ công (admin nhập mã giao dịch làm bằng chứng) vì SePay chỉ hỗ trợ nhận tiền; giải ngân một lần, chưa chia theo mốc."*
> - *"Xác minh tổ chức vẫn đối chiếu giấy phép bằng mắt, chưa tra cứu cơ sở dữ liệu nhà nước."*
> - *"Chưa có kiểm thử đầu-cuối tự động; bộ test case thủ công cần chạy lại trên bản hiện tại."*
>
> *"Hướng phát triển: thêm cổng thẻ/ví điện tử và eKYC; **ký quỹ và giải ngân theo mốc tiến độ**; thông báo đẩy; cập nhật mô hình AI định kỳ, giám sát trôi dữ liệu và mô hình phát hiện nhóm tài khoản thông đồng; ứng dụng di động."*

---

## 10. Kết thúc (≈ 30 giây)

> *"Tóm lại, Góp Mầm đã hoàn thiện quy trình gây quỹ khép kín từ tạo chiến dịch đến kết thúc, minh bạch dòng tiền bằng sổ cái và chứng từ chi tiêu, phục vụ khách, người ủng hộ, chủ dự án, tổ chức và quản trị viên với phân quyền chặt chẽ, và 3 mô-đun AI hỗ trợ ra quyết định có giải thích. Phần trình bày của nhóm em đến đây là hết, em cảm ơn thầy đã lắng nghe, nhóm em rất mong nhận được góp ý của thầy."*

---

## PHỤ LỤC A — Câu hỏi có thể được hỏi & gợi ý trả lời

| Câu hỏi | Gợi ý trả lời |
|---|---|
| **Làm sao đảm bảo tiền được dùng đúng mục đích?** | Số liệu quỹ sinh từ giao dịch đã xác minh (không nhập tay); mỗi khoản chi bắt buộc ảnh chứng từ, tổng chi ≤ số đã huy động, chặn dùng lại ảnh; mốc quá hạn bị đánh dấu công khai; đổi kế hoạch phải ghi lý do và lưu lịch sử; điểm minh bạch 0–100; người ủng hộ có thể báo cáo vi phạm, admin có thể tạm dừng. Giới hạn: chưa có ký quỹ/giải ngân theo mốc — là hướng phát triển. |
| **Làm sao tránh xử lý giao dịch 2 lần?** | Idempotency key khi tạo cam kết; IPN SePay kiểm tra khóa bí mật, mã chuyển khoản và số tiền; cập nhật có điều kiện (chỉ đổi khi đang `awaiting_payment`) nên 2 IPN đến cùng lúc chỉ một cái thành công. |
| **Nếu mất IPN của SePay?** | Màn hình chờ tự gọi đối soát định kỳ, admin có nút "Đối soát SePay" gọi API tra cứu đơn; chỉ ghi nhận khi trạng thái CAPTURED và đúng số tiền. |
| **ROC-AUC 0,854 có phải đúng 85% không?** | Không. Đó là khả năng xếp đúng thứ tự một dự án đạt và một dự án không đạt (khoảng tin cậy 95% 0,851–0,856). Trên cùng tập kiểm tra, hồi quy logistic đạt 0,832, Gradient Boosting 0,850; kiểm định chéo theo thời gian 0,763 ± 0,099 vì lượt đầu chỉ học dữ liệu tới 2014. Mô hình chỉ dùng thông tin có lúc tạo chiến dịch để tránh rò rỉ nhãn. Kết quả để tham khảo, không phải ngưỡng đậu/rớt. |
| **Tại sao AI không tự khóa tài khoản gian lận?** | Nguyên tắc human-in-the-loop: mô hình có cảnh báo sai; cáo buộc gian lận ảnh hưởng uy tín người thật → AI chỉ tạo cảnh báo có bằng chứng, admin quyết định, mọi quyết định ghi nhật ký thao tác. |
| **Người nhà chung Wi-Fi với chủ dự án ủng hộ có bị cảnh báo không?** | Không, nếu họ góp ít tiền: một người chung IP với chủ dự án cần nắm từ 25% tổng tiền cam kết, nhóm chung IP hay nhóm tài khoản mới cần từ 50%, dưới mức đó điểm luật chỉ còn 0,2. Trùng ngân hàng, cùng thiết bị, từ hai người chung IP với chủ dự án vẫn tính đủ. |
| **Lĩnh vực Y tế / Môi trường không có trong Kickstarter thì sao?** | Chấm bằng trung bình các lĩnh vực đã học và hiển thị ghi chú rõ (`caveats`). |
| **Vì sao chủ dự án không phải là vai trò riêng?** | Ai cũng có thể vừa ủng hộ vừa gây quỹ, nên chỉ có vai trò `user`. Quyền gửi duyệt dự án đến từ việc được xác minh người tạo; người đại diện tổ chức là quan hệ tài khoản ↔ tổ chức. |
| **Admin có thể lạm quyền không?** | Thao tác nhạy cảm cần OTP; không tự đổi vai trò/xóa mình; không tự xét tổ chức mình đại diện; mọi thao tác ghi nhật ký thao tác trước/sau. |
| **Dữ liệu cá nhân được bảo vệ thế nào?** | Ẩn hash/email/SĐT khỏi API công khai; thông tin người nhận quà và tài khoản nhận hoàn chỉ chủ dự án/admin xem; audit che số tài khoản còn 4 số cuối; xuất CSV ẩn danh (`CDA-…`); hành vi AI chỉ ghi khi opt-in; có trang chính sách bảo mật. |
| **Minh chứng an ninh mạng ở đâu?** | Chạy tại chỗ `node infra/scripts/verify-network.mjs` (phân vùng) và mở tab An ninh mạng → Minh chứng; số đo trên AWS ở mục 4.6 của báo cáo. 5/5 kịch bản là kết quả diễn tập hai lượt, không phải tỷ lệ phát hiện thực tế. |
| **Triển khai thực tế thế nào?** | Hai môi trường dùng chung một bộ image Docker: staging chạy bằng Docker Compose để kiểm thử; production dựng bằng Terraform trên AWS Singapore (ECS Fargate, ALB, RDS, WAF, CloudWatch), 2 vùng sẵn sàng, đã chạy qua tên miền HTTPS và thanh toán thử bằng tiền thật, sau đó tắt để tránh chi phí; dựng lại được bằng Terraform. |

## PHỤ LỤC B — Phương án dự phòng khi demo trục trặc

- **Trang trắng / 502** sau khi build lại backend → `docker compose restart nginx`.
- **Không nhận được OTP** → xem log backend / hộp thư cấu hình SMTP; nếu không kịp, chỉ trình bày hộp nhập OTP rồi chuyển phần.
- **AI service tắt** → nói luôn: *"Đây chính là phương án dự phòng — gợi ý chuyển sang danh sách phổ biến, dự đoán dùng công thức dự phòng, thanh toán vẫn chạy bình thường."*
- **Thanh toán SePay chậm** → bấm đối soát SePay, hoặc mở một biên nhận có sẵn trong seed.
- Luôn có sẵn ảnh chụp màn hình các trang chính (từ báo cáo, mục 4.2) để trình bày nếu mạng/Docker lỗi.
