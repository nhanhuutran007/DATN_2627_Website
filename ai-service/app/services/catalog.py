"""Shared catalogs: category vocabulary and feature-list contracts.

These constants are the single source of truth for the online inference services and
mirror the training notebook (``notebooks/train_real_data_colab.ipynb``). The success
model's actual column order comes from ``models/success_features.json``.
"""

from __future__ import annotations

import unicodedata

CATEGORIES: list[str] = [
    "Môi trường",
    "Khởi nghiệp",
    "Giáo dục",
    "Y tế",
    "Văn hóa",
    "Công nghệ",
]

CATEGORY_IDS: dict[str, int] = {name: idx for idx, name in enumerate(CATEGORIES)}

SUCCESS_FEATURES: list[str] = [
    "category_id",
    "goal_amount",
    "duration_days",
    "profile_score",
    "content_length",
    "image_count",
    "has_video",
    "story_word_count",
    "owner_campaign_count",
    "owner_credential_approved",
    "has_budget_report",
    "early_views",
    "early_backers",
]

# Đầu vào của mô hình phát hiện gian lận: chỉ các đặc trưng nền tảng đo được thật.
# device_shared_accounts / ip_country_changes / profile_change_frequency vẫn có trong
# dataset và luật nghiệp vụ (dùng khi có dữ liệu) nhưng không đưa vào mô hình.
FRAUD_FEATURES: list[str] = [
    "contribution_count_1h",
    "failed_payment_count",
    "total_payment_count",
    "amount_z_score",
    "new_account_days",
]
# Lĩnh vực trên nền tảng do quản trị viên đặt tên tự do ("Văn hóa nghệ thuật", "Nông nghiệp"…),
# còn mô hình chỉ biết 6 nhóm ở trên. Dò theo từ khóa không dấu để đưa tên bất kỳ về nhóm chuẩn;
# giữ khớp với AI_CATEGORY_RULES trong backend/src/modules/ai/ai.service.ts.
_CATEGORY_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("Y tế", ("y te", "suc khoe", "benh")),
    ("Giáo dục", ("giao duc", "hoc bong", "truong hoc")),
    ("Công nghệ", ("cong nghe", "ky thuat so", "phan mem")),
    ("Văn hóa", ("van hoa", "nghe thuat", "am nhac", "dien anh", "truyen thong", "xuat ban")),
    (
        "Khởi nghiệp",
        (
            "khoi nghiep",
            "nong nghiep",
            "kinh doanh",
            "thu cong",
            "thuc pham",
            "am thuc",
            "thoi trang",
            "lang nghe",
            "du lich",
        ),
    ),
    ("Môi trường", ("moi truong", "nang luong", "dong vat")),
)


# 15 nhóm chính của Kickstarter — mô hình từ 2026.12 học thẳng theo nhóm này (đặc trưng
# ``ks_category_id`` = vị trí trong danh sách) thay vì gộp về 6 nhóm. Thứ tự thật lấy từ
# ``dataset.ks_categories`` trong success_metrics.json; danh sách dưới chỉ là mặc định.
KICKSTARTER_CATEGORIES: list[str] = [
    "Art",
    "Comics",
    "Crafts",
    "Dance",
    "Design",
    "Fashion",
    "Film & Video",
    "Food",
    "Games",
    "Journalism",
    "Music",
    "Photography",
    "Publishing",
    "Technology",
    "Theater",
]

# Lĩnh vực Góp Mầm → nhóm Kickstarter gần nhất (từ khóa không dấu, quy tắc đầu tiên khớp thắng).
# Lĩnh vực không khớp quy tắc nào lấy mọi nhóm Kickstarter thuộc nhóm chuẩn của nó (vd. "Giáo
# dục" → Publishing + Journalism); lĩnh vực cộng đồng (cứu trợ, trẻ em…) không có nhóm tương ứng
# nên lấy trung bình mọi nhóm. Tránh từ khóa mơ hồ khi bỏ dấu: "sach" (sách/sạch), "mua"
# (múa/mùa), "truyen thong" (truyền thông/truyền thống).
_KICKSTARTER_KEYWORDS: tuple[tuple[tuple[str, ...], tuple[str, ...]], ...] = (
    (("Music",), ("am nhac", "ca nhac")),
    (("Film & Video", "Journalism"), ("dien anh", "phim", "bao chi")),
    (("Publishing",), ("xuat ban", "van hoc")),
    (("Photography",), ("nhiep anh",)),
    (("Comics",), ("truyen tranh",)),
    (("Dance",), ("vu dao", "khieu vu")),
    (("Theater",), ("san khau", "bieu dien")),
    (("Games",), ("tro choi", "game")),
    (("Design", "Fashion"), ("thiet ke",)),
    (("Fashion",), ("thoi trang",)),
    (("Food",), ("am thuc", "thuc pham", "nong nghiep", "nong san")),
    (("Crafts",), ("thu cong", "lang nghe")),
    (("Technology",), ("cong nghe", "phan mem", "ky thuat so")),
    (("Art",), ("nghe thuat", "my thuat", "hoi hoa")),
)


def kickstarter_categories(name: str | None) -> tuple[str, ...]:
    """Nhóm Kickstarter cụ thể của một lĩnh vực Góp Mầm (rỗng nếu không có quy tắc nào khớp)."""
    if not name:
        return ()
    folded = fold_vietnamese(name)
    for groups, keywords in _KICKSTARTER_KEYWORDS:
        if any(keyword in folded for keyword in keywords):
            return groups
    return ()


def fold_vietnamese(value: str) -> str:
    """Lowercase, strip Vietnamese diacritics and collapse whitespace."""
    decomposed = unicodedata.normalize("NFD", value)
    stripped = "".join(char for char in decomposed if not unicodedata.combining(char))
    return " ".join(stripped.replace("đ", "d").replace("Đ", "D").lower().split())


def canonical_category(name: str | None) -> str | None:
    """Map a free-form platform category to one of ``CATEGORIES`` (``None`` if no match)."""
    if not name:
        return None
    if name in CATEGORY_IDS:
        return name
    folded = fold_vietnamese(name)
    for canonical, keywords in _CATEGORY_KEYWORDS:
        if any(keyword in folded for keyword in keywords):
            return canonical
    return None
