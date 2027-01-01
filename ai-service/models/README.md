# Models

Các mô hình dùng khi chạy được commit vào git để máy nào clone về cũng chấm bằng AI.
Thiếu file nào thì dịch vụ không lỗi mà lùi về phương án dự phòng (`fallback: true`).

| File | Dùng cho | Nguồn |
|------|----------|-------|
| `success_model.pkl` + `success_features.json` + `success_model.metadata.json` | Dự đoán khả năng thành công (`2026.12-real.8`, 18/12/2026 — cùng cấu hình `real.4`, thêm dữ liệu tới 08/12/2026; có khoảng tin cậy, kết quả theo nhóm và kiểm tra hiệu chỉnh trong `success_metrics.json`: HistGradientBoosting, 15 nhóm lĩnh vực, 7 đặc trưng gồm số dự án của chủ — xem dưới) | Kickstarter (Web Robots 2009–2026) |
| `success_metrics.json`, `success_diagnostics.png` | Số liệu đánh giá, biểu đồ hiệu chỉnh | Kickstarter |
| `webrobots_comparison.json` | So sánh các cấu hình (notebook `real.4`) với bản chỉ Kaggle trên cùng tập kiểm tra, hệ số bù dự án thất bại | Kickstarter (Web Robots + Kaggle) |
| `fraud_classifier.pkl` + `fraud_score_reference.json` | Phát hiện rủi ro (`2026.12-real.8`, huấn luyện lại 18/12/2026, thêm `reliability` trong metrics, dự đoán trùng bản `2026.10-real.1`; HistGradientBoosting có giám sát, điểm quy về phân vị) | IEEE-CIS Fraud Detection (Kaggle) |
| `fraud_metrics.json` | Số liệu đánh giá mô hình rủi ro | IEEE-CIS |
| `campaign_risk_model.pkl` + `campaign_risk_features.json` + `campaign_risk_reference.json` + `campaign_risk_metrics.json` | Rủi ro lúc duyệt: chiến dịch giống các dự án từng bị Kickstarter đình chỉ (`2026.12-susp.2`, 08/12/2026: **chưa đạt điều kiện xuất**, chỉ có `campaign_risk_metrics.json` — xem mục dưới; thiếu file `.pkl` thì bỏ qua) | Kickstarter (Kaggle, nhãn `suspended`) |
| `backer_ring_classifier.pkl` + `backer_ring_reference.json` + `backer_ring_metrics.json` | Nhóm tài khoản ảo cam kết (`2026.12-sim.1`, 18/12/2026): HistGradientBoosting trên 19 đặc trưng cấp chiến dịch (không dùng mức tiền, tuổi tài khoản tuyệt đối), điểm quy về phân vị so với chiến dịch bình thường, gắn cờ từ phân vị 0,97 → **chỉ nâng lên tối thiểu mức Vừa**, không bao giờ lên Cao. Huấn luyện bằng `scripts/train_backer_ring_model.py`; thiếu file thì chỉ dùng luật | **Dữ liệu mô phỏng** (`scripts/simulate_pledge_fraud.py`), không có dữ liệu gian lận gây quỹ thật |
| `pledge_simulation_metrics.json` | Kết quả cả bộ chấm (luật + mô hình) trên dữ liệu mô phỏng, so luật trước 14/12, 14/12 và hiện tại | Mô phỏng |
| `category_similarity.json` + `recommender_metrics.json` | Độ tương đồng giữa lĩnh vực cho gợi ý, số liệu đánh giá | DonorsChoose (Kaggle) |
| `education_success_model.pkl` + `education_success_features.json` + `education_success_metrics.json` (+ `.metadata.json`, `education_diagnostics.png`) | Dự đoán riêng cho lĩnh vực Giáo dục (`2026.12-edu.3`) — chỉ dùng khi metrics ghi `recommended: true`; thiếu file thì Giáo dục dùng mô hình chung | DonorsChoose (Kaggle, notebook mục 5) |

## Đặc trưng của mô hình dự đoán thành công

| Đặc trưng | Từ Kickstarter (`ks-projects-201801.csv`, 15 cột) | Ở Góp Mầm | Từ bản |
|---|---|---|---|
| `category_id` | `main_category` gộp về 6 lĩnh vực | lĩnh vực (`aiCategoryId`) | `2026.10-real.1` |
| `goal_amount` | `usd_goal_real` × 25.000 | mục tiêu (VNĐ) | `2026.10-real.1` |
| `duration_days` | `deadline` − `launched` | ngày kết thúc − ngày bắt đầu | `2026.10-real.1` |
| `name_words` | số từ trong `name` | số từ trong tên (`countWords`) | `2026.11-real.2` |
| `launch_month` | tháng của `launched` | tháng bắt đầu, giờ Việt Nam (`launchCalendar`) | `2026.11-real.2` |
| `launch_weekday` | thứ của `launched` (0 = thứ Hai) | thứ bắt đầu, giờ Việt Nam | `2026.11-real.2` |

Không dùng `pledged`, `backers`, `usd_pledged*` (kết quả cuối kỳ, rò rỉ nhãn) và `country`/`is_us`
(Góp Mầm luôn ở Việt Nam). Backend luôn gửi đủ 6 trường; `ai-service` đọc thứ tự cột từ
`success_features.json` và tra theo tên, nên chạy được với cả mô hình 3 lẫn 6 đặc trưng — thay file
là xong, không cần sửa code.

