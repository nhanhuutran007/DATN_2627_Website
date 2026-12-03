# BỘ QUY TẮC LÀM BÁO CÁO CUỐI KỲ (DỰ ÁN / KHÓA LUẬN – KHOA CNTT)

> Tổng hợp từ các lần chỉnh sửa báo cáo "Xây dựng Campus Network sử dụng SDN và SD-WAN" (08/11 – 03/12/2026),
> gồm góp ý của GVHD, yêu cầu của đề cương và các lỗi đã gặp. Dùng được cho mọi đề tài.
> Cách dùng: đọc Phần 1–9 khi viết, chạy **Phần 10 (checklist)** trước mỗi lần xuất PDF/nộp.

---

## 1. Bám đề cương trước khi viết

1. Đọc kỹ đề cương/đề bài GVHD gửi: tên đề tài, mục tiêu, **các nhóm tiêu chí đánh giá**, mô hình so sánh, giới hạn số trang.
2. Lập **bảng đối chiếu tiêu chí ↔ nội dung báo cáo** (tiêu chí nào – mục nào – số liệu nào chứng minh). Tiêu chí nào chưa có số liệu thì phải đo/làm cho đủ, không ghi "sẽ làm".
3. **Tên đề tài phải khớp nguyên văn đề cương** ở bìa, phụ bìa, tóm tắt, slide, poster (một chữ thừa/thiếu cũng sửa).
4. Mỗi mục tiêu đặt ra ở Chương 1 phải có kết quả đo tương ứng ở chương kết quả và được nhắc lại ở phần kết luận (đạt / đạt một phần / chưa đạt – nói thật).
5. Nếu đề cương yêu cầu so sánh mô hình: có **bảng so sánh với mô hình đối chứng** (ví dụ giải pháp truyền thống) bằng số liệu đo thật, không chỉ lý thuyết.

## 2. Cấu trúc báo cáo

Thứ tự chuẩn:

1. Bìa ngoài → Phụ bìa (cùng cỡ chữ, cùng cách xuống dòng tên đề tài; bìa ngoài theo mẫu – có/không MSSV theo mẫu khoa)
2. Lời cảm ơn → Lời cam đoan (đánh số trang La Mã, bắt đầu i ở Lời cảm ơn)
3. Tóm tắt tiếng Việt (≈2 trang, chia ý rõ: bối cảnh – mục tiêu – phương pháp – kết quả) → Abstract (≈1 trang)
4. Mục lục → Danh mục hình → Danh mục bảng → Danh mục chữ viết tắt
5. Nội dung chính (đánh số Ả Rập từ 1)
6. Tài liệu tham khảo → Phụ lục

Nội dung chính (khi GVHD yêu cầu gọn, **4 chương**):

| Chương | Nội dung |
|---|---|
| 1. Giới thiệu | Bối cảnh, lý do, mục tiêu đo được, phạm vi, phương pháp, bố cục báo cáo |
| 2. Cơ sở lý thuyết & nghiên cứu liên quan | Lý thuyết cần cho đề tài, các công trình liên quan, đúc kết **định hướng thiết kế** rút ra |
| 3. Phân tích – thiết kế – triển khai | Kiến trúc, sơ đồ vật lý/logic, quy hoạch (IP, VLAN…), cấu hình chính, bảo mật (có bảng tóm tắt biện pháp) |
| 4. Kiểm thử – đánh giá – kết luận | Kịch bản, số liệu, biểu đồ, đối chiếu mục tiêu/tiêu chí, so sánh đối chứng, hạn chế, hướng phát triển, kết luận |

- **Giới hạn số trang**: hỏi rõ tính theo toàn bộ hay chỉ nội dung chính (ví dụ Ch1–Ch4 ≤ 70 trang). Báo cáo quá dày (>150 trang) bị đánh giá kém → chuyển cấu hình dài, log, hình minh chứng phụ sang **Phụ lục**.
- Phụ lục đánh số A.1, A.2… (bảng tham số, bảng kiểm, hình minh chứng, hướng dẫn tái lập).

## 3. Định dạng trang (theo template khoa CNTT)

