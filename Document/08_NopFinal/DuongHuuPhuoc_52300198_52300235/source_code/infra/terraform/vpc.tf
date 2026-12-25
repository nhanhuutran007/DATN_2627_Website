# Mạng ba tầng trên 2 vùng sẵn sàng:
#   công khai (10.0.101-102): bộ cân bằng tải và NAT Gateway, nơi duy nhất có địa chỉ IP công khai
#   ứng dụng  (10.0.11-12):   các task ECS, chỉ mở được kết nối ra ngoài qua NAT
#   dữ liệu   (10.0.1-2):     MySQL, không có đường ra Internet
data "aws_availability_zones" "available" {}

locals {
  vpc_cidr = "10.0.0.0/16"
  zones = {
    a = { az = data.aws_availability_zones.available.names[0], public = "10.0.101.0/24", app = "10.0.11.0/24", data = "10.0.1.0/24" }
    b = { az = data.aws_availability_zones.available.names[1], public = "10.0.102.0/24", app = "10.0.12.0/24", data = "10.0.2.0/24" }
  }
  public_subnet_ids = [for key in keys(local.zones) : aws_subnet.public[key].id]
  app_subnet_ids    = [for key in keys(local.zones) : aws_subnet.app[key].id]
  data_subnet_ids   = [for key in keys(local.zones) : aws_subnet.data[key].id]
}

resource "aws_vpc" "main" {
  cidr_block           = local.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name = "${var.project_name}-vpc"
  }
}

# --- Tầng công khai ---
resource "aws_internet_gateway" "igw" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-igw"
  }
}

resource "aws_subnet" "public" {
  for_each          = local.zones
  vpc_id            = aws_vpc.main.id
  cidr_block        = each.value.public
  availability_zone = each.value.az

  tags = {
    Name = "${var.project_name}-public-${each.key}"
  }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.igw.id
  }

  tags = {
    Name = "${var.project_name}-public-rt"
  }
}

resource "aws_route_table_association" "public" {
  for_each       = local.zones
  subnet_id      = aws_subnet.public[each.key].id
  route_table_id = aws_route_table.public.id
}

# --- Tầng ứng dụng ---
resource "aws_subnet" "app" {
  for_each          = local.zones
  vpc_id            = aws_vpc.main.id
  cidr_block        = each.value.app
  availability_zone = each.value.az

  tags = {
    Name = "${var.project_name}-app-${each.key}"
  }
}

# Một NAT Gateway cho cả hai vùng để giảm chi phí (khoảng 1,4 USD/ngày mỗi cái): vùng chứa NAT hỏng thì backend
# không gọi được SePay, email, Gemini cho tới khi vùng đó hồi phục; web và MySQL vẫn chạy.
resource "aws_eip" "nat" {
  domain = "vpc"

  tags = {
    Name = "${var.project_name}-nat"
  }
}

resource "aws_nat_gateway" "main" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public["a"].id
  depends_on    = [aws_internet_gateway.igw]

  tags = {
    Name = "${var.project_name}-nat"
  }
}

resource "aws_route_table" "app" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.main.id
  }

  tags = {
    Name = "${var.project_name}-app-rt"
  }
}

resource "aws_route_table_association" "app" {
  for_each       = local.zones
  subnet_id      = aws_subnet.app[each.key].id
  route_table_id = aws_route_table.app.id
}

# S3 (ảnh người dùng, các lớp image của ECR) đi thẳng trong mạng AWS: miễn phí, không tính dung lượng qua NAT.
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.app.id]

  tags = {
    Name = "${var.project_name}-s3"
  }
}

# --- Tầng dữ liệu ---
resource "aws_subnet" "data" {
  for_each          = local.zones
  vpc_id            = aws_vpc.main.id
  cidr_block        = each.value.data
  availability_zone = each.value.az

  tags = {
    Name = "${var.project_name}-data-${each.key}"
  }
}

# Chỉ có tuyến nội bộ của VPC: không có 0.0.0.0/0 nên không đi ra hay đi vào từ Internet được.
resource "aws_route_table" "data" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${var.project_name}-data-rt"
  }
}

resource "aws_route_table_association" "data" {
  for_each       = local.zones
  subnet_id      = aws_subnet.data[each.key].id
  route_table_id = aws_route_table.data.id
}

# Lớp lọc thứ hai ở mức subnet, độc lập với security group: chỉ tầng ứng dụng nói chuyện được với MySQL.
# Network ACL không nhớ trạng thái nên phải mở riêng chiều trả lời (cổng tạm 1024-65535).
resource "aws_network_acl" "data" {
  vpc_id     = aws_vpc.main.id
  subnet_ids = local.data_subnet_ids

  dynamic "ingress" {
    for_each = { for index, key in keys(local.zones) : key => 100 + index }
    content {
      rule_no    = ingress.value
      action     = "allow"
      protocol   = "tcp"
      cidr_block = local.zones[ingress.key].app
      from_port  = 3306
      to_port    = 3306
    }
  }

  dynamic "egress" {
    for_each = { for index, key in keys(local.zones) : key => 100 + index }
    content {
      rule_no    = egress.value
      action     = "allow"
      protocol   = "tcp"
      cidr_block = local.zones[egress.key].app
      from_port  = 1024
      to_port    = 65535
    }
  }

  tags = {
    Name = "${var.project_name}-data-acl"
  }
}

# Hai subnet công khai ban đầu trở thành tầng dữ liệu để không phải di chuyển RDS.
moved {
  from = aws_subnet.public_1
  to   = aws_subnet.data["a"]
}
moved {
  from = aws_subnet.public_2
  to   = aws_subnet.data["b"]
}
moved {
  from = aws_route_table_association.public_1
  to   = aws_route_table_association.data["a"]
}
moved {
  from = aws_route_table_association.public_2
  to   = aws_route_table_association.data["b"]
}