**Giải thích theo từng chiến dịch** (`_explain` trong `app/services/predictor.py`): với mỗi đặc
trưng, so xác suất ở giá trị của chính chiến dịch với xác suất trung bình khi thay giá trị đó bằng
các mức thường gặp (`REFERENCE_GRIDS`), phần còn lại giữ nguyên. Chênh lệch dương = giá trị hiện
tại đang giúp, âm = đang kéo xuống; `weight` của mỗi yếu tố chính là chênh lệch xác suất đó (giao
diện hiện thành "+5 điểm" / "−8 điểm") và yếu tố lệch dưới 0,5 điểm không được nêu. Cách cũ lấy
hướng từ tương quan chung với nhãn nên báo y hệt cho mọi chiến dịch (mục tiêu luôn "giảm", tên
luôn "tăng") — sai với đặc trưng không đơn điệu như lĩnh vực, độ dài tên, tháng/thứ.

**Kết quả `2026.11-real.2`** (tập test 66.335 dự án ra mắt sau cùng): ROC-AUC **0,708** (bộ 3 đặc trưng
cũ, cùng thuật toán và cách chia: 0,685 → **+0,023**), PR-AUC 0,605, Brier 0,213 (cũ 0,219), kiểm
định chéo theo thời gian 0,689 ± 0,018. Tương quan với nhãn: `name_words` +0,107 (mạnh ngang
`duration_days` −0,109), `launch_month` −0,014, `launch_weekday` −0,011 — tên chiến dịch đủ ý đóng
góp chính, tháng/thứ chỉ phụ.

### Bản `2026.12-real.8` (18/12/2026): độ tin cậy và hiệu chỉnh

Cùng cấu hình `real.4`, dữ liệu Web Robots thêm đợt 08/12/2026 (335.154 dự án). Tập test 67.031 dự án ra mắt sau
cùng: ROC-AUC **0,854** (khoảng tin cậy 95% bootstrap 0,851–0,856), Brier đã bù 0,154 (0,152–0,156). Bản `real.5`
đo 0,856 trên tập test cũ, nằm ở mép khoảng này, nên hai bản ngang nhau.

**Vì sao test 0,854 mà kiểm định chéo 0,763 ± 0,099:** kiểm định chéo theo thời gian chia 80% đầu thành 5 đoạn.
Đoạn 1 chỉ học 44.688 dự án tới 7/2014 rồi chấm giai đoạn 2014–2016 (tỷ lệ thành công đã bù 34%), ROC-AUC 0,58;
càng về sau càng học nhiều dữ liệu và ROC-AUC tăng dần 0,75 → 0,78 → 0,85 → 0,86. Đoạn cuối (học tới 10/2021)
gần với mô hình thật nhất và cho 0,86, khớp với test. Trung bình 0,763 bị kéo xuống bởi các đoạn học ít dữ liệu,
nên là cận dưới thận trọng; con số đại diện cho mô hình đang chạy là test kèm khoảng tin cậy.

**Theo nhóm (test):** dự án đầu tay ROC-AUC 0,78 (đã từng làm 0,84); thấp nhất là Film & Video 0,69, Theater 0,70,
Music 0,72; mục tiêu ≥ 100.000 USD 0,87. Mô hình giao dịch (IEEE-CIS): ROC-AUC 0,718 (0,710–0,725), lift top 1%
2,1–3,1 lần, tài khoản dưới 1 ngày 0,68.

**Hiệu chỉnh xác suất: không dùng.** Notebook học Platt và isotonic trên dự đoán ngoài mẫu theo thời gian và chọn
trên tập valid. Trên valid mô hình gốc đã sát thực tế (ECE đã bù 0,004), còn hai cách hiệu chỉnh làm Brier tệ đi
(0,148 → 0,202 và 0,178) vì học từ các đoạn cũ có tỷ lệ thành công thấp hơn nhiều. Trên tập test mô hình vẫn đoán
cao hơn thực tế 5–12 điểm ở khoảng 0,3–0,9: đây là lệch theo thời gian của giai đoạn 2024–2026, không sửa được
bằng hiệu chỉnh chọn trên dữ liệu cũ. Phần học từ dự án Góp Mầm đã kết thúc (`platform_learning.py`) mới là chỗ
điều chỉnh mặt bằng theo nền tảng. ai-service vẫn đọc được `calibration` nếu notebook về sau chọn được.

### Bản `2026.12-real.4` (huấn luyện 03/12/2026; `2026.12-real.5` ngày 08/12 là cùng cấu hình học lại, dự đoán trùng khớp)

Dữ liệu: Kickstarter của Web Robots, 10 đợt thu thập (đợt lớn nhất mỗi năm 2018–2026), gộp theo
id còn 334.567 dự án đã có kết quả (2009-04 → 2026-11). Nhãn khớp bộ Kaggle 99,999% trên phần trùng.
Bộ này thiếu dự án thất bại (tỷ lệ thành công quan sát 66,5%): trên dự án 2014–2017 có trong cả hai
bộ, dự án thành công được ghi lại 60–67%, thất bại chỉ 27–41% → mỗi dự án thất bại nhận trọng số
1,63 (trung vị theo năm). Tỷ lệ thành công sau khi bù là 54,9%. Brier/ECE "đã bù" tính với trọng số này.