| Thành phần | Quy định |
|---|---|
| Khổ giấy, lề | A4; trên 3,5 cm – dưới 3 cm – trái 3,5 cm – phải 2 cm; **không** dùng chế độ 2 mặt (lệch lề) |
| Số trang | Giữa, lề trên, 13 pt; không đường kẻ header/footer |
| Font | Times New Roman 13 pt, giãn dòng 1,5; thụt đầu dòng 1,27 cm; không cách đoạn |
| Tiêu đề chương | "CHƯƠNG N. TÊN CHƯƠNG", 16 pt, đậm, **căn giữa**, mỗi chương sang trang mới |
| Cấp 2 / 3 / 4 | 14 pt đậm / 14 pt đậm nghiêng / 14 pt thường; cách trước-sau 6 pt |
| Tiêu đề trang mở đầu, danh mục, TLTK, phụ lục | 16 pt, đậm, căn giữa, không đánh số |
| Mục lục | Cấp 1 đậm "CHƯƠNG N.", cấp 2 thường, cấp 3 nghiêng; có dấu chấm dẫn tới số trang |
| Chữ trong bảng | 12 pt, giãn dòng ~1,15 (thân bài vẫn 1,5) |
| Khối lệnh/cấu hình | Font mono nhỏ, giãn dòng đơn, có khung, đánh số dòng; khối dài chia **2 cột** hoặc đưa vào phụ lục |

## 4. Hình và bảng

**Chú thích (caption)**
- Dạng "Hình 2.1: …", "Bảng 4.1: …", đánh số theo chương, căn giữa.
- **Chú thích bảng đặt TRÊN bảng, chú thích hình đặt DƯỚI hình.**
- **Tên hình/bảng tối đa 1 dòng**, không có phần trong ngoặc, không ngày tháng, không ghi chú đơn vị → thông tin phụ chuyển vào đoạn văn dẫn.
- Mọi hình/bảng đều phải được **nhắc tới trong đoạn văn** ("như Hình 3.2…") trước khi xuất hiện.

**Bố cục**
- Không ép vị trí cứng (`[H]`) khắp nơi → dùng `[!htbp]` và tham số float cho phép hình lớn nằm chung trang chữ ⇒ **không còn khoảng trống lớn cuối trang**.
- Dùng `\FloatBarrier` để hình không trôi sang mục khác.
- Sơ đồ lớn: phóng to, cho riêng trang (dọc hoặc ngang) – chữ trong sơ đồ phải đọc được khi in.
- Hình quá nhỏ/khó đọc (ảnh giao diện quản trị, dashboard) → phóng to; hình chiếm nhiều chỗ mà ít thông tin → thu nhỏ.

**Bảng**
- **Cân độ rộng cột** theo lượng chữ: không để bảng "so le / lủng" (cột rộng trống, cột hẹp xuống dòng liên tục).
- Cột ngắn (số, ký hiệu, kết quả) căn giữa; cột đoạn văn dài căn trái; căn giữa theo chiều dọc.
- Giá trị ngắn như địa chỉ IP, mã, tên cột "Khu vực" phải nằm **1 dòng**; rút gọn chữ trước, rồi mới giảm cỡ.
- Bảng dài nhiều trang dùng longtable (lặp dòng tiêu đề).
- Không dùng ký hiệu chú thích lạ (†, *, ¹) trong bảng nếu có thể viết rõ trong đoạn văn.

**Ảnh chụp màn hình**
- **Cắt (crop) đúng vùng nội dung** cần minh họa, bỏ thanh trình duyệt/taskbar/vùng trống.
- Ưu tiên **nền sáng** (terminal nền đen → chụp lại hoặc dựng lại đầu ra với nền trắng).
- Ảnh phải là kết quả thật của hệ thống; không để lộ mật khẩu, IP máy chủ thật, tên máy cá nhân.

**Biểu đồ**
- Vẽ bằng script (Python/matplotlib…) từ số liệu đo, lưu script cùng báo cáo để vẽ lại được.
- Trục có tên + đơn vị, chú giải rõ, đơn giản (ít đường, ít màu). Kết quả tổng hợp nhiều mục tiêu có thể dùng biểu đồ radar.

## 5. Văn phong và nội dung

