# Link tải các bộ dữ liệu

Dữ liệu gốc nặng tới vài GB và một số bộ không cho phát hành lại, nên thư mục này chỉ để link tải từ nguồn gốc.

## Dữ liệu huấn luyện mô hình

| Bộ dữ liệu | Dùng cho | Link tải | File cần dùng | Giấy phép |
|---|---|---|---|---|
| Kickstarter Projects (Kaggle, 2009–2018) | Đo mức thiếu dự án thất bại của bộ Web Robots (bù độ lệch chọn mẫu) | <https://www.kaggle.com/datasets/kemical/kickstarter-projects> | `ks-projects-201801.csv` | CC BY-NC-SA 4.0 |
| Kickstarter (Web Robots, đợt 16/11/2026) | Dự đoán khả năng thành công (dữ liệu huấn luyện chính của bản đang dùng, gộp nhiều đợt 2018–2026) | [Tải trực tiếp (121 MB)](https://s3.amazonaws.com/weruns/forfun/Kickstarter/Kickstarter_2026-11-16T07_32_37_797Z.json.gz) · [Các đợt khác](https://webrobots.io/kickstarter-datasets/) | `.json.gz`, mỗi dòng một dự án | Miễn phí, không ghi giấy phép |
| IEEE-CIS Fraud Detection | Phát hiện giao dịch bất thường | <https://www.kaggle.com/competitions/ieee-fraud-detection/data> | `train_transaction.csv` | Luật cuộc thi: phi thương mại, không phát hành lại |
| DonorsChoose.org | Gợi ý dự án theo lĩnh vực; mô hình dự đoán thành công riêng cho lĩnh vực Giáo dục (đang dùng) | <https://www.kaggle.com/datasets/hanselhansel/donorschoose> | `Projects.csv`, `Donations.csv` | CC0 |
| Kiva | Mô hình thử nghiệm nhóm sinh kế | <https://www.kaggle.com/datasets/kiva/data-science-for-good-kiva-crowdfunding> | `kiva_loans.csv` | CC0 |

Các bộ trên Kaggle cần đăng nhập tài khoản Kaggle; riêng IEEE-CIS phải chấp nhận luật cuộc thi trước khi tải.

SHA-256 của file Web Robots đợt 16/11/2026, để kiểm tra tải đúng bản:
`48b00f5a24f0f6aab4abd90174d9e9678ed259c30463c9b1686d7ed911289f40`

## Dữ liệu Việt Nam dùng để đánh giá

Hai nguồn này không có file tải sẵn; nhóm thu thập số liệu công khai cấp dự án bằng script trong
`source_code/ai-service/scripts/`. Số liệu trên trang thay đổi theo thời gian nên lần thu thập sau có thể khác.

| Nguồn | Trang gốc | Script |
|---|---|---|
| Comicola Crowdfunding | <https://crowdfunding.comicola.com/> | `scrape_comicola.py` (bản đã thu thập ngày 08/12/2026: `../vn/comicola_campaigns.csv`) |
| GiveNow | <https://givenow.vn/> | `scrape_givenow.py` |

## Tải bằng script

Từ thư mục `source_code/ai-service` (bộ trên Kaggle cần biến môi trường `KAGGLE_API_TOKEN`):

```
python scripts/download_datasets.py
```
