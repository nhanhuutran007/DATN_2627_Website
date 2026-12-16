# Phân vùng mạng: mỗi dịch vụ một security group, chỉ nhận đúng cổng từ đúng dịch vụ gọi tới nó.
#   Cloudflare → ALB → frontend (3000), backend (4000)
#   frontend → backend (4000)
#   backend → AI (8000), Redis (6379), MySQL (3306)
# Chiều ra viết theo CIDR của VPC (không tham chiếu security group khác) để tránh phụ thuộc vòng; chiều vào mới là
# nơi quyết định ai gọi được ai.
locals {
  behind_cloudflare = var.domain_name != "" && var.enable_https

  # https://www.cloudflare.com/ips-v4 (đối chiếu 16/12/2026). ALB chỉ có IPv4.
  cloudflare_ipv4 = [
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18",
    "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17",
    "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  ]
  # Vào thẳng ALB sẽ bỏ qua Cloudflare và giả được X-Forwarded-For (backend tin trust_proxy_hops = 2), làm sai rate
  # limit và các luật rủi ro theo IP. Vì vậy chỉ Cloudflare được kết nối khi đã dùng tên miền riêng.
  alb_ingress_cidrs = local.behind_cloudflare ? concat(local.cloudflare_ipv4, var.alb_extra_cidrs) : ["0.0.0.0/0"]
}

resource "aws_security_group" "alb_sg" {
  name        = "${var.project_name}-alb-sg"
  description = "HTTP/HTTPS into the ALB (Cloudflare only when a custom domain is used)"
  vpc_id      = aws_vpc.main.id

  dynamic "ingress" {
    for_each = [80, 443]
    content {
      from_port   = ingress.value
      to_port     = ingress.value
      protocol    = "tcp"
      cidr_blocks = local.alb_ingress_cidrs
    }
  }

  dynamic "egress" {
    for_each = [3000, 4000]
    content {
      from_port   = egress.value
      to_port     = egress.value
      protocol    = "tcp"
      cidr_blocks = [aws_vpc.main.cidr_block]
    }
  }

  tags = { Name = "${var.project_name}-alb-sg" }
}

resource "aws_security_group" "frontend_sg" {
  name        = "${var.project_name}-frontend-sg"
  description = "Frontend: only the ALB may connect"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 3000
    to_port         = 3000
    protocol        = "tcp"
    security_groups = [aws_security_group.alb_sg.id]
  }

  # SSR gọi backend
  egress {
    from_port   = 4000
    to_port     = 4000
    protocol    = "tcp"
    cidr_blocks = [aws_vpc.main.cidr_block]
  }

  # Kéo image từ ECR, ghi CloudWatch Logs
  egress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project_name}-frontend-sg" }
}

resource "aws_security_group" "backend_sg" {
  name        = "${var.project_name}-backend-sg"
  description = "Backend: only the ALB and the frontend may connect"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 4000
    to_port         = 4000
    protocol        = "tcp"
    security_groups = [aws_security_group.alb_sg.id, aws_security_group.frontend_sg.id]
  }

  # Ra Internet: SMTP, SePay, Google, Gemini, S3
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project_name}-backend-sg" }
}

# AI và Redis chỉ ra được cổng 443 (kéo image, ghi log): không gọi được MySQL hay dịch vụ khác trong VPC.
resource "aws_security_group" "ai_sg" {
  name        = "${var.project_name}-ai-sg"
  description = "AI service: only the backend may connect"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 8000
    to_port         = 8000
    protocol        = "tcp"
    security_groups = [aws_security_group.backend_sg.id]
  }

  egress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project_name}-ai-sg" }
}

resource "aws_security_group" "redis_sg" {
  name        = "${var.project_name}-redis-sg"
  description = "Redis: only the backend may connect"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.backend_sg.id]
  }

  egress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.project_name}-redis-sg" }
}

# Không có egress: cơ sở dữ liệu không tự mở kết nối ra ngoài.
resource "aws_security_group" "rds_sg" {
  name        = "${var.project_name}-rds-sg"
  description = "MySQL: only the backend may connect"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 3306
    to_port         = 3306
    protocol        = "tcp"
    security_groups = [aws_security_group.backend_sg.id]
  }

  tags = { Name = "${var.project_name}-rds-sg" }
}