Cùng tập test (66.914 dự án ra mắt sau cùng), chọn cấu hình theo ROC-AUC tập valid:

| Cấu hình | Valid ROC-AUC | Test ROC-AUC | PR-AUC | Brier đã bù | ECE đã bù |
|---|---|---|---|---|---|
| Mô hình mục 2 (chỉ Kaggle, = `2026.12-real.3`) | — | 0,796 | 0,906 | 0,206 | 0,169 |
| Web Robots, 6 đặc trưng cũ | 0,836 | 0,823 | 0,920 | 0,166 | 0,038 |
| + có video | 0,835 | 0,800 | 0,904 | 0,171 | 0,023 |
| **+ số dự án của chủ (chọn)** | 0,856 | **0,850** | 0,937 | 0,156 | 0,055 |
| + cả hai (8 đặc trưng) | 0,857 | 0,837 | 0,929 | 0,158 | 0,030 |

Mô hình xuất ra học lại trên 80% đầu: ROC-AUC 0,856, PR-AUC 0,940, Brier đã bù 0,154, ECE đã bù
0,060; hơn bản `2026.12-real.3` +0,060 ROC-AUC và −0,052 Brier → `adopted: true`. Kiểm định chéo
theo thời gian 0,763 ± 0,099 (lát đầu 0,58 vì dự án 2009–2012 ít, các lát sau 0,75–0,86). Không hiệu
chỉnh thêm (trọng số chọn mẫu đã đưa về mặt bằng). Mức quan trọng hoán vị (giảm ROC-AUC): số dự án
của chủ 0,106 · lĩnh vực 0,062 · mục tiêu 0,047 · số ngày 0,027 · số chữ tên 0,010 · thứ 0,009 ·
tháng 0,002.

Cách đọc và giới hạn:
- Video giúp trên tập valid nhưng làm test kém đi (0,823 → 0,800), nên không đưa vào; phần tự học
  từ dự án Góp Mầm (`platform_learning`) vẫn xét video riêng.
- Đường hiệu chuẩn (đã bù) cho thấy khoảng 0,45–0,85 mô hình đoán cao hơn thực tế 7–12 điểm;
  hệ số 1,63 đo trên 2014–2017 có thể thấp hơn độ thiếu của các năm gần đây.
- Người tạo nhiều dự án trên Kickstarter thường là người đã thành công (ai thất bại hay bỏ cuộc), nên
  "dự án đầu tiên" bị trừ khoảng 15–20 điểm. Góp Mầm chỉ đếm chiến dịch đã phát hành của chủ.
- Số dự án của người tạo chỉ đếm trong phần dữ liệu thu thập được (có thể thấp hơn thật).

Mục 5b (Kiva, `2026.12-kiva.1`, chưa tích hợp; file `kiva_success_*` nằm trong zip Colab): 655.196
khoản vay 2014-01 → 2017-06, 93,6% đủ tiền. Test 131.040 khoản: đặc trưng giống Góp Mầm (ngành, số
tiền, số chữ mục đích, tháng, thứ) ROC-AUC 0,827, PR-AUC lớp hết hạn 0,160 (nền 0,046), Brier 0,041
(đoán theo tỷ lệ nền 0,044); thêm kỳ hạn, cách trả, số người vay, tỷ lệ nữ: 0,896 / 0,305. Số tiền
quyết định chủ yếu (giảm 0,29 ROC-AUC khi xáo trộn).

### Bản `2026.12-real.3` (huấn luyện 02/12/2026, thay bởi `2026.12-real.4`)

Kết quả trên cùng tập test (66.335 dự án ra mắt sau cùng):

| Cấu hình | ROC-AUC valid | ROC-AUC test | PR-AUC | Brier | ECE |
|---|---|---|---|---|---|
| Đoán lớp đa số | 0,500 | 0,500 | 0,415 | 0,243 | 0,008 |
| Logistic Regression | 0,712 | 0,693 | 0,594 | 0,217 | 0,032 |
| 6 nhóm, GradientBoosting (cách cũ, học trên 70%) | 0,725 | 0,705 | 0,602 | 0,213 | 0,026 |
| 15 nhóm, GradientBoosting | 0,735 | 0,716 | 0,618 | 0,210 | 0,028 |
| 15 nhóm, HistGradientBoosting | 0,742 | 0,724 | 0,627 | 0,207 | 0,024 |
| **15 nhóm, HGB, trọng số gần đây (được chọn)** | **0,746** | **0,728** | **0,634** | **0,207** | 0,034 |
| 15 nhóm, HGB, chỉ từ 6/2014 | 0,745 | 0,728 | 0,636 | 0,210 | 0,064 |
| Đang chạy trước đó `2026.11-real.2` (học trên 80%) | — | 0,708 | 0,605 | 0,213 | 0,028 |

- So với `2026.11-real.2`: ROC-AUC **+0,021** (0,708 → 0,728), Brier giảm 0,006 → `adopted: true`.
  Kiểm định chéo theo thời gian trên tập fit: 0,696 ± 0,017.
- Phần lớn mức tăng đến từ **15 nhóm lĩnh vực** (+0,012) và **HistGradientBoosting xử lý lĩnh vực
  như biến phân loại** (+0,008). Trọng số gần đây chỉ thêm +0,004.
