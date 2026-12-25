# Giám sát bằng CloudWatch: một bảng điều khiển và các cảnh báo (gửi email khi đặt alarm_email).
locals {
  alb_dim = aws_lb.main.arn_suffix

  # Cảnh báo theo một chỉ số. missing: "notBreaching" = không có số liệu là bình thường (không có lỗi thì không có điểm đo).
  alarms = {
    alb-5xx = {
      description = "ALB không chuyển được yêu cầu tới dịch vụ (502/503/504)"
      namespace   = "AWS/ApplicationELB", metric = "HTTPCode_ELB_5XX_Count", stat = "Sum"
      dimensions  = { LoadBalancer = local.alb_dim }
      threshold   = 10, periods = 1, missing = "notBreaching"
    }
    backend-5xx = {
      description = "Backend trả lỗi 5xx nhiều"
      namespace   = "AWS/ApplicationELB", metric = "HTTPCode_Target_5XX_Count", stat = "Sum"
      dimensions  = { LoadBalancer = local.alb_dim, TargetGroup = aws_lb_target_group.backend.arn_suffix }
      threshold   = 10, periods = 1, missing = "notBreaching"
    }
    backend-slow = {
      description = "API chậm: p95 trên 2 giây"
      namespace   = "AWS/ApplicationELB", metric = "TargetResponseTime", stat = "p95"
      dimensions  = { LoadBalancer = local.alb_dim, TargetGroup = aws_lb_target_group.backend.arn_suffix }
      threshold   = 2, periods = 2, missing = "notBreaching"
    }
    backend-unhealthy = {
      description = "Có task backend không qua kiểm tra sức khỏe"
      namespace   = "AWS/ApplicationELB", metric = "UnHealthyHostCount", stat = "Minimum"
      dimensions  = { LoadBalancer = local.alb_dim, TargetGroup = aws_lb_target_group.backend.arn_suffix }
      threshold   = 0, periods = 1, missing = "notBreaching"
    }
    frontend-unhealthy = {
      description = "Có task frontend không qua kiểm tra sức khỏe"
      namespace   = "AWS/ApplicationELB", metric = "UnHealthyHostCount", stat = "Minimum"
      dimensions  = { LoadBalancer = local.alb_dim, TargetGroup = aws_lb_target_group.frontend.arn_suffix }
      threshold   = 0, periods = 1, missing = "notBreaching"
    }
    db-cpu = {
      description = "CPU của MySQL trên 80%"
      namespace   = "AWS/RDS", metric = "CPUUtilization", stat = "Average"
      dimensions  = { DBInstanceIdentifier = aws_db_instance.mysql.identifier }
      threshold   = 80, periods = 2, missing = "notBreaching"
    }
    waf-blocked = {
      description = "Tường lửa chặn nhiều yêu cầu: có thể đang bị tấn công hoặc chặn nhầm"
      namespace   = "AWS/WAFV2", metric = "BlockedRequests", stat = "Sum"
      dimensions  = { WebACL = aws_wafv2_web_acl.main.name, Region = var.aws_region, Rule = "ALL" }
      threshold   = 100, periods = 1, missing = "notBreaching"
    }
  }

  waf_rule_names = concat(keys(local.waf_rate_rules), keys(local.waf_managed_groups), ["BodyInjection", "AdminBlockedIps"])

  # Biểu đồ của bảng điều khiển, xếp 2 cột theo thứ tự khai báo.
  dashboard_widgets = [
    {
      title = "Yêu cầu mỗi phút", stat = "Sum"
      metrics = [
        ["AWS/ApplicationELB", "RequestCount", "LoadBalancer", local.alb_dim, { label = "Tổng" }],
        ["AWS/ApplicationELB", "HTTPCode_Target_4XX_Count", "LoadBalancer", local.alb_dim, { label = "Lỗi 4xx" }],
        ["AWS/ApplicationELB", "HTTPCode_Target_5XX_Count", "LoadBalancer", local.alb_dim, { label = "Lỗi 5xx" }],
      ]
    },
    {
      title = "Thời gian phản hồi p95 (giây)", stat = "p95"
      metrics = [
        ["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", local.alb_dim, "TargetGroup", aws_lb_target_group.backend.arn_suffix, { label = "Backend" }],
        ["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", local.alb_dim, "TargetGroup", aws_lb_target_group.frontend.arn_suffix, { label = "Frontend" }],
      ]
    },
    {
      title = "Tường lửa chặn theo luật", stat = "Sum"
      metrics = [for rule in local.waf_rule_names :
      ["AWS/WAFV2", "BlockedRequests", "WebACL", aws_wafv2_web_acl.main.name, "Region", var.aws_region, "Rule", rule, { label = rule }]]
    },
    {
      title = "Tường lửa: cho qua và chặn", stat = "Sum"
      metrics = [
        ["AWS/WAFV2", "AllowedRequests", "WebACL", aws_wafv2_web_acl.main.name, "Region", var.aws_region, "Rule", "ALL", { label = "Cho qua" }],
        ["AWS/WAFV2", "BlockedRequests", "WebACL", aws_wafv2_web_acl.main.name, "Region", var.aws_region, "Rule", "ALL", { label = "Chặn" }],
      ]
    },
    {
      title = "CPU các dịch vụ (%)", stat = "Average"
      metrics = [for name in ["frontend", "backend", "ai", "redis"] :
      ["AWS/ECS", "CPUUtilization", "ClusterName", aws_ecs_cluster.main.name, "ServiceName", "${var.project_name}-${name}-svc", { label = name }]]
    },
    {
      title = "Số task khỏe (tự co giãn)", stat = "Minimum"
      metrics = [
        ["AWS/ApplicationELB", "HealthyHostCount", "LoadBalancer", local.alb_dim, "TargetGroup", aws_lb_target_group.backend.arn_suffix, { label = "Backend" }],
        ["AWS/ApplicationELB", "HealthyHostCount", "LoadBalancer", local.alb_dim, "TargetGroup", aws_lb_target_group.frontend.arn_suffix, { label = "Frontend" }],
      ]
    },
    {
      title = "MySQL: CPU (%) và số kết nối", stat = "Average"
      metrics = [
        ["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", aws_db_instance.mysql.identifier, { label = "CPU" }],
        ["AWS/RDS", "DatabaseConnections", "DBInstanceIdentifier", aws_db_instance.mysql.identifier, { label = "Kết nối" }],
      ]
    },
    {
      title = "Kết nối mới tới ALB", stat = "Sum"
      metrics = [
        ["AWS/ApplicationELB", "NewConnectionCount", "LoadBalancer", local.alb_dim, { label = "Mới" }],
        ["AWS/ApplicationELB", "ActiveConnectionCount", "LoadBalancer", local.alb_dim, { label = "Đang mở" }],
      ]
    },
  ]
}

