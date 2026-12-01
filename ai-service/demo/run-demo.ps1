# Chạy giao diện demo dự đoán thành công trên máy: .\ai-service\demo\run-demo.ps1
# Lần đầu tự tạo môi trường riêng ai-service\demo\.venv và cài thư viện (vài phút).
# Tham số -ModelsDir để demo bộ mô hình khác (vd. thư mục giải nén từ gopmam_models.zip).
param(
    [string]$ModelsDir = "",
    [int]$Port = 8501
)
$ErrorActionPreference = "Stop"
$env:PYTHONUTF8 = "1"
$demo = $PSScriptRoot
$venv = Join-Path $demo ".venv"
$python = Join-Path $venv "Scripts\python.exe"

if (-not (Test-Path $python)) {
    Write-Host "Tạo môi trường demo (lần đầu)..."
    if (Get-Command py -ErrorAction SilentlyContinue) { & py -3.12 -m venv $venv }
    else { & python -m venv $venv }
    if (-not (Test-Path $python)) { throw "Không tạo được $venv (cần Python 3.12)." }
}

# Cài (hoặc cài lại nếu lần trước dừng giữa chừng) khi chưa nạp được streamlit.
& $python -c "import importlib.util as u, sys; sys.exit(0 if u.find_spec('streamlit') and u.find_spec('sklearn') else 1)"
if ($LASTEXITCODE -ne 0) {
    Write-Host "Cài thư viện cho demo (vài phút)..."
    & $python -m pip install --disable-pip-version-check -q -r (Join-Path $demo "requirements-demo.txt")
    if ($LASTEXITCODE -ne 0) { throw "Cài thư viện thất bại." }
}

if ($ModelsDir) { $env:GOPMAM_MODELS_DIR = (Resolve-Path $ModelsDir).Path }
else { Remove-Item Env:GOPMAM_MODELS_DIR -ErrorAction SilentlyContinue }

$url = "http://localhost:$Port"
Write-Host "Đang khởi động... trình duyệt sẽ tự mở $url (Ctrl+C để dừng)"
# Chạy headless để Streamlit không hỏi email ở lần đầu; tự mở trình duyệt khi cổng đã sẵn sàng.
Start-Job -ArgumentList $Port, $url -ScriptBlock {
    param($port, $url)
    for ($i = 0; $i -lt 120; $i++) {
        try {
            $client = New-Object System.Net.Sockets.TcpClient("127.0.0.1", $port)
            $client.Close()
            Start-Process $url
            return
        } catch { Start-Sleep -Milliseconds 500 }
    }
} | Out-Null
& $python -m streamlit run (Join-Path $demo "app.py") `
    --server.port $Port --server.headless true --browser.gatherUsageStats false