- **Hiệu chỉnh xác suất không được dùng**: trên nửa sau tập valid, isotonic/sigmoid đều làm Brier
  xấu đi chút ít (0,1951 → 0,1954). Mô hình cây vốn đã khá sát đường chéo.
- ECE của bản được chọn (0,034) cao hơn bản cũ (0,028). Lý do: trọng số gần đây làm lệch nhẹ mặt
  bằng xác suất. Con số % vẫn lệch trung bình khoảng 3 điểm, và xếp hạng cùng Brier đều tốt hơn.
- Mức quan trọng (ROC-AUC giảm khi xáo trộn): mục tiêu 0,094 · lĩnh vực 0,065 · thời hạn 0,046 ·
  độ dài tên 0,034 · thứ 0,006 · tháng 0,003.
- Quét thử (tên 7 từ, bắt đầu thứ Hai tháng 11), lần lượt 10 triệu/15 ngày · 50 triệu/30 ngày ·
  100 triệu/60 ngày:
  - Âm nhạc 71% · 61% · 48%
  - Văn hóa nghệ thuật 64% · 50% · 33%
  - Công nghệ 56% · 41% · 26%
  - Giáo dục 56% · 37% · 19%
  - Ẩm thực 50% · 36% · 18%
  - Y tế/cộng đồng (trung bình 15 nhóm, kèm cảnh báo) 63% · 49% · 34%
- Gian lận và gợi ý trong zip lần chạy này giống hệt bản cũ (chỉ khác nhãn phiên bản), nên giữ nguyên
  `2026.10-real.1`. Zip lần chạy này không có file `education_*` (mục 5 không xuất ra).

#### Cách notebook làm (mục 2)

Mục 2 của notebook thử 3 cải tiến, đo riêng từng cái và chỉ giữ cái có ích:

1. **15 nhóm Kickstarter thay cho 6 nhóm** — đặc trưng `ks_category_id` (mã = vị trí trong
   `dataset.ks_categories`). Lĩnh vực Góp Mầm → nhóm Kickstarter theo từ khóa
   (`kickstarter_categories` trong `app/services/catalog.py`: Âm nhạc → Music, Ẩm thực/Nông nghiệp →
   Food, Thiết kế & thời trang → Design + Fashion…). Lĩnh vực không có nhóm riêng lấy trung bình các
   nhóm thuộc nhóm chuẩn (Giáo dục → Publishing + Journalism). Lĩnh vực không có nhóm tương ứng
   (Môi trường, Y tế, cộng đồng) lấy trung bình cả 15 nhóm và kèm cảnh báo. Backend gửi thêm
   `category_name`.
2. **Hiệu chỉnh xác suất** (`CalibratedClassifierCV` + `FrozenEstimator`, isotonic hoặc sigmoid —
   chọn bằng nửa đầu/nửa sau của tập valid). Báo thêm `ece` (sai lệch hiệu chuẩn) và `log_loss`.
3. **Ưu tiên dữ liệu gần đây**: trọng số bán rã 2 năm, hoặc chỉ học từ 6/2014 (Kickstarter bỏ bước
   duyệt bắt buộc "Launch Now", tỷ lệ thành công giảm hẳn).

Chia theo thời gian **70% fit / 10% valid / 20% test**. Cấu hình được chọn theo ROC-AUC trên valid
(chênh < 0,001 thì giữ cấu hình đơn giản hơn), và tập test chỉ dùng để báo cáo. Mô hình đang chạy
được huấn luyện lại đúng như cũ và chấm cùng tập test (`deployed_reference`). Bản mới chỉ được dùng
khi `deployed_reference.adopted` là `true`, nghĩa là ROC-AUC không giảm quá 0,002 **và** Brier giảm.
Nếu là `false` thì giữ 5 file `success_*` cũ. `ai-service` chạy được với cả mô hình 6 nhóm
(`category_id`) lẫn 15 nhóm (`ks_category_id`).

Khi huấn luyện lại bản `2026.11-real.2` trở về trước: xem `previous_feature_set.roc_auc_gain` —
nếu không dương thì giữ bộ file cũ. Bản `2026.11-real.2` chỉ thay
5 file `success_*`; file gian lận/gợi ý trong zip của lần chạy đó giống bản cũ (chỉ khác nhãn phiên
bản/thời điểm) nên giữ nguyên `2026.10-real.1`.

## Cách đọc xác suất dự đoán thành công

Xác suất tuyệt đối của mô hình thường nằm khoảng 20–65% và hiếm khi vượt 70%. Đó là đặc điểm của
dữ liệu, không phải lỗi:

- Tỷ lệ đạt mục tiêu nền (`dataset.success_rate` trong `success_metrics.json`): ~40% với bộ Kaggle
  (bản `2026.11-real.2`, `2026.12-real.3`), 54,9% với bộ Web Robots đã bù dự án thất bại
  (`2026.12-real.4`); dự án đầu tiên của chủ dự án bị trừ khoảng 15–20 điểm so với mặt bằng.
- Mô hình chỉ có các đặc trưng biết được lúc tạo chiến dịch (ROC-AUC 0,708 → 0,728 → 0,856 qua các
  bản): phân biệt được xu hướng nhưng xác suất dồn về gần tỷ lệ nền. Các con số quét thử dưới đây
  là của `2026.11-real.2`; số của bản đang dùng xem mục `2026.12-real.4` ở trên.
