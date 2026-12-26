# Dữ liệu huấn luyện

Các mô hình AI của đồ án được huấn luyện trên **dữ liệu công khai thật** bằng notebook
`source_code/ai-service/notebooks/train_real_data_colab.ipynb` chạy trên Google
Colab. Notebook tự tải dữ liệu từ Kaggle/Web Robots và xuất đúng các file `models/` mà dịch vụ đang
đọc — repo không lưu dữ liệu thô.

**Bản sao dữ liệu gốc để trình bày:** `source_code/ai-service/data/datasets/` (bị `.gitignore`, vài GB), tải bằng
`scripts/download_datasets.py`; mỗi bộ có `SOURCE.json` (nguồn, giấy phép, SHA-256) và 1.000 dòng đầu
dạng CSV ở `_xem_nhanh/`. Xem [`datasets/README.md`](datasets/README.md).

`data/raw/` bị `.gitignore` (chỉ giữ `.gitkeep`): dùng để cất bản sao notebook đã điền token Kaggle
hoặc dữ liệu tải tạm. Không commit dữ liệu thô hay dữ liệu người dùng.

## Mô hình và dữ liệu

| Mô hình | Dữ liệu | Đặc trưng / cách làm |
|---------|---------|----------------------|
| Dự đoán thành công (đang dùng, `2026.12-real.8`) | Kickstarter của Web Robots (`webrobots.io/kickstarter-datasets`, 335.154 dự án 2009–2026) | 7 đặc trưng có lúc tạo chiến dịch: `ks_category_id` (15 nhóm), `goal_amount` (USD → VNĐ), `duration_days`, `name_words`, `launch_month`, `launch_weekday`, `owner_campaign_count` (dự án thứ mấy của người tạo); trọng số dự án thất bại để sửa độ lệch chọn mẫu; chia 70/10/20 theo thời gian; so với mốc đoán lớp đa số, Logistic Regression (chi tiết ở `source_code/ai-service/models/README.md`) |
| Đo độ lệch chọn mẫu | Kickstarter Projects trên Kaggle (`kemical/kickstarter-projects`, `ks-projects-201801.csv`, 2009–2018) | đo mức thiếu dự án thất bại của Web Robots trên các dự án có trong cả hai bộ; là dữ liệu huấn luyện của các bản cũ tới `real.3` |
| Nhóm sinh kế (thử nghiệm, mục 5b, chưa dùng) | Kiva (`kiva/data-science-for-good-kiva-crowdfunding`, `kiva_loans.csv`, 2014–2017) | ngành, số tiền, số từ mô tả mục đích, tháng/thứ đăng; nhãn đủ tiền / hết hạn sau 30 ngày |
| Phát hiện bất thường | IEEE-CIS Fraud Detection (cuộc thi `ieee-fraud-detection`, phải chấp nhận luật trên Kaggle) | 5 đặc trưng của `FRAUD_FEATURES` tính từ lịch sử từng khách; HistGradientBoosting có giám sát theo nhãn `isFraud` (Isolation Forest không giám sát đã thử, ROC-AUC 0,491, bị loại) |
| Gợi ý (độ tương đồng lĩnh vực) | DonorsChoose.org (`hanselhansel/donorschoose`, bản sao bộ DonorsChoose.org 2018) | cosine giữa lĩnh vực theo người quyên góp chung → `models/category_similarity.json` (`RecIndex` đọc file này; thiếu file thì chỉ ghép đúng lĩnh vực) |
| Dự đoán thành công cho lĩnh vực Giáo dục (đang dùng, `2026.12-edu.3`, mục 5) | DonorsChoose.org `Projects.csv` (810.368 dự án 2013–2017) | 5 đặc trưng: mục tiêu, số từ tên, tháng/thứ, số dự án của người tạo; nhãn Fully Funded / Expired; ràng buộc mục tiêu càng cao xác suất không tăng |
| Nhóm tài khoản ảo cam kết (đang dùng, `2026.12-sim.1`) | **Dữ liệu mô phỏng** do nhóm tạo (`scripts/simulate_pledge_fraud.py`), không phải dữ liệu thật | 19 đặc trưng cấp chiến dịch; huấn luyện bằng `scripts/train_backer_ring_model.py`; chỉ được nâng cảnh báo tới mức Vừa |

## Cách huấn luyện lại

1. Tạo token Kaggle (Kaggle → Settings → API) và chấp nhận luật cuộc thi IEEE-CIS.
2. Mở notebook trên Colab, điền token ở mục 1 (hoặc lưu trong *Colab Secrets* tên `KAGGLE_API_TOKEN`),
   chọn *Runtime → Run all*. Lần đầu phiên tự khởi động lại sau khi cài đúng phiên bản thư viện
   trong `requirements.txt` — bấm *Run all* thêm lần nữa.
3. Kiểm tra kết quả in ra (với mô hình thành công: dòng so sánh với bản đang dùng). Tải
   `gopmam_models.zip`, chép các file của mô hình muốn thay vào `ai-service/models/`.
4. `docker compose --env-file .env -f infra/compose.yaml restart ai-service` (thư mục `models/` được mount vào
   container, không cần build lại). `GET /api/v1/health` cho biết phiên bản đang nạp.

## Nguyên tắc dữ liệu (dùng khi bảo vệ)

- **Tránh rò rỉ nhãn:** đặc trưng chỉ lấy thông tin có **tại thời điểm tạo chiến dịch / phát sinh
  giao dịch**. Không dùng số tiền đã gây được, số người ủng hộ cuối kỳ (`pledged`, `backers`,
  `usd_pledged*` của Kickstarter; `staff_pick`, `spotlight` của Web Robots).
- **Độ lệch chọn mẫu:** bộ Web Robots thiếu dự án thất bại; notebook đo mức thiếu trên các dự án có
  trong cả hai bộ Kickstarter và đặt trọng số cho dự án thất bại để xác suất về đúng mặt bằng.
- **Chia theo thời gian:** 80% dự án/giao dịch cũ hơn để huấn luyện (mô hình thành công tách 10% cuối
  phần này để chọn cấu hình), 20% mới hơn để kiểm tra — mô
  phỏng dự đoán tương lai, không xáo trộn ngẫu nhiên.
- **Luôn so với mốc đơn giản** và báo cáo nhiều chỉ số (ROC-AUC, PR-AUC, Brier…), không chỉ Accuracy.
- **Độ lệch miền:** dữ liệu Mỹ/quốc tế còn nền tảng chạy ở Việt Nam → kết quả AI chỉ để tham khảo,
  con người quyết định.
- **Ẩn danh:** dữ liệu giao dịch chỉ giữ đặc trưng tổng hợp; không có tên, email, số thẻ, IP thô.
  Khi nền tảng có dữ liệu riêng đủ lớn (vài trăm chiến dịch đã kết thúc), có thể huấn luyện mô hình
  riêng theo cùng các nguyên tắc trên.

## Lệnh kiểm tra

```powershell
# từ thư mục ai-service
..\scripts\python-ai.cmd -m ruff check .
..\scripts\python-ai.cmd -m pytest -q
```
