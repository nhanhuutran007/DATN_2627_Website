variable "aws_region" {
  description = "AWS region to deploy resources"
  type        = string
  default     = "ap-southeast-1" # Singapore
}

variable "project_name" {
  description = "Name of the project"
  type        = string
  default     = "gopmam"
}

variable "image_tag" {
  description = "Tag Docker image trên ECR mà các ECS service chạy"
  type        = string
  default     = "latest"
}

# Secret không có giá trị mặc định: khai báo trong terraform.tfvars (đã .gitignore),
# xem terraform.tfvars.example.
variable "db_password" {
  description = "Password for the RDS MySQL database (RDS không nhận ký tự / @ \" và khoảng trắng)"
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.db_password) >= 12 && can(regex("^[^/@\" ]+$", var.db_password))
    error_message = "db_password cần ít nhất 12 ký tự và không chứa / @ \" hoặc khoảng trắng."
  }
}

variable "jwt_access_secret" {
  description = "JWT Access Secret for Backend"
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.jwt_access_secret) >= 32
    error_message = "jwt_access_secret cần ít nhất 32 ký tự."
  }
}

variable "jwt_refresh_secret" {
  description = "JWT Refresh Secret for Backend"
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.jwt_refresh_secret) >= 32
    error_message = "jwt_refresh_secret cần ít nhất 32 ký tự."
  }
}

variable "payment_webhook_secret" {
  description = "HMAC secret dùng để verify webhook thanh toán (X-Signature)"
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.payment_webhook_secret) >= 32
    error_message = "payment_webhook_secret cần ít nhất 32 ký tự."
  }
}

variable "ai_api_key" {
  description = "Khóa nội bộ backend gửi sang AI service qua header X-AI-Key"
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.ai_api_key) >= 32
    error_message = "ai_api_key cần ít nhất 32 ký tự."
  }
}

# --- Tên miền riêng + HTTPS (xem README.md, mục "Dùng tên miền riêng") ---
variable "domain_name" {
  description = "Tên miền gốc trỏ về ALB (vd. gopmam.com). Để trống thì chỉ dùng DNS tự động của ALB."
  type        = string
  default     = ""
}

variable "enable_https" {
  description = "Bật listener HTTPS 443 + chuyển HTTP sang HTTPS. Chỉ bật SAU KHI đã thêm bản ghi xác minh ACM vào DNS."
  type        = bool
  default     = false
}

variable "trust_proxy_hops" {
  description = "Số proxy phía trước backend: 1 = chỉ ALB, 2 = Cloudflare (proxy bật) + ALB"
  type        = number
  default     = 1
}

# --- Gửi email qua SMTP (để trống smtp_host thì email chỉ ghi vào log) ---
variable "smtp_host" {
  description = "SMTP server, vd. smtp.resend.com"
  type        = string
  default     = ""
}

variable "smtp_port" {
  description = "Cổng SMTP (465 = TLS ngay từ đầu, 587 = STARTTLS)"
  type        = number
  default     = 465
}

variable "smtp_secure" {
  description = "\"true\" khi dùng cổng 465"
  type        = string
  default     = "true"
}

variable "smtp_user" {
  description = "Tài khoản SMTP"
  type        = string
  default     = ""
}

variable "smtp_pass" {
  description = "Mật khẩu/API key SMTP"
  type        = string
  default     = ""
  sensitive   = true
}

variable "mail_from" {
  description = "Người gửi, vd. \"Góp Mầm <no-reply@gopmam.com>\""
  type        = string
  default     = ""
}

# --- Cổng thanh toán SePay (để trống merchant/secret = ẩn kênh SePay) ---
variable "sepay_env" {
  description = "\"sandbox\" hoặc \"production\" (production = tiền thật, ví demo tự tắt)"
  type        = string
  default     = "sandbox"

  validation {
    condition     = contains(["sandbox", "production"], var.sepay_env)
    error_message = "sepay_env phải là \"sandbox\" hoặc \"production\"."
  }
}

variable "sepay_merchant_id" {
  description = "Mã merchant SePay (my.sepay.vn → Cổng thanh toán)"
  type        = string
  default     = ""
}

variable "sepay_secret_key" {
  description = "Secret key merchant SePay (ký form thanh toán, gọi API tra cứu đơn)"
  type        = string
  default     = ""
  sensitive   = true
}

variable "sepay_ipn_secret" {
  description = "Khóa trong header X-Secret-Key của IPN; để trống = dùng sepay_secret_key"
  type        = string
  default     = ""
  sensitive   = true
}

variable "web_min_count" {
  description = "Số task tối thiểu cho mỗi service sau ALB (frontend, backend); ≥2 để ALB thật sự chia tải và chịu được 1 AZ/task hỏng"
  type        = number
  default     = 2
  validation {
    condition     = var.web_min_count >= 1
    error_message = "web_min_count phải ≥ 1."
  }
}

variable "web_max_count" {
  description = "Số task tối đa khi tự co giãn (frontend, backend)"
  type        = number
  default     = 4
  validation {
    condition     = var.web_max_count >= var.web_min_count
    error_message = "web_max_count phải ≥ web_min_count."
  }
}

variable "autoscaling_cpu_target" {
  description = "Mức CPU trung bình (%) mà tự co giãn cố giữ"
  type        = number
  default     = 60
}

variable "autoscaling_requests_per_target" {
  description = "Số request/phút trên mỗi task mà tự co giãn cố giữ (chỉ số ALBRequestCountPerTarget)"
  type        = number
  default     = 1000
}

# --- Đăng nhập Google ---
variable "google_client_id" {
  description = "OAuth 2.0 Client ID (web) để đăng nhập Google; để trống thì ẩn nút Google"
  type        = string
  default     = ""
}

# --- Trợ lý AI hộp hỗ trợ ---
variable "chatbot_api_key" {
  description = "Gemini API key cho trợ lý hộp hỗ trợ; để trống thì chỉ dùng bộ hỏi đáp có sẵn"
  type        = string
  default     = ""
  sensitive   = true
}

variable "chatbot_model" {
  description = "Model Gemini của trợ lý hộp hỗ trợ"
  type        = string
  default     = "gemini-3.8-flash"
}

# --- Lớp biên: tường lửa, giới hạn yêu cầu, giám sát (waf.tf, security_groups.tf, monitoring.tf) ---
variable "waf_block" {
  description = "true = chặn; false = chỉ ghi nhận (dùng khi dò chặn nhầm)"
  type        = bool
  default     = true
}

variable "waf_rate_limit" {
  description = "Số yêu cầu tối đa mỗi IP trong 60 giây"
  type        = number
  default     = 2000
}

variable "waf_rate_limit_auth" {
  description = "Số yêu cầu tối đa mỗi IP trong 60 giây tới /api/v1/auth/"
  type        = number
  default     = 100
}

variable "waf_exempt_ips" {
  description = "IPv4 (dạng a.b.c.d/32) của máy đo tải, không bị giới hạn tần suất. Chỉ đặt trong lúc đo rồi để trống"
  type        = list(string)
  default     = []
}

variable "alb_extra_cidrs" {
  description = "CIDR được vào thẳng ALB ngoài Cloudflare; chỉ dùng tạm khi kiểm thử trước lúc sửa DNS (vd. [\"203.0.113.5/32\"])"
  type        = list(string)
  default     = []
}

variable "alarm_email" {
  description = "Email nhận cảnh báo CloudWatch; để trống thì cảnh báo chỉ hiện trên CloudWatch"
  type        = string
  default     = ""
}