- Mục tiêu lớn và thời gian kêu gọi dài đều kéo xác suất xuống; tên quá ngắn cũng vậy. Quét thử
  `2026.11-real.2` (tên 7 từ, bắt đầu thứ Hai tháng 11): ~70% chỉ đạt khi lĩnh vực Văn hóa/Công nghệ,
  mục tiêu ≤ 10 triệu ₫ và kêu gọi ~15 ngày; mục tiêu 100 triệu ₫ trong 60 ngày cho khoảng 24–44%
  tùy lĩnh vực. Cùng chiến dịch Giáo dục 50 triệu/30 ngày: tên 2 từ 28%, 4 từ 32%, 7–10 từ 39–41%;
  theo tháng 34–40% (tháng 7–8 thấp nhất); thứ trong tuần gần như không đổi (38–41%).

Vì vậy giao diện hiển thị kèm **mức tương đối** so với tỷ lệ nền (lệch ≥ +15 điểm: "Thuộc nhóm tốt",
≥ +5: "Cao hơn mặt bằng", trong ±5: "Ngang mặt bằng", còn lại: "Thấp hơn mặt bằng"), thay vì đọc
như ngưỡng đậu/rớt 50%.

Lĩnh vực của nền tảng được quy về 6 mã của mô hình theo từ khóa không dấu (`aiCategoryId` trong
`backend/src/modules/ai/ai.service.ts`): "Văn hóa nghệ thuật" → Văn hóa, "Nông nghiệp" → Khởi nghiệp
(lúc huấn luyện Food/Crafts/Fashion được gộp vào nhóm này). Bộ gợi ý dùng cùng bảng từ khóa
(`canonical_category` trong `app/services/catalog.py`) để tra độ tương đồng lĩnh vực.

Môi trường và Y tế không có mẫu trong Kickstarter. Vì `category_id` là mã số nguyên, mô hình cây
sẽ âm thầm chấm hai lĩnh vực này như lĩnh vực có mã kề bên (Môi trường như Khởi nghiệp — nhóm
thấp nhất, Y tế như Giáo dục). Để tránh sai lệch đó, `ai-service` chấm chúng bằng **trung bình
trên các lĩnh vực mô hình đã học** (đọc từ `dataset.category_mapping`), không nêu lĩnh vực thành
yếu tố ảnh hưởng và trả kèm `caveats` để giao diện ghi rõ.

## Mô hình riêng cho Giáo dục (DonorsChoose)

Kickstarter không có lĩnh vực Giáo dục: mô hình chung chấm Giáo dục bằng trung bình Publishing và
Journalism, mà Journalism là một trong những nhóm có tỷ lệ thành công thấp nhất Kickstarter, nên
Giáo dục luôn bị đánh giá thấp hơn cả các lĩnh vực chưa học. Notebook mục 5 (`2026.12-edu.3`) học
một mô hình riêng trên DonorsChoose (giáo viên ở Mỹ xin tài trợ cho lớp học; đủ tiền = 1, hết hạn = 0)
với đặc trưng mục tiêu, độ dài tên, tháng/thứ bắt đầu và dự án thứ mấy của giáo viên (bản Kaggle
không có ngày hết hạn nên mô hình không xét thời gian kêu gọi), rồi so với mô hình chung trên cùng
tập test DonorsChoose. `recommended: true` khi ROC-AUC hơn ít nhất 0,02, Brier thấp hơn và xác suất
của dự án đầu tay giảm dần theo mục tiêu.

**Kết quả lần chạy 08/12/2026 (`2026.12-edu.3`, đang dùng):** 810.368 dự án 2013–2017 (bỏ 130 ngày
cuối chưa ngã ngũ), đủ tiền 75,5%, chia theo thời gian 70/10/20. Mô hình HistGradientBoosting có
ràng buộc đơn điệu (`monotonic_cst` −1 cho `goal_amount`), học lại trên 80%:

| Trên test DonorsChoose (162.074 dự án) | Mô hình Giáo dục | Mô hình chung `2026.12-real.4` |
|---|---|---|
| ROC-AUC | **0,707** | 0,536 |
| Brier | **0,155** | 0,199 |
| ECE | **0,023** | 0,156 |
| ROC-AUC vùng mục tiêu 10–200 triệu (102.740 dự án) | **0,649** | 0,527 |

Kiểm định chéo theo thời gian 0,692 ± 0,030; hồi quy logistic 0,704. Mục tiêu gần như quyết định
toàn bộ (giảm ROC-AUC 0,19 khi xáo trộn), tháng bắt đầu 0,02, các đặc trưng khác ≤ 0,004.

Bản `edu.2` không ràng buộc có ROC-AUC tương đương nhưng cho dự án đầu tay mục tiêu từ 80 triệu trở
lên 79–87%, cao hơn mục tiêu 30–60 triệu (46–60%): dự án trên ~3.200 USD hiếm trên DonorsChoose và
nhiều dự án loại này được đối tác tài trợ trọn. Ràng buộc chỉ làm mất 0,001 ROC-AUC trên valid; xác
suất dự án đầu tay (tên 8 từ, tháng 3) giờ là 5 triệu 93% · 10 triệu 82% · 20 triệu 69% · 30 triệu
63% · 50 triệu 53% và giữ 53% từ 80 triệu trở lên (vùng ít dữ liệu nên đường phẳng, không đi lên).

