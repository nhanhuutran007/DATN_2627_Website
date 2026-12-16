# Tường lửa ứng dụng (AWS WAF) gắn vào ALB: bộ luật của AWS cho tấn công phổ biến + giới hạn yêu cầu theo IP.
# Phí theo giờ kể cả khi không có truy cập (khoảng 5 USD/tháng cho web ACL + 1 USD/tháng mỗi luật).
locals {
  # Không quét phần thân: IPN của SePay (đã xác thực bằng X-Secret-Key, có thể không gửi User-Agent) và file tải lên
  # (nhị phân, backend tự kiểm tra loại file). GET ảnh/video vẫn được quét vì mẫu này neo cuối chuỗi.
  waf_skip_paths = "^/api/v1/(payments/sepay/ipn|media/(images|videos)|admin/backup/restore)$"

  # Trường HTML của trình soạn thảo (backend lọc bằng sanitize-html) và mật khẩu (được chứa ký tự bất kỳ, backend băm
  # ngay) dễ giống mẫu XSS/SQLi: các luật quét thân chỉ ghi nhận ở những đường này, nơi khác vẫn chặn.
  waf_free_text_paths = "^/api/v1/(campaigns|posts|auth/(login|register|reset-password|change-password))(/|$)"

  waf_managed_groups = {
    AWSManagedRulesCommonRuleSet = {
      priority = 20
      # Câu chuyện dự án dài hơn 8 KB là bình thường; backend giới hạn kích thước.
      count_only = ["SizeRestrictions_BODY", "CrossSiteScripting_BODY"]
    }
    AWSManagedRulesKnownBadInputsRuleSet = { priority = 30, count_only = [] }
    AWSManagedRulesSQLiRuleSet = {
      priority   = 40
      count_only = ["SQLi_BODY", "SQLiExtendedPatterns_BODY"]
    }
  }

  # Nhãn do các luật "chỉ ghi nhận" ở trên gắn vào; luật BodyInjection chặn theo nhãn, trừ waf_free_text_paths.
  waf_body_labels = [
    "awswaf:managed:aws:core-rule-set:CrossSiteScripting_Body",
    "awswaf:managed:aws:sql-database:SQLi_Body",
    "awswaf:managed:aws:sql-database:SQLiExtendedPatterns_Body",
  ]

  # Đếm trên cửa sổ 60 giây. Đặt rộng vì cả phòng có thể chung một IP (wifi hội trường, CGNAT 4G); giới hạn chặt theo
  # từng chức năng nằm ở backend (@RateLimit).
  waf_rate_rules = {
    RateLimitAuth = { priority = 1, limit = var.waf_rate_limit_auth, path = "/api/v1/auth/" }
    RateLimitAll  = { priority = 2, limit = var.waf_rate_limit, path = "/" }
  }
}

# Máy đang đo tải (infra/scripts/load-test.mjs) không bị tính vào giới hạn tần suất; các luật chặn tấn công vẫn áp dụng.
resource "aws_wafv2_ip_set" "exempt" {
  name               = "${var.project_name}-rate-exempt"
  description        = "Load-test client excluded from rate limits, normally empty"
  scope              = "REGIONAL"
  ip_address_version = "IPV4"
  addresses          = var.waf_exempt_ips
}

# IP quản trị viên chặn từ trang Cảnh báo rủi ro. Backend cập nhật nội dung (bảng network_blocks là nguồn chuẩn), nên
# Terraform chỉ tạo danh sách rỗng và không ghi đè.
resource "aws_wafv2_ip_set" "blocked" {
  for_each           = { IPV4 = "v4", IPV6 = "v6" }
  name               = "${var.project_name}-blocked-${each.value}"
  description        = "Addresses blocked by an administrator, managed by the backend"
  scope              = "REGIONAL"
  ip_address_version = each.key
  addresses          = []

  lifecycle {
    ignore_changes = [addresses]
  }
}