1. Văn phong **học thuật, khách quan**: không văn phong nhật ký ("hôm nay đo lại", "công cụ cũ", "lần trước"), không ngày cụ thể trong caption/nội dung trừ khi cần.
2. **Không in đậm lung tung** trong đoạn văn; hạn chế gạch đầu dòng ở Chương 1 và Kết luận → viết thành đoạn văn liền mạch.
3. Gọi thiết bị/thành phần theo **vai trò, vị trí** ("vEdge Site 500", "Switch Site 900"), không theo mã nội bộ của công cụ (node 65, Switch32).
4. **Chỉ ghi nội dung thuộc đề tài**: không kể chuyện hạ tầng phụ trợ (chuyển máy chủ, VPN, đồng bộ máy, sửa môi trường lab, script vận hành riêng).
5. **Số liệu phải nhất quán** giữa tóm tắt – chương kết quả – kết luận – slide – poster (ví dụ "30/30 đạt" ở mọi nơi). Khi đo lại phải sửa toàn bộ chỗ nhắc tới số cũ.
6. Bất thường trong số liệu (mất gói, độ trễ cao) phải **giải thích nguyên nhân**, không lờ đi.
7. Có mục **Hạn chế** trung thực; đã bỏ một hạn chế thì xóa ở mọi nơi (tóm tắt, Ch4, kết luận).
8. Chỉ đưa vào báo cáo những gì đã **làm/đo thật**; việc chưa làm thì làm cho xong hoặc ghi vào hướng phát triển.
9. Không nhắc tới công cụ AI hỗ trợ viết trong báo cáo và thư mục nộp (trừ khi AI là **một phần của sản phẩm** đề tài).

## 6. Trích dẫn và tài liệu tham khảo

1. Chỉ liệt kê tài liệu **có được trích dẫn** trong bài; chuẩn trích dẫn thống nhất (ví dụ APA).
2. Nguồn ưu tiên: RFC, chuẩn kỹ thuật, bài báo khoa học, tài liệu chính hãng; hạn chế blog.
3. **Trích dẫn nguyên văn** phải kiểm chứng đúng câu, đúng vị trí (ví dụ "RFC 5798 §1.2", "OpenFlow 1.3.4 tr. 8").
4. TLTK chia nhóm **Tiếng Việt / Tiếng Anh**, gọn trong 1–2 trang (chữ nhỏ hơn thân bài, giãn dòng hẹp).
5. Không cố tình chỉnh để thay đổi tỷ lệ trùng lặp (similarity); viết bằng lời của mình và trích nguồn đúng là đủ.

## 7. Danh mục chữ viết tắt

- Bảng 2 cột **không kẻ khung, không dòng tiêu đề**, chữ 13 pt, sắp **theo thứ tự chữ cái**.
- Cột 2: tên đầy đủ tiếng Anh + **nghĩa tiếng Việt trong ngoặc**, ví dụ: `DHCP — Dynamic Host Configuration Protocol (cấp địa chỉ IP động)`.
- Phải **đủ mọi từ viết tắt xuất hiện trong báo cáo** (rà toàn văn trước khi nộp) và không có mục thừa không dùng.
- Lần đầu dùng một từ viết tắt trong thân bài: viết đầy đủ rồi mới viết tắt.

## 8. Bố cục trang – lỗi hay bị bắt

- **Không có trang chỉ dư vài dòng** (chữ tràn 1–3 dòng sang trang mới) → rút gọn câu, chỉnh kích thước hình, hoặc bổ sung nội dung có giá trị để lấp đầy.
- Không có **trang trống/nửa trang trống** ở giữa chương (do hình float) – cuối chương thì chấp nhận được nhưng nên lấp bằng nội dung có ích (bảng tóm tắt, đoạn đúc kết).
- Không có tiêu đề mục **mồ côi** ở cuối trang (tiêu đề một trang, nội dung trang sau); không chú thích bị tách khỏi hình/bảng.
- Không có dòng tràn lề (overfull) – chuỗi dài như URL, lệnh, đường dẫn phải ngắt.
- Tham chiếu chéo không còn "??"; mục lục/danh mục cập nhật đúng số trang.
- Cách kiểm tra: xuất PDF rồi **đọc text từng trang** (script PyMuPDF) để phát hiện trang ít dòng; xem lướt ảnh thu nhỏ toàn bộ trang để phát hiện khoảng trắng.

## 9. Thư mục nộp