Trên 21 chiến dịch Giáo dục đã đóng của GiveNow (3 đạt mục tiêu, `scripts/evaluate_vietnam.py`):
dự đoán trung bình 57% thay vì 70% của mô hình chung (thực tế 14%), Brier 0,32 thay vì 0,51; ROC-AUC
0,35 thay vì 0,17 nhưng mẫu quá nhỏ để kết luận, và ở GiveNow mục tiêu nhỏ hơn không đạt nhiều hơn
(ROC-AUC chỉ theo mục tiêu 0,38). Trên cả 161 chiến dịch GiveNow, ROC-AUC (giả định 30 ngày) từ 0,632
lên 0,651. Tỷ lệ đủ tiền của DonorsChoose cao hơn nhiều so với gây quỹ ở Việt Nam, nên mức xác suất
vẫn cần lớp tự học bên dưới kéo về thực tế khi có dự án Giáo dục đã kết thúc trên Góp Mầm.

`ai-service` dùng mô hình này cho chiến dịch có lĩnh vực chuẩn Giáo dục mà không khớp nhóm
Kickstarter cụ thể (Xuất bản vẫn theo Publishing), kể cả khi chấm lịch sử cho lớp tự học bên dưới;
phản hồi ghi `model` là phiên bản mô hình Giáo dục, `metrics` của nó (giao diện ghi nguồn
DonorsChoose), không thêm `caveats` riêng. Thiếu file hoặc `recommended: false` thì giữ mô hình
chung; `/health` báo ở `models.education_prediction` nhưng không chuyển sang `degraded`.

## Tự học từ dự án Góp Mầm đã kết thúc

Mỗi lần dự đoán, backend gửi kèm các dự án đã kết thúc (`app/services/platform_learning.py`, không
cần huấn luyện lại):

1. **Hiệu chỉnh mức chung** theo các dự án tương tự (lĩnh vực, mục tiêu, thời hạn gần nhau).
2. **Học thêm từ nội dung** mà Kickstarter không có: *có video*, *từ 3 ảnh trở lên*, *câu chuyện
   từ 300 từ trở lên*. Hồi quy logistic có phạt (ridge) trên phần chênh lệch giữa kết quả thật và
   mô hình gốc; mỗi thông tin cần **≥ 15 dự án ở mỗi nhóm có/không** mới được học (ít hơn thì báo
   `insufficient_data`, không ảnh hưởng), tổng điều chỉnh tối đa ±0,75 log-odds. Thông tin học được
   hiện thành yếu tố giải thích như các đặc trưng khác.

   **Thử nghiệm bằng dữ liệu mô phỏng** (`backend/scripts/seed-ai-history.ts`): 150 dự án có nội
   dung ngẫu nhiên với ảnh hưởng **tự đặt** (log-odds) video +0,8, từ 3 ảnh +0,5, câu chuyện ≥300
   từ +0,6. Trên bộ đang nạp (150 mô phỏng + 9 dự án thật), AI học được ≈ +0,96 / +0,23 / −0,26 —
   video đúng, câu chuyện sai chiều vì trong mẫu này dự án câu chuyện dài tình cờ đạt ít hơn
   (57,8% so với 64,0%). Lặp 20 lần với dữ liệu sinh cùng quy luật: 150 dự án học trung bình
   +0,66 / +0,36 / +0,45 (dao động ±0,3, sai chiều 0 / 4 / 3 lần trên 20); 1.500 dự án
   +0,72 / +0,39 / +0,54 (±0,1, không lần nào sai chiều). Kết luận: cơ chế học lại đúng quy luật
   khi đủ dữ liệu; 150 dự án mới cho xu hướng, chưa đủ để tin từng con số.
   Từ 01/01/2027 backend không gửi dự án mô phỏng khi ước lượng trên web: ảnh hưởng tự đặt không
   được cộng hay trừ điểm dự án thật.

Thời hạn gây quỹ tối đa **60 ngày** (như Kickstarter): gợi ý thời hạn chỉ trong 30–60 ngày, dự án
cũ vượt 60 ngày được trả kèm `caveats` vì ít có trong dữ liệu huấn luyện.

## Dữ liệu chấm rủi ro ở cấp chiến dịch

Mô hình gian lận học trên giao dịch của **một khách hàng** (IEEE-CIS). Từ 14/12/2026 mô hình
**chấm từng cam kết** của chiến dịch, không chấm số liệu gộp (bản cũ làm `total_payment_count`
thành tổng giao dịch cả chiến dịch và `new_account_days` thành tuổi tài khoản chủ dự án, nên
chiến dịch đông người ủng hộ bị nghi chỉ vì có nhiều giao dịch):

- Backend (`buildPledgeFraudTransactions`, hàm thuần `pledge-transactions.ts`) lấy tối đa 500 cam
  kết gần nhất, tính 5 đặc trưng **theo người ủng hộ** đúng như `build_fraud_features` trong
  notebook: số lần ủng hộ trong 1 giờ / tích lũy (mọi chiến dịch), z so với các lần trước của chính
  họ (≥ 2 lần, chưa đủ thì so với phân phối `log(1 + số tiền)` của nền tảng, kẹp ±10), tuổi tài
  khoản lúc cam kết. Cam kết ghi ngày trước khi có tài khoản (dữ liệu seed lùi ngày) thì bỏ tuổi
  tài khoản thay vì ép về 0. Gửi trong trường `transactions` (`ref` = id người ủng hộ).