resource "aws_sns_topic" "alarms" {
  name = "${var.project_name}-alarms"
}

# AWS gửi thư xác nhận tới địa chỉ này; phải bấm xác nhận thì mới nhận được cảnh báo.
resource "aws_sns_topic_subscription" "email" {
  count     = var.alarm_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

resource "aws_cloudwatch_metric_alarm" "main" {
  for_each            = local.alarms
  alarm_name          = "${var.project_name}-${each.key}"
  alarm_description   = each.value.description
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = startswith(each.value.stat, "p") ? null : each.value.stat
  extended_statistic  = startswith(each.value.stat, "p") ? each.value.stat : null
  comparison_operator = "GreaterThanThreshold"
  threshold           = each.value.threshold
  period              = 300
  evaluation_periods  = each.value.periods
  treat_missing_data  = each.value.missing
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = var.project_name
  dashboard_body = jsonencode({
    widgets = [for i, widget in local.dashboard_widgets : {
      type   = "metric"
      x      = (i % 2) * 12
      y      = floor(i / 2) * 6
      width  = 12
      height = 6
      properties = {
        title   = widget.title
        region  = var.aws_region
        view    = "timeSeries"
        stat    = widget.stat
        period  = 60
        metrics = widget.metrics
      }
    }]
  })
}
