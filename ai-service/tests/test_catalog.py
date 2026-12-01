from app.services.catalog import kickstarter_categories


def test_platform_categories_map_to_kickstarter_groups() -> None:
    assert kickstarter_categories("Âm nhạc") == ("Music",)
    assert kickstarter_categories("Điện ảnh & truyền thông") == ("Film & Video", "Journalism")
    assert kickstarter_categories("Xuất bản & sách") == ("Publishing",)
    assert kickstarter_categories("Thiết kế & thời trang") == ("Design", "Fashion")
    assert kickstarter_categories("Ẩm thực") == ("Food",)
    assert kickstarter_categories("Nông nghiệp") == ("Food",)
    assert kickstarter_categories("Thủ công & làng nghề") == ("Crafts",)
    assert kickstarter_categories("Công nghệ") == ("Technology",)
    assert kickstarter_categories("Văn hóa nghệ thuật") == ("Art",)


def test_ambiguous_words_without_diacritics_do_not_match() -> None:
    # "sạch" ≠ "sách", "truyền thống" ≠ "truyền thông", "mùa" ≠ "múa".
    assert kickstarter_categories("Nước sạch & vệ sinh") == ()
    assert kickstarter_categories("Năng lượng sạch") == ()
    assert kickstarter_categories("Văn hóa truyền thống") == ()
    assert kickstarter_categories("Mùa vụ") == ()


def test_categories_without_kickstarter_counterpart() -> None:
    for name in ("Giáo dục", "Y tế", "Môi trường", "Trẻ em", "Cứu trợ thiên tai", None, ""):
        assert kickstarter_categories(name) == ()
