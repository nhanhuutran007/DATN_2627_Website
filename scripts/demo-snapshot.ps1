# Bản dữ liệu chuẩn cho phần demo slide 29 (chỉ dùng với Docker trên máy). Gọi qua scripts\demo-snapshot.cmd.
#   luu   lưu database + ảnh đang có thành bản chuẩn
#   nap   đưa máy về bản chuẩn, dời ngày tới hôm nay, rồi tạo mới dữ liệu demo và kiểm tra từng bước
# Tùy chọn: --dong-y (không hỏi lại), --khong-cho (không chờ hai cảnh báo của bước 4).
# Bản lưu nằm trong infra\database_mau (git bỏ qua) vì chứa email thật và lịch sử giao dịch.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Repo = Split-Path $PSScriptRoot -Parent
$Dir = Join-Path $Repo 'infra\database_mau\demo-slide29'
$Dump = Join-Path $Dir 'ban-chuan.sql'
$Uploads = Join-Path $Dir 'ban-chuan-uploads.tar'
$Project = if ($env:COMPOSE_PROJECT) { $env:COMPOSE_PROJECT } else { 'crowdfunding-platform' }
$Backend = "$Project-backend-1"; $Mysql = "$Project-mysql-1"; $Nginx = "$Project-nginx-1"
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { $env:PATH += ';C:\Program Files\Docker\Docker\resources\bin' }

function Invoke-Docker {
  & docker @args
  if ($LASTEXITCODE -ne 0) { throw "Lệnh docker $($args[0]) bị lỗi (mã $LASTEXITCODE)." }
}

# Không dùng nháy kép trong lệnh sh: PowerShell 5.1 làm mất nháy kép khi gọi chương trình ngoài.
$Login = 'MYSQL_PWD=$MYSQL_ROOT_PASSWORD'

function Save-Database([string]$Path) {
  Invoke-Docker exec $Mysql sh -c "$Login mysqldump -uroot --single-transaction --quick --routines --triggers --no-tablespaces --default-character-set=utf8mb4 --add-drop-database --result-file=/tmp/demo-out.sql --databases `$MYSQL_DATABASE"
  $partial = "$Path.dang-ghi"
  Invoke-Docker cp -q "${Mysql}:/tmp/demo-out.sql" $partial
  Invoke-Docker exec $Mysql rm -f /tmp/demo-out.sql
  Get-DumpDate $partial | Out-Null
  Move-Item -LiteralPath $partial -Destination $Path -Force
}

# Ngày xuất bản lưu (UTC), cũng là dấu hiệu tệp được ghi trọn vẹn.
function Get-DumpDate([string]$Path) {
  $last = (Get-Content -LiteralPath $Path -Tail 3 -Encoding UTF8) -join ' '
  if ($last -notmatch 'Dump completed on (\d{4}-\d{2}-\d{2})') { throw "Bản lưu $Path không trọn vẹn." }
  return $Matches[1]
}

function Import-Database([string]$Path) {
  Invoke-Docker cp -q $Path "${Mysql}:/tmp/demo-in.sql"
  Invoke-Docker exec $Mysql sh -c "$Login mysql -uroot --default-character-set=utf8mb4 < /tmp/demo-in.sql"
  Invoke-Docker exec $Mysql rm -f /tmp/demo-in.sql
}

# Dời mọi mốc thời gian theo số ngày đã trôi qua, để các dự án đang gây quỹ vẫn còn hạn như lúc lưu.
function Move-Dates([string]$From) {
  $sql = @'
SET SESSION group_concat_max_len = 1000000;
SELECT CONCAT('SET @n = DATEDIFF(UTC_DATE(), ''__FROM__''); SET FOREIGN_KEY_CHECKS = 0; START TRANSACTION;');
SELECT CONCAT('UPDATE `', table_name, '` SET ',
              GROUP_CONCAT(CONCAT('`', column_name, '` = `', column_name, '` + INTERVAL @n DAY') ORDER BY ordinal_position SEPARATOR ', '),
              IF(table_name = 'campaign_view_daily', ' ORDER BY `view_date` DESC', ''), ';')
  FROM information_schema.columns
 WHERE table_schema = DATABASE() AND data_type IN ('date', 'datetime', 'timestamp') AND table_name <> 'scheduler_locks'
 GROUP BY table_name;
SELECT 'COMMIT; SELECT CONCAT(''Đã dời ngày thêm '', @n, '' ngày.'');';
'@.Replace('__FROM__', $From)
  $file = Join-Path $env:TEMP "demo-doi-ngay-$PID.sql"
  try {
    [IO.File]::WriteAllText($file, $sql, (New-Object Text.UTF8Encoding $false))
    Invoke-Docker cp -q $file "${Mysql}:/tmp/demo-gen.sql"
  } finally { if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file } }
  $mysqlCmd = "$Login mysql -uroot --default-character-set=utf8mb4 -N -r `$MYSQL_DATABASE"
  Invoke-Docker exec $Mysql sh -c "$mysqlCmd < /tmp/demo-gen.sql > /tmp/demo-shift.sql && $mysqlCmd < /tmp/demo-shift.sql"
  Invoke-Docker exec $Mysql rm -f /tmp/demo-gen.sql /tmp/demo-shift.sql
}