1. Đặt tên theo quy định khoa, ví dụ thư mục `GVHD_MSSV1_MSSV2`, báo cáo `BaoCao_MSSV1_MSSV2.pdf`; nén zip cùng tên.
2. Thành phần thường gồm: báo cáo PDF (bản mới nhất), mã nguồn (`SourceCode/`), dữ liệu/log đo (`Data/`), file kiểm tra đạo văn, poster, file kế hoạch đã điền đủ các tuần, file hướng dẫn đọc trước (`DOC_TRUOC.txt`).
3. **Làm sạch mã nguồn nộp**: bỏ IP máy chủ thật, IP VPN, tên máy cá nhân, mật khẩu ghi cứng → dùng biến môi trường/placeholder; xóa file rác, file cấu hình cá nhân, dấu vết công cụ.
4. PDF trong thư mục nộp phải **trùng với bản build mới nhất** (so hash/ngày); mỗi lần sửa báo cáo nhớ chép lại.
5. Poster, slide dùng **cùng tên đề tài và cùng số liệu** với báo cáo.

## 10. CHECKLIST TRƯỚC KHI NỘP

**Nội dung**
- [ ] Tên đề tài khớp đề cương ở bìa, phụ bìa, tóm tắt, slide, poster
- [ ] Có bảng đối chiếu tiêu chí đề cương; mọi tiêu chí đều có số liệu
- [ ] Mỗi mục tiêu Ch1 có kết quả ở chương đánh giá + nhắc lại ở kết luận
- [ ] Có so sánh với mô hình đối chứng (nếu đề cương yêu cầu)
- [ ] Số liệu nhất quán giữa tóm tắt – kết quả – kết luận – slide – poster
- [ ] Không văn phong nhật ký, không chuyện hạ tầng phụ trợ, không in đậm thừa
- [ ] Thiết bị/thành phần gọi theo vai trò/vị trí
- [ ] Có Hạn chế và Hướng phát triển trung thực

**Hình – bảng**
- [ ] Caption 1 dòng, không ngoặc; bảng caption trên, hình caption dưới
- [ ] Mọi hình/bảng được nhắc trong văn bản
- [ ] Ảnh chụp đã crop, nền sáng, không lộ thông tin nhạy cảm
- [ ] Bảng cân cột, giá trị ngắn 1 dòng, không so le
- [ ] Sơ đồ đọc được khi in

**Trình bày**
- [ ] Lề, font, cỡ chữ, giãn dòng, số trang đúng template
- [ ] Tiêu đề chương căn giữa, mục lục đúng 3 cấp
- [ ] Không trang dư vài dòng, không trang trống giữa chương, không tiêu đề mồ côi
- [ ] Không "??", không tràn lề; mục lục/danh mục đúng số trang
- [ ] Nội dung chính trong giới hạn số trang

**Tham khảo – viết tắt**
- [ ] TLTK chỉ gồm nguồn được trích, chia Việt/Anh, gọn 1–2 trang
- [ ] Trích dẫn nguyên văn đã kiểm chứng
- [ ] Danh mục viết tắt đủ, đúng thứ tự chữ cái, có nghĩa tiếng Việt

**Nộp**
- [ ] Đặt tên thư mục/file theo quy định, PDF là bản mới nhất
- [ ] Mã nguồn đã làm sạch IP/mật khẩu/tên máy
- [ ] Có file đạo văn, poster, kế hoạch, file hướng dẫn đọc trước
- [ ] Nén zip, mở thử file zip trước khi nộp

---

## Phụ lục: mẹo kỹ thuật khi viết bằng LaTeX

- Tách cấu hình chung vào `config/preamble.tex`, các trang mở đầu vào `Template/`, mỗi chương một file trong `content/`.
- Biến dùng chung (tên đề tài, GVHD, sinh viên) khai báo bằng `\newcommand` một lần, dùng cho cả bìa và phụ bìa.
- Kiểu cột tự định nghĩa: `P{w}` căn giữa, `L{w}` căn trái (đều căn giữa dọc); `Z`/`Y` là bản co giãn cho `tabularx`.
- Tham số float đề xuất: `topfraction=0.9`, `bottomfraction=0.8`, `textfraction=0.07`, `floatpagefraction=0.75`.
- Gói hữu ích: `placeins` (`\FloatBarrier`), `pdflscape` (trang ngang), `afterpage`, `longtable`, `multicol` (khối lệnh 2 cột), `needspace` (tránh tiêu đề mồ côi).
- Build: chạy `pdflatex` nhiều lượt để mục lục/tham chiếu ổn định; nếu file `.bbl` đã được chỉnh tay (chia nhóm TLTK) thì đừng chạy lại `bibtex` khi không cần, hoặc chạy script chia nhóm ngay sau `bibtex`.
- Lưu mọi script vẽ biểu đồ/kiểm tra trang cạnh mã nguồn báo cáo để tái lập được.