resource "aws_wafv2_web_acl" "main" {
  name        = "${var.project_name}-waf"
  description = "Edge firewall for the public ALB"
  scope       = "REGIONAL"

  default_action {
    allow {}
  }

  custom_response_body {
    key          = "blocked"
    content_type = "APPLICATION_JSON"
    content = jsonencode({
      statusCode = 403
      error      = "Forbidden"
      message    = "Yêu cầu bị tường lửa của hệ thống chặn. Nếu bạn nghĩ đây là nhầm lẫn, hãy liên hệ ban quản trị."
    })
  }

  custom_response_body {
    key          = "too_many"
    content_type = "APPLICATION_JSON"
    content = jsonencode({
      statusCode = 429
      error      = "Too Many Requests"
      message    = "Too many requests, please try again later"
    })
  }

  # Chạy trước mọi luật khác. Trừ đường nhận IPN của SePay (đã xác thực bằng khóa bí mật) để lệnh chặn không bao giờ làm
  # mất thông báo thanh toán. Luôn chặn kể cả khi waf_block = false, vì đây là quyết định của quản trị viên.
  rule {
    name     = "AdminBlockedIps"
    priority = 0

    action {
      block {
        custom_response {
          response_code            = 403
          custom_response_body_key = "blocked"
        }
      }
    }

    statement {
      and_statement {
        statement {
          or_statement {
            dynamic "statement" {
              for_each = aws_wafv2_ip_set.blocked
              content {
                ip_set_reference_statement {
                  arn = statement.value.arn
                  dynamic "ip_set_forwarded_ip_config" {
                    for_each = local.behind_cloudflare ? [1] : []
                    content {
                      header_name       = "CF-Connecting-IP"
                      fallback_behavior = "NO_MATCH"
                      position          = "FIRST"
                    }
                  }
                }
              }
            }
          }
        }
        statement {
          not_statement {
            statement {
              byte_match_statement {
                search_string         = "/api/v1/payments/sepay/ipn"
                positional_constraint = "EXACTLY"
                field_to_match {
                  uri_path {}
                }
                text_transformation {
                  priority = 0
                  type     = "NONE"
                }
              }
            }
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "AdminBlockedIps"
      sampled_requests_enabled   = false
    }
  }

  dynamic "rule" {
    for_each = local.waf_rate_rules
    content {
      name     = rule.key
      priority = rule.value.priority

      action {
        dynamic "count" {
          for_each = var.waf_block ? [] : [1]
          content {}
        }
        dynamic "block" {
          for_each = var.waf_block ? [1] : []
          content {
            custom_response {
              response_code            = 429
              custom_response_body_key = "too_many"
            }
          }
        }
      }

      statement {
        rate_based_statement {
          limit                 = rule.value.limit
          evaluation_window_sec = 60
          # Sau Cloudflare, IP kết nối tới ALB là của Cloudflare nên phải đếm theo header IP thật. Header này không giả
          # được vì ALB chỉ nhận kết nối từ Cloudflare (security_groups.tf) và Cloudflare luôn ghi đè nó.
          aggregate_key_type = local.behind_cloudflare ? "FORWARDED_IP" : "IP"

          dynamic "forwarded_ip_config" {
            for_each = local.behind_cloudflare ? [1] : []
            content {
              header_name       = "CF-Connecting-IP"
              fallback_behavior = "NO_MATCH"
            }
          }

          scope_down_statement {
            and_statement {
              statement {
                byte_match_statement {
                  search_string         = rule.value.path
                  positional_constraint = "STARTS_WITH"
                  field_to_match {
                    uri_path {}
                  }
                  text_transformation {
                    priority = 0
                    type     = "NONE"
                  }
                }
              }
              statement {
                not_statement {
                  statement {
                    ip_set_reference_statement {
                      arn = aws_wafv2_ip_set.exempt.arn
                      dynamic "ip_set_forwarded_ip_config" {
                        for_each = local.behind_cloudflare ? [1] : []
                        content {
                          header_name       = "CF-Connecting-IP"
                          fallback_behavior = "NO_MATCH"
                          position          = "FIRST"
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }

      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = rule.key
        sampled_requests_enabled   = false
      }
    }
  }

  dynamic "rule" {
    for_each = local.waf_managed_groups
    content {
      name     = rule.key
      priority = rule.value.priority

      override_action {
        dynamic "count" {
          for_each = var.waf_block ? [] : [1]
          content {}
        }
        dynamic "none" {
          for_each = var.waf_block ? [1] : []
          content {}
        }
      }

      statement {
        managed_rule_group_statement {
          vendor_name = "AWS"
          name        = rule.key

          dynamic "rule_action_override" {
            for_each = rule.value.count_only
            content {
              name = rule_action_override.value
              action_to_use {
                count {}
              }
            }
          }

          scope_down_statement {
            not_statement {
              statement {
                regex_match_statement {
                  regex_string = local.waf_skip_paths
                  field_to_match {
                    uri_path {}
                  }
                  text_transformation {
                    priority = 0
                    type     = "NONE"
                  }
                }
              }
            }
          }
        }
      }

      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = rule.key
        sampled_requests_enabled   = false
      }
    }
  }

  rule {
    name     = "BodyInjection"
    priority = 50

    action {
      dynamic "count" {
        for_each = var.waf_block ? [] : [1]
        content {}
      }
      dynamic "block" {
        for_each = var.waf_block ? [1] : []
        content {
          custom_response {
            response_code            = 403
            custom_response_body_key = "blocked"
          }
        }
      }
    }

    statement {
      and_statement {
        statement {
          or_statement {
            dynamic "statement" {
              for_each = local.waf_body_labels
              content {
                label_match_statement {
                  scope = "LABEL"
                  key   = statement.value
                }
              }
            }
          }
        }
        statement {
          not_statement {
            statement {
              regex_match_statement {
                regex_string = local.waf_free_text_paths
                field_to_match {
                  uri_path {}
                }
                text_transformation {
                  priority = 0
                  type     = "NONE"
                }
              }
            }
          }
        }
      }
    }

    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "BodyInjection"
      sampled_requests_enabled   = false
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "${var.project_name}-waf"
    sampled_requests_enabled   = false
  }

  tags = { Name = "${var.project_name}-waf" }
}

resource "aws_wafv2_web_acl_association" "alb" {
  resource_arn = aws_lb.main.arn
  web_acl_arn  = aws_wafv2_web_acl.main.arn
}

# Tên phải bắt đầu bằng "aws-waf-logs-"
resource "aws_cloudwatch_log_group" "waf" {
  name              = "aws-waf-logs-${var.project_name}"
  retention_in_days = 7
}

# Chỉ giữ yêu cầu bị chặn hoặc bị ghi nhận. Không ghi token đăng nhập, khóa IPN và tham số URL (link đặt lại mật khẩu
# có token trên URL); nhật ký WAF không bao giờ chứa thân yêu cầu.
resource "aws_wafv2_web_acl_logging_configuration" "main" {
  resource_arn            = aws_wafv2_web_acl.main.arn
  log_destination_configs = [aws_cloudwatch_log_group.waf.arn]

  dynamic "redacted_fields" {
    for_each = ["authorization", "cookie", "x-secret-key", "x-signature", "x-step-up-token", "referer"]
    content {
      single_header {
        name = redacted_fields.value
      }
    }
  }
  redacted_fields {
    query_string {}
  }

  logging_filter {
    default_behavior = "DROP"
    filter {
      behavior    = "KEEP"
      requirement = "MEETS_ANY"
      condition {
        action_condition {
          action = "BLOCK"
        }
      }
      condition {
        action_condition {
          action = "COUNT"
        }
      }
    }
  }
}
