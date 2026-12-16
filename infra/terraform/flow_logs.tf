# VPC Flow Logs: mọi kết nối trong VPC, kể cả bị từ chối. Backend (module network-security) đọc phần bị từ chối để nhận ra
# quét cổng và kết nối trái phép giữa các tầng.
resource "aws_cloudwatch_log_group" "flow" {
  name              = "/vpc/${var.project_name}-flow"
  retention_in_days = 7
}

data "aws_iam_policy_document" "flow_logs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["vpc-flow-logs.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "flow_logs" {
  name               = "${var.project_name}-flow-logs-role"
  assume_role_policy = data.aws_iam_policy_document.flow_logs_assume.json
}

data "aws_iam_policy_document" "flow_logs_write" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams", "logs:DescribeLogGroups"]
    resources = [aws_cloudwatch_log_group.flow.arn, "${aws_cloudwatch_log_group.flow.arn}:*"]
  }
}

resource "aws_iam_role_policy" "flow_logs_write" {
  name   = "${var.project_name}-flow-logs-write"
  role   = aws_iam_role.flow_logs.id
  policy = data.aws_iam_policy_document.flow_logs_write.json
}

resource "aws_flow_log" "vpc" {
  vpc_id                   = aws_vpc.main.id
  traffic_type             = "ALL"
  iam_role_arn             = aws_iam_role.flow_logs.arn
  log_destination          = aws_cloudwatch_log_group.flow.arn
  max_aggregation_interval = 60
  # Thứ tự trường phải khớp FLOW_PATTERN trong backend/src/integrations/network/network-telemetry.gateway.ts
  log_format = "$${start} $${srcaddr} $${dstaddr} $${dstport} $${protocol} $${tcp-flags} $${action} $${packets} $${bytes}"

  tags = { Name = "${var.project_name}-flow" }
}

# Backend chỉ được đọc hai nhật ký và sửa đúng hai danh sách IP bị chặn (waf.tf), không sửa được luật tường lửa.
data "aws_iam_policy_document" "backend_network_security" {
  statement {
    actions   = ["logs:FilterLogEvents"]
    resources = ["${aws_cloudwatch_log_group.flow.arn}:*", "${aws_cloudwatch_log_group.waf.arn}:*"]
  }
  statement {
    actions   = ["wafv2:GetIPSet", "wafv2:UpdateIPSet"]
    resources = [for set in aws_wafv2_ip_set.blocked : set.arn]
  }
}

resource "aws_iam_role_policy" "backend_network_security" {
  name   = "${var.project_name}-backend-network-security"
  role   = aws_iam_role.backend_task_role.id
  policy = data.aws_iam_policy_document.backend_network_security.json
}