- ai-service (`_assess_transactions`) chấm cả lô một lần, lấy cam kết có phân vị cao nhất
  `p_max`; điểm mô hình của chiến dịch là `p_max ** n` (xác suất `n` giao dịch bình thường đều thấp
  hơn nó), vì 23 cam kết bình thường đã có ~90% khả năng có một cam kết lọt nhóm 10% cao nhất.
- Khi mô hình là nguyên nhân, phản hồi có `top_transaction_ref`; backend gắn tên người đó vào lý do
  (`subject`), bằng chứng có `ml_transactions_scored`, `ml_transactions_flagged`, `ml_tx_<đặc
  trưng>` (số liệu của chính cam kết đó) và `ml_driver_<đặc trưng>` (phân vị tụt bao nhiêu khi coi
  đặc trưng đó là thiếu).

Các đặc trưng cấp chiến dịch dưới đây vẫn được gửi trong `features`, nhưng chỉ cho **luật**
nghiệp vụ và bằng chứng (mô hình không đọc chúng khi có `transactions`):

- `contribution_count_1h` = số giao dịch nhiều nhất của **cùng một tài khoản** vào chiến dịch
  trong 1 giờ. Đếm cả chiến dịch thì chiến dịch được chia sẻ rộng (6 người ủng hộ trong một giờ)
  sẽ bị gắn cờ rủi ro cao.
- `amount_z_score` = độ lệch của khoản lớn nhất tính trên **log số tiền**. Số tiền ủng hộ lệch
  phải mạnh nên tính trên số tiền thô sẽ gắn cờ oan các khoản hào phóng hợp lệ. Chỉ tính khi
  khoản lớn nhất gấp **ít nhất 2 lần trung vị** (`MIN_AMOUNT_OUTLIER_RATIO`), ngược lại gửi 0:
  z-score chỉ đo độ lệch tương đối, nên với n−1 khoản bằng nhau và 1 khoản khác, z luôn bằng
  √(n−1) dù chênh bao nhiêu (11 khoản 4.208.000 ₫ + 1 khoản 4.212.000 ₫ → z = √11 ≈ 3,32, từng
  bị gắn cờ cao oan). Luật `RULE_BIG_JUMP` ở ai-service cũng bỏ qua khi nhận
  `amount_max_median_ratio` < 2.
- `amount_max_median_ratio` = khoản lớn nhất gấp mấy lần trung vị. Không phải đặc trưng của mô
  hình (mô hình chỉ đọc `FRAUD_FEATURES`), chỉ dùng cho luật và làm bằng chứng cho admin.
- `new_account_days` = tuổi tài khoản chủ dự án (ngày), cho luật tài khoản mới và dòng bối cảnh
  trên giao diện admin; giá trị 0 (tạo trong ngày) vẫn được giữ trong `evidences`.
- `total_payment_count`, `failed_payment_count` là tổng của chiến dịch (phục vụ luật tỷ lệ thất
  bại); `counted_payment_count` là số cam kết hợp lệ dùng để tính độ lệch số tiền.

## Rủi ro lúc duyệt (dự án giống dự án bị Kickstarter đình chỉ)

Mô hình IEEE-CIS chỉ thấy hành vi thanh toán, nên gần như không góp vào các kiểu gian lận riêng
của gây quỹ. Mô hình này (`app/services/campaign_risk.py`, mục 3b notebook tới `real.8`; chưa đạt điều kiện xuất nên đã gỡ khỏi notebook ở `real.9`) chấm **bản thân chiến
dịch** bằng 6 thông tin lúc ra mắt giống mô hình dự đoán thành công (lĩnh vực 15 nhóm, mục tiêu,
số ngày, số từ của tên, tháng, thứ), học từ nhãn `state = suspended` của bộ Kaggle
`ks-projects-201801` (đình chỉ vì vi phạm quy định, trong đó có lừa đảo). Hậu tố `(Suspended)` /
`(Canceled)` trong tên được xóa trước khi đếm từ để không rò rỉ nhãn. Bộ Web Robots không dùng
được: đợt 2026-11 chỉ có 6/113 nghìn dự án `suspended`.

- Backend gửi thêm `goal_amount`, `duration_days`, `name_words`, `launch_month`,
  `launch_weekday`, `category_id` và `category_name` khi quét chiến dịch; các trường này không
  hiện trong `evidences`, thay vào đó là `suspension_risk_percentile`.
- Xác suất đổi thành phân vị (bảng phân vị lấy từ tập valid); hai mô hình lấy **giá trị cao
  hơn** và chiếm 25% điểm (`max(0,75 × luật + 0,25 × mô hình, luật)`). Lúc duyệt chưa có giao
  dịch nên điểm luật bằng 0 và phần 25% không bao giờ chạm mức Vừa (0,35): với công thức đó mô
  hình không đóng góp gì. Từ `2026.12-susp.2`, chiến dịch có phân vị ≥ `alert_percentile` (ghi
  trong `campaign_risk_metrics.json`, mặc định 0,99) được nâng lên **mức Vừa** kèm lý do
  `ML_SUSPENSION_PATTERN`; mô hình không bao giờ tự đẩy lên mức Cao.