function Wait-Backend {
  for ($i = 0; $i -lt 60; $i++) {
    if ((& docker inspect $Backend --format '{{.State.Health.Status}}') -eq 'healthy') { return }
    Start-Sleep -Seconds 2
  }
  throw "Backend chưa sẵn sàng sau 2 phút; xem docker logs $Backend."
}

function Save-Baseline {
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  Save-Database $Dump
  Invoke-Docker exec $Backend tar -cf /tmp/demo-uploads.tar -C /app/uploads .
  Invoke-Docker cp -q "${Backend}:/tmp/demo-uploads.tar" $Uploads
  Invoke-Docker exec -u 0 $Backend rm -f /tmp/demo-uploads.tar
  Write-Host "[demo] Đã lưu bản chuẩn ngày $(Get-DumpDate $Dump) vào $Dir"
}

function Restore-Baseline([bool]$Confirmed, [bool]$NoWait) {
  foreach ($file in $Dump, $Uploads) { if (-not (Test-Path -LiteralPath $file)) { throw "Chưa có $file. Chép thư mục demo-slide29 vào infra\database_mau trước." } }
  $from = Get-DumpDate $Dump
  if (-not $Confirmed) {
    Write-Host "[demo] Toàn bộ dữ liệu web trên máy này sẽ trở về bản chuẩn ngày $from. Dữ liệu đang có được sao lưu trước."
    if ((Read-Host 'Gõ NAP rồi Enter để tiếp tục') -ne 'NAP') { Write-Host '[demo] Đã dừng, chưa thay đổi gì.'; return }
  }
  $backup = Join-Path $Dir ("truoc-khi-nap_{0:yyyy-MM-dd_HHmmss}.sql" -f (Get-Date))
  Save-Database $backup
  Write-Host "[demo] Đã sao lưu dữ liệu đang có: $backup"

  Invoke-Docker stop $Backend | Out-Null
  try {
    try {
      Import-Database $Dump
      Move-Dates $from
    } catch {
      Write-Host "[demo] Nạp bị lỗi, đang trả lại dữ liệu cũ: $($_.Exception.Message)"
      Import-Database $backup
      throw
    }
  } finally { Invoke-Docker start $Backend | Out-Null }
  Wait-Backend

  # Bản chuẩn có thể cũ hơn code: chạy các migration còn thiếu.
  $migration = (Invoke-Docker exec $Backend node_modules/.bin/typeorm-ts-node-commonjs -d typeorm.config.ts migration:run) -join "`n"
  if ($migration -notmatch 'No migrations are pending') { Write-Host '[demo] Đã chạy thêm migration mới.'; Invoke-Docker restart $Backend | Out-Null; Wait-Backend }
  Invoke-Docker cp -q $Uploads "${Backend}:/tmp/demo-uploads.tar"
  Invoke-Docker exec $Backend tar -xf /tmp/demo-uploads.tar -C /app/uploads
  Invoke-Docker exec -u 0 $Backend rm -f /tmp/demo-uploads.tar
  Invoke-Docker exec $Nginx nginx -s reload

  # Tạo mới dữ liệu bốn bước theo giờ hiện tại rồi tự kiểm tra (cùng việc với scripts\demo-data.cmd).
  Invoke-Docker cp -q (Join-Path $Repo 'backend\scripts\.') "${Backend}:/app/scripts"
  $seed = @('exec', $Backend, 'node_modules/.bin/ts-node', 'scripts/seed-demo.ts')
  if ($NoWait) { $seed += '--khong-cho' }
  & docker @seed
  if ($LASTEXITCODE -ne 0) { throw 'Đã nạp bản chuẩn nhưng còn bước demo CHƯA đạt ở trên.' }
}

try {
  foreach ($name in $Backend, $Mysql, $Nginx) {
    if ((& docker inspect $name --format '{{.State.Running}}') -ne 'true') { throw "$name chưa chạy. Bật Docker và dự án trước." }
  }
  switch ($args[0]) {
    'luu' { Save-Baseline }
    'nap' { Restore-Baseline ($args -contains '--dong-y') ($args -contains '--khong-cho') }
    default { Write-Host 'Dùng: scripts\demo-snapshot.cmd luu | nap [--dong-y] [--khong-cho]'; exit 2 }
  }
} catch {
  Write-Host "[demo] Lỗi: $($_.Exception.Message)"
  exit 1
}
