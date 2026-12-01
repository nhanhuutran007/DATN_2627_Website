# Demo dự đoán khả năng thành công (Streamlit)

Giao diện nhập thông tin một chiến dịch để xem ngay khả năng đạt mục tiêu, các yếu tố ảnh hưởng
(+/− điểm), biểu đồ *"nếu đổi mục tiêu / số ngày / lĩnh vực thì sao"* và tab **Đánh giá mô hình**.
Dùng để trình bày mô hình mà không phải chạy cả hệ thống (Docker, MySQL, đăng nhập).

| File | Vai trò |
|---|---|
| `gopmam_predict.py` | Chấm điểm giống `app/services/predictor.py` (test `tests/test_demo_predict.py` đối chiếu từng con số). Không có lớp *tự học từ dự án Góp Mầm đã kết thúc* vì cần dữ liệu của nền tảng. |
| `app.py` | Giao diện Streamlit |
| `requirements-demo.txt` | Thư viện riêng của demo, không đưa vào image Docker |
| `run-demo.ps1` | Tạo môi trường `demo\.venv` (lần đầu) rồi chạy |

## Chạy trên máy (Windows)

Từ thư mục gốc của repo:

```powershell
.\ai-service\demo\run-demo.ps1
```

- Lần đầu script tạo `ai-service\demo\.venv` (Python 3.12) và cài thư viện, mất vài phút. Những lần
  sau chỉ mất vài giây.
- Trình duyệt tự mở `http://localhost:8501`. Dừng bằng `Ctrl+C` trong cửa sổ PowerShell.
- Mặc định dùng mô hình ở `ai-service\models\`, tức đúng bản web đang chạy. Muốn demo bộ mô hình khác (vd.
  thư mục giải nén từ `gopmam_models.zip` của notebook):
  `.\ai-service\demo\run-demo.ps1 -ModelsDir D:\tam\gopmam_models`
- Nếu PowerShell chặn script (`running scripts is disabled`), chạy bằng:
  `powershell -ExecutionPolicy Bypass -File .\ai-service\demo\run-demo.ps1`

Chạy tay, không cần script:

```powershell
py -3.12 -m venv ai-service\demo\.venv
.\ai-service\demo\.venv\Scripts\python.exe -m pip install -r ai-service\demo\requirements-demo.txt
.\ai-service\demo\.venv\Scripts\python.exe -m streamlit run ai-service\demo\app.py
```

## Chạy trên Google Colab

Mục 7 của `notebooks/train_real_data_colab.ipynb` ghi hai file `gopmam_predict.py` và `app.py` ra
`/content/gopmam_demo/` bằng `%%writefile`, rồi mở giao diện qua link của Colab. **Hai ô đó là bản
sao của các file ở đây**: sửa ở thư mục này trước rồi chép sang notebook. Test
`tests/test_demo_predict.py` sẽ báo lỗi nếu hai nơi lệch nhau.
