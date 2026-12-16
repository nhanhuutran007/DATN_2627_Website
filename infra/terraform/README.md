# Hướng dẫn từng bước cấu hình AWS và chạy Terraform từ số 0

Bạn chưa có gì trên AWS là hoàn toàn bình thường! Điểm mạnh của **Terraform (Infrastructure as Code)** là nó sẽ *tự động hóa* việc tạo ra tất cả các "instance", Load Balancer, và Database trên AWS thay vì bạn phải vào trang web của AWS và bấm tạo bằng tay từng cái một.

Để Terraform có thể "điều khiển" được tài khoản AWS của bạn, bạn chỉ cần làm theo **3 bước chuẩn bị** cực kỳ đơn giản dưới đây.

---

## Bước 1: Chuẩn bị tài khoản AWS & Lấy "Chìa khóa" (Access Key)

Đầu tiên, bạn cần cấp cho máy tính của mình một chiếc "chìa khóa" để nó có quyền ra lệnh cho AWS tạo tài nguyên.

1. **Tạo tài khoản AWS:** Truy cập [aws.amazon.com](https://aws.amazon.com/) và đăng ký một tài khoản (Bạn sẽ cần thẻ VISA/Mastercard để đăng ký, AWS sẽ trừ thử 1$ và hoàn lại để xác minh thẻ).
2. **Tạo Access Key:**
   - Đăng nhập vào **AWS Management Console**.
   - Ở thanh tìm kiếm trên cùng, gõ **IAM** và chọn dịch vụ IAM.
   - Ở menu bên trái, chọn **Users** -> Bấm nút **Create user**.
   - Đặt tên cho user (VD: `terraform-admin`). Bấm *Next*.
   - Ở mục Permissions, chọn **Attach policies directly**. Tìm và tick vào ô **AdministratorAccess** (quyền cao nhất để tạo tài nguyên). Bấm *Next* -> *Create user*.
   - Sau khi tạo xong, bấm vào tên User `terraform-admin` vừa tạo. Chuyển sang tab **Security credentials**.
   - Cuộn xuống phần **Access keys**, bấm **Create access key**. Chọn mục *Command Line Interface (CLI)*, check vào ô xác nhận rồi bấm *Next* -> *Create access key*.
   - **QUAN TRỌNG:** Màn hình sẽ hiện ra **Access key ID** và **Secret access key**. Bạn hãy *Copy và Lưu lại* hai mã này ở một nơi an toàn (Secret key chỉ hiện đúng 1 lần này).

---

## Bước 2: Cài đặt các công cụ cần thiết lên máy tính (Windows)

Bạn cần 3 công cụ sau cài đặt trên máy tính cá nhân của mình:

1. **AWS CLI:** Công cụ giao tiếp với AWS.
   - Tải về và cài đặt: [AWS CLI for Windows](https://awscli.amazonaws.com/AWSCLIV2.msi)
2. **Terraform:** Công cụ chạy mã nguồn hạ tầng.
   - Tải file `.zip` dành cho Windows tại: [Terraform Downloads](https://developer.hashicorp.com/terraform/install).
   - Giải nén file `.zip` (bạn sẽ được 1 file `terraform.exe`). Copy file này vào một thư mục (VD: `C:\terraform`), sau đó [thêm đường dẫn `C:\terraform` vào biến môi trường PATH của Windows](https://www.architectryan.com/2018/03/17/add-to-the-path-on-windows-10/).
3. **Docker Desktop:** Để build các image Frontend/Backend chuẩn bị đưa lên AWS.
   - Tải và cài đặt: [Docker Desktop](https://www.docker.com/products/docker-desktop/).

---

## Bước 3: Đăng nhập AWS trên máy tính của bạn

Mở **PowerShell** hoặc **Terminal** trên máy tính lên và gõ:

```bash
aws configure
```

Hệ thống sẽ hỏi bạn 4 thông tin, hãy điền như sau:
1. `AWS Access Key ID`: Dán cái Access Key ID bạn lấy ở Bước 1 vào.
2. `AWS Secret Access Key`: Dán Secret Key vào.
3. `Default region name`: Gõ `ap-southeast-1` (Đây là máy chủ ở Singapore, gần VN nhất).
4. `Default output format`: Bấm Enter bỏ qua (để mặc định).

Vậy là máy tính của bạn đã được kết nối với tài khoản AWS!

---

## Bước 4: Chạy Terraform để tự động tạo hệ thống

Mở PowerShell tại thư mục Terraform của dự án:

```powershell
cd infra/terraform
```

### Lệnh 1: Khởi tạo Terraform và khai báo secret
```powershell
terraform init
Copy-Item terraform.tfvars.example terraform.tfvars   # rồi thay bằng giá trị ngẫu nhiên
```
`terraform.tfvars` chứa mật khẩu DB, JWT secret, webhook secret và `ai_api_key`; file này đã được `.gitignore`, **không commit**. Sinh giá trị ngẫu nhiên bằng `python -c "import secrets; print(secrets.token_hex(32))"`.

### Lệnh 2: Tạo kho chứa Docker (ECR) trước
Các ECS service kéo image từ ECR, nên phải có kho và image trước khi tạo service:
```powershell
terraform apply -target="aws_ecr_repository.frontend" -target="aws_ecr_repository.backend" -target="aws_ecr_repository.ai_service"
```

### Lệnh 3: Build và đẩy image (cần Docker Desktop đang chạy)
```powershell
.\deploy.ps1 push
```
Script tự đăng nhập ECR, build 3 image `linux/amd64` (frontend, backend, ai-service) và đẩy tag `latest`.
Lưu ý: image AI đóng gói các file mô hình `.pkl` trong `ai-service/models/` (không có trên Git), cần train/copy sẵn trên máy build.

### Lệnh 4: Tạo toàn bộ phần còn lại
```powershell
terraform apply
```
Mất khoảng 10 phút (RDS lâu nhất). Terraform tạo VPC, ALB, RDS MySQL 8.4, Cloud Map, CloudWatch Logs và 4 ECS service. Dòng cuối in ra **`alb_dns_name`**.

### Lệnh 5: Tạo bảng và dữ liệu mẫu trên RDS
RDS không mở ra Internet nên migration/seed chạy bằng *one-off ECS task* trong VPC (dùng lại image backend):
```powershell
.\deploy.ps1 migrate
.\deploy.ps1 seed       # tùy chọn: tài khoản + chiến dịch mẫu (bỏ qua nếu DB đã có user)
.\deploy.ps1 status     # trạng thái service + URL website
```
Mở `http://<alb_dns_name>` trên trình duyệt.

### Cập nhật code sau này
```powershell
.\deploy.ps1 push
.\deploy.ps1 migrate    # nếu có migration mới
.\deploy.ps1 redeploy   # buộc ECS kéo image mới
```

### Kiến trúc triển khai
- **ALB (:80, hoặc :443 khi `enable_https`)**: `/api/v1/*` → backend, còn lại → frontend. AI service **không** mở ra ALB.
- **Cloud Map (`gopmam.local`)**: backend gọi `ai.gopmam.local:8000` (kèm header `X-AI-Key`) và `redis.gopmam.local:6379`; SSR của frontend gọi `backend.gopmam.local:4000`.
- **RDS MySQL 8.4** private, bắt buộc TLS; backend xác minh chứng chỉ bằng CA bundle của RDS đóng sẵn trong image (`DB_SSL=true`).
- **Mạng ba tầng** (`vpc.tf`): subnet công khai chỉ có ALB và NAT Gateway, subnet ứng dụng chứa các task không có IP công khai, subnet dữ liệu chứa MySQL và không có tuyến Internet. NAT Gateway tốn khoảng 1,4 USD/ngày cộng IP công khai.
- **Phát hiện tấn công** (`flow_logs.tf`, `waf.tf`): backend đọc VPC Flow Logs và nhật ký WAF, quản trị viên chặn IP qua IP set `gopmam-blocked-*`; Terraform không ghi đè nội dung danh sách này.
- **Đo tải**: đặt `waf_exempt_ips = ["<IPv4 máy đo>/32"]` rồi apply, chạy `infra/scripts/load-test.mjs`, đo xong thì xóa và apply lại.
- **Phân vùng mạng** (`security_groups.tf`): mỗi dịch vụ một security group. AI, Redis và MySQL chỉ nhận kết nối từ backend; frontend không chạm được ba dịch vụ này. Khi dùng tên miền riêng, ALB chỉ nhận kết nối từ dải IP của Cloudflare.
- **Tường lửa** (`waf.tf`): AWS WAF gắn vào ALB, gồm bộ luật Common, Known Bad Inputs, SQLi của AWS và giới hạn yêu cầu theo IP (`waf_rate_limit`, `waf_rate_limit_auth`, mỗi 60 giây). Nghi chặn nhầm: đặt `waf_block = false` (chỉ ghi nhận) rồi xem `aws logs tail aws-waf-logs-gopmam --follow`.
- **Giám sát** (`monitoring.tf`): `terraform output dashboard_url` mở bảng CloudWatch; 7 cảnh báo, gửi email nếu đặt `alarm_email` (phải bấm xác nhận trong thư AWS gửi).
- **GeoIP**: quốc gia và nhà mạng của IP (DB-IP Lite) được tải sẵn vào image backend lúc build.
- **Log**: CloudWatch `/ecs/gopmam/<service>`, giữ 7 ngày. Xem nhanh: `aws logs tail /ecs/gopmam/backend --follow`.
- **Email**: backend gửi qua SMTP khi khai báo `smtp_*` + `mail_from` trong `terraform.tfvars`; để trống thì email chỉ ghi log. Link trong email dùng `public_url` (tên miền riêng nếu đã bật HTTPS).
- **Cân bằng tải** (`autoscaling.tf`): frontend và backend mỗi service chạy `web_min_count` (mặc định 2) task trải trên 2 AZ, tự co giãn tới `web_max_count` (mặc định 4) theo CPU trung bình (`autoscaling_cpu_target` = 60%) và số request/phút mỗi task (`autoscaling_requests_per_target` = 1000), tăng sau 60 giây, giảm sau 300 giây. ALB chọn task ít request đang xử lý nhất (`least_outstanding_requests`), task bị gỡ chỉ chờ 30 giây. Deploy cuốn chiếu (giữ 100% task cũ tới khi task mới khỏe, task mới hỏng thì tự quay lại bản cũ). Không cần sticky session: JWT, rate limit ở Redis, ảnh ở S3. Job định kỳ của backend chỉ chạy ở 1 task mỗi lượt nhờ bảng `scheduler_locks` (migration `1790000000039`) → **phải push image backend mới + chạy migrate trước khi apply lên ≥2 task**. Redis và AI service vẫn 1 task (gọi nội bộ, không qua ALB). Muốn tiết kiệm khi demo: `web_min_count = 1`.
- Giới hạn cho bản demo: secret truyền qua biến môi trường của task definition (chưa dùng Secrets Manager); Redis không có volume bền vững.

### Dùng tên miền riêng (vd. gopmam.com, DNS quản lý trên Cloudflare)
Chứng chỉ SSL lấy miễn phí từ AWS ACM; Cloudflare đứng trước ALB (proxy bật).

1. Trong `terraform.tfvars`: `domain_name = "gopmam.com"`, `enable_https = false`, rồi `terraform apply`. Terraform tạo chứng chỉ ACM (trạng thái `PENDING_VALIDATION`).
2. `terraform output acm_validation_records` → thêm từng bản ghi vào Cloudflare: **Type CNAME, Proxy status DNS only**, ô Name chỉ điền phần trước `.gopmam.com`. Chờ `terraform output acm_certificate_status` (hoặc `aws acm list-certificates`) báo `ISSUED` (thường 5–30 phút). Giữ các bản ghi này để ACM tự gia hạn.
3. Đặt `enable_https = true` và `trust_proxy_hops = 2` (Cloudflare + ALB), `terraform apply`: ALB mở listener 443, cổng 80 chuyển sang HTTPS, backend/frontend dùng `https://gopmam.com` cho link email, CORS, canonical.
4. Trên Cloudflare: thêm `CNAME @` và `CNAME www` trỏ về `alb_dns_name`, **Proxied**; SSL/TLS chọn **Full (strict)** (không dùng *Flexible*: gây vòng lặp chuyển hướng); nên bật *Always Use HTTPS*.

ALB chỉ nhận kết nối từ Cloudflare, nên mở thẳng `alb_dns_name` sẽ không vào được. Muốn kiểm thử trước khi sửa DNS thì tạm thêm IP của mình: `terraform apply -var 'alb_extra_cidrs=["<IP>/32"]'`, chạy `ALB_IP=<IP của ALB> node infra/scripts/verify-aws.mjs https://gopmam.com`, rồi `terraform apply` lại để gỡ.

`alb_dns_name` đổi mỗi lần tạo lại ALB (sau khi tắt/bật hệ thống) → cập nhật lại 2 bản ghi CNAME `@`/`www` trên Cloudflare. Chứng chỉ ACM không bị xóa bởi lệnh "tắt hệ thống" bên dưới nên không phải xác minh lại.

---

> [!WARNING]
> **TẮT KHI KHÔNG SỬ DỤNG ĐỂ KHÔNG MẤT TIỀN:**
> ALB, RDS, Fargate và IPv4 công khai tính phí theo giờ (ước tính khoảng 4 USD/ngày khi bật đủ 4 service). AWS WAF thêm khoảng 11 USD/tháng, chia theo giờ, **kể cả khi ALB đã tắt**.

### Tắt hệ thống nhưng giữ image (khuyến nghị giữa các đợt phát triển)
Xóa mọi thứ trừ 3 kho ECR (image ~0,3 GB, khoảng vài cent/tháng) để lần sau bật lại không phải build lại:
```powershell
terraform plan -destroy -out=destroy.tfplan -target="aws_vpc.main" -target="aws_ecs_cluster.main" `
  -target="aws_iam_role.ecs_task_execution_role" -target="aws_cloudwatch_log_group.service" -target="aws_db_instance.mysql" `
  -target="aws_wafv2_web_acl.main" -target="aws_wafv2_ip_set.blocked" -target="aws_wafv2_ip_set.exempt" `
  -target="aws_eip.nat" -target="aws_iam_role.flow_logs" -target="aws_cloudwatch_log_group.flow" -target="aws_cloudwatch_log_group.waf" -target="aws_cloudwatch_dashboard.main" -target="aws_sns_topic.alarms"
terraform apply destroy.tfplan    # kiểm tra plan không có aws_ecr_repository rồi mới apply
Remove-Item destroy.tfplan        # plan chứa secret
```
Dữ liệu RDS bị xóa (không giữ snapshot).

### Bật lại để test
```powershell
.\deploy.ps1 push        # build lại image nếu code đã thay đổi
terraform apply
.\deploy.ps1 migrate
.\deploy.ps1 seed
.\deploy.ps1 status
```

### Xóa sạch hoàn toàn (kể cả ECR)
```powershell
terraform destroy
```
Kho ECR có `force_delete = true` nên bị xóa kèm image.
