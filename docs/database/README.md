# Database

MySQL là nguồn dữ liệu nghiệp vụ chính. Schema và migration được quản lý bằng TypeORM migration (`.ts`) tại `backend/database/migrations/`; dữ liệu mẫu sinh bằng `backend/scripts/seed.ts` (`npm run migration:run` rồi `npm run seed` trong `backend/`). Sơ đồ quan hệ đủ 40 bảng: [`ERD_GopMam.png`](../../Document/02_TaiLieuThietKe/01_ERD/ERD_GopMam.png) (bản sửa được: [`ERD_GopMam.drawio`](../../Document/02_TaiLieuThietKe/01_ERD/ERD_GopMam.drawio)) · Đặc tả thực thể/quan hệ: [`DacTaERD`](../../Document/02_TaiLieuThietKe/01_ERD/DacTaERD/main.pdf).

Nguyên tắc bắt buộc:

- Không dùng chế độ tự đồng bộ schema trong staging/production.
- Mọi thay đổi schema phải có migration có thứ tự và có hướng rollback phù hợp.
- Tổng tiền gây quỹ phải được tính từ giao dịch đã xác minh, không từ bộ đếm người dùng chỉnh sửa được.
- Webhook thanh toán cần idempotency key và unique constraint tương ứng.
- Tác vụ quản trị, thay đổi trạng thái và hoàn tiền phải có audit record.