- `alert_percentile` chọn trên tập valid: gắn cờ 1% hoặc 2% chiến dịch rủi ro nhất, lấy mức rộng
  nhất mà nhóm bị gắn cờ có tỷ lệ bị đình chỉ ≥ 3 lần mặt bằng. `system_contribution_test` trong
  metrics so "chỉ luật" (0 chiến dịch bị gắn cờ lúc duyệt) với "luật + mô hình" trên tập test.
- Notebook chỉ xuất file mô hình khi ROC-AUC test ≥ 0,60, hơn mốc "chỉ nhìn mục tiêu" **và**
  nhóm bị gắn cờ trên test vẫn có lift ≥ 3; nếu không chỉ có `campaign_risk_metrics.json`
  (`adopted: false`). Thiếu file thì `/health` báo `suspension_risk.loaded = false` nhưng vẫn
  `ready` (mô hình không bắt buộc).
- Giới hạn: "bị đình chỉ" ≠ "lừa đảo"; nhiều dự án bị đình chỉ vì hành vi trong lúc gây quỹ mà
  thông tin lúc ra mắt không thấy; dữ liệu Kickstarter 2009–2018, chủ yếu ở Mỹ.

**Kết quả `2026.12-susp.2` (08/12/2026) — chưa xuất mô hình.** 372.293 dự án Kaggle, 1.845 bị
đình chỉ (0,50%); chia 70/10/20 theo thời gian. ROC-AUC test 0,638 (valid 0,628; chỉ nhìn mục tiêu
0,516), kiểm định chéo 0,589 ± 0,031. Lĩnh vực là tín hiệu chính (giảm ROC-AUC 0,12 khi xáo trộn),
tiếp theo là mục tiêu (0,026); số từ của tên, tháng, thứ không giúp. Trên valid, gắn cờ 2% chiến
dịch đạt lift 3,16× (1%: 3,79×) nên chọn `alert_percentile` 0,98. Trên test, nhóm 2% này chỉ còn
lift **2,86×** (18,5/1.000 chiến dịch lên mức Vừa, 1,9% trong số đó bị đình chỉ thật, bắt được 5,3%
tổng số dự án bị đình chỉ) — dưới ngưỡng 3× nên notebook không xuất `.pkl`; ai-service chạy như
trước (chỉ luật). Nếu muốn bật, phương án thận trọng là gắn cờ 1% (test lift 3,26×), nhưng ngưỡng
phải chọn lại trên valid chứ không chọn theo test.

## Phương án dự phòng

Mỗi tính năng tự chuyển sang phương án không dùng học máy khi file mô hình thiếu hoặc nạp lỗi
(vd. lệch phiên bản scikit-learn). `GET /api/v1/health` cho biết tính năng nào đang chạy bằng
mô hình (`models.*.loaded`, `model_status: ready | degraded`).

| Tính năng | Khi thiếu mô hình | Phản hồi |
|-----------|-------------------|----------|
| Dự đoán thành công | Công thức kinh nghiệm: xuất phát từ tỷ lệ thành công nền của dữ liệu huấn luyện (≈ 40%), cộng/trừ log-odds theo mục tiêu, thời gian, hồ sơ, ảnh, video, ngân sách, xác minh, người ủng hộ sớm. Chiều tác động khớp mô hình thật (mục tiêu lớn hơn, kêu gọi dài hơn → giảm) | `fallback: true`, `model: null`; giao diện ghi "ước lượng sơ bộ" |
| Phát hiện gian lận | Chỉ luật nghiệp vụ | `method: "RULE"`, `fallback: true` |
| Gợi ý | Chỉ ghép đúng lĩnh vực người dùng đã chọn/tương tác, kèm độ phổ biến | `source: "CONTENT"` thay vì `"COLLABORATIVE"` |

Khi cả dịch vụ AI không phản hồi, backend tự xử lý: gợi ý xếp theo độ phổ biến
(`POPULAR_FALLBACK`), ước lượng trả `available: false`, quét rủi ro dùng luật trong
`risk-alert.service.ts`.

Isolation Forest (không giám sát) từng là tầng dự phòng cho phát hiện gian lận nhưng đã bỏ:
trên dữ liệu thật nó chỉ đạt ROC-AUC 0,491 (ngang đoán ngẫu nhiên), lại học từ dữ liệu tổng hợp,
nên giữ nó chỉ làm điểm rủi ro nhiễu hơn so với dùng luật. Pipeline cũ học từ dữ liệu tổng hợp
(`training/`, CSV tổng hợp, độ tương đồng lĩnh vực tính từ CSV) đã gỡ khỏi repo ngày 05/11/2026.

## Tạo lại

Chạy `notebooks/train_real_data_colab.ipynb` trên Google Colab (Run all), tải `gopmam_models.zip`
về và chép các file cần thay vào thư mục này. Hướng dẫn chi tiết ở `data/README.md`.

Notebook phải dùng **đúng phiên bản thư viện ghim trong `requirements.txt`** (khác phiên bản thì
`joblib.load` có thể lỗi). Sau khi thay mô hình, khởi động lại AI service (mô hình
được nạp một lần và giữ trong bộ nhớ).

Chỉ nạp mô hình do dự án tạo và kiểm soát. Không dùng `joblib.load` hoặc `pickle.load` với file do người dùng tải lên.
