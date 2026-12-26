# Bộ dữ liệu công khai dùng huấn luyện mô hình AI

Thư mục này chứa **bản sao các bộ dữ liệu gốc** mà notebook
[`notebooks/train_real_data_colab.ipynb`](../../notebooks/train_real_data_colab.ipynb) dùng để huấn
luyện, để mở ra trình bày khi cần. Dữ liệu nặng vài GB nên **không đưa lên Git** (chỉ file README
này được theo dõi); tải về bằng:

```powershell
# từ thư mục ai-service; bộ trên Kaggle cần token (biến KAGGLE_API_TOKEN hoặc ~/.kaggle/access_token)
..\scripts\python-ai.cmd scripts/download_datasets.py                 # tất cả
..\scripts\python-ai.cmd scripts/download_datasets.py kiva webrobots  # chọn bộ
..\scripts\python-ai.cmd scripts/download_datasets.py --manifest-only # chỉ viết lại MANIFEST.md
```

Cuộc thi IEEE-CIS phải bấm *Accept* luật trên Kaggle trước khi tải. Nếu lỗi chữ có dấu trên
PowerShell, thêm `-X utf8` sau `python-ai.cmd`.

## Cấu trúc

```
datasets/
├── MANIFEST.md              # bảng tổng quan (tạo tự động): nguồn, giấy phép, số file, dung lượng, ngày tải
├── kickstarter_kaggle/      # Kickstarter 2009–2018 (Kaggle) — mô hình dự đoán thành công, mục 2
├── kickstarter_webrobots/   # Kickstarter 2009–2026 (Web Robots, mỗi năm 1 đợt) — mục 2b
├── kiva/                    # Kiva, khoản vay cộng đồng 2014–2017 — mô hình thử nghiệm nhóm sinh kế, mục 5b
├── ieee_cis/                # IEEE-CIS Fraud Detection — phát hiện giao dịch bất thường, mục 3
└── donorschoose/            # DonorsChoose.org — gợi ý dự án (mục 4) + mô hình Giáo dục (mục 5)
```

Trong mỗi thư mục con:

- **File dữ liệu gốc** đúng như tải từ nguồn (CSV, hoặc `Kickstarter_<ngày>.json.gz` của Web Robots:
  mỗi dòng một dự án dạng JSON).
- **`SOURCE.json`**: trang nguồn, giấy phép, ngày tải, dùng cho mô hình nào, định nghĩa nhãn,
  kích thước và **SHA-256** từng file (chứng minh đúng bản đã dùng).
- **`_xem_nhanh/`**: 1.000 dòng đầu mỗi file dạng CSV (UTF-8, mở thẳng bằng Excel). File gốc hàng
  trăm MB–vài GB nên Excel không mở trọn được; khi trình bày nên mở các file này.

## Bộ dữ liệu và cách dùng

| Bộ | Nguồn / giấy phép | Dùng cho | Nhãn | Ghi chú khi trình bày |
|---|---|---|---|---|
| Kickstarter (Kaggle) | [kemical/kickstarter-projects](https://www.kaggle.com/datasets/kemical/kickstarter-projects), CC BY-NC-SA 4.0 | Đo mức thiếu dự án thất bại của bộ Web Robots (bù độ lệch chọn mẫu) | `state` = successful / failed | Đủ cả dự án thất bại, dừng ở 01/2018; dùng `ks-projects-201801.csv` |
| Kickstarter (Web Robots) | [webrobots.io/kickstarter-datasets](https://webrobots.io/kickstarter-datasets/), miễn phí, không ghi giấy phép | Dự đoán khả năng thành công (dữ liệu huấn luyện chính của bản đang dùng `2026.12-real.8`, gộp nhiều đợt 2018–2026), có `owner_campaign_count` | trạng thái cuối cùng qua các đợt | Ảnh chụp trang khám phá → thiếu dự án thất bại; notebook đo và hiệu chỉnh độ lệch (mục 2b) |
| Kiva | [kiva/data-science-for-good-kiva-crowdfunding](https://www.kaggle.com/datasets/kiva/data-science-for-good-kiva-crowdfunding), CC0 | Mô hình thử nghiệm cho dự án sinh kế (chưa đưa vào hệ thống) | đủ tiền (`funded_amount ≥ loan_amount`) / hết hạn | ~93% khoản đủ tiền; chỉ dùng `kiva_loans.csv` |
| IEEE-CIS | [cuộc thi ieee-fraud-detection](https://www.kaggle.com/competitions/ieee-fraud-detection/data), luật cuộc thi (phi thương mại, không phát hành lại) | Phát hiện giao dịch bất thường | `isFraud` | Dùng `train_transaction.csv` (590.540 giao dịch, ~3,5% gian lận) |
| DonorsChoose | [hanselhansel/donorschoose](https://www.kaggle.com/datasets/hanselhansel/donorschoose), CC0 | Gợi ý theo lĩnh vực + mô hình riêng Giáo dục | Fully Funded / Expired | `Projects.csv` 2,1 GB, `Donations.csv` 0,5 GB |

Không bộ nào chứa dữ liệu người dùng Góp Mầm. Chỉ dùng cho học tập/nghiên cứu, không phát hành
lại (đặc biệt IEEE-CIS và Web Robots).

## Gợi ý trình bày

1. Mở `MANIFEST.md` → tổng quan nguồn, giấy phép, dung lượng.
2. Mở `<bộ>/_xem_nhanh/*.csv` bằng Excel → các cột thật, giải thích cột nào là đặc trưng, cột nào
   là nhãn, cột nào **bị loại** vì chỉ biết sau khi gây quỹ (vd. `pledged`, `backers_count`).
3. Mở notebook (kết quả in ở từng mục) hoặc các file `*_metrics.json` /
   `webrobots_comparison.json` trong `ai-service/models/` (sau khi chép từ `gopmam_models.zip`) →
   kết quả huấn luyện trên chính các file này.
