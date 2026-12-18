"""Mô phỏng cam kết gian lận để kiểm thử bộ cảnh báo rủi ro (dữ liệu có nhãn do chính mình tạo).

Chưa có bộ dữ liệu gian lận gây quỹ nào có hành vi người ủng hộ (IP, tuổi tài khoản, thời điểm
cam kết), nên script này dựng các chiến dịch giả có nhãn biết trước:

- **Bình thường**: ủng hộ tự nhiên; ra mắt kéo người quen (nhiều tài khoản mới, dồn lúc đầu, có
  người nhà dùng chung mạng với chủ dự án); dự án sinh viên (nhiều người chung IP ký túc xá).
- **Gian lận**: vòng tài khoản clone; thổi phồng rồi bỏ không trả; chủ dự án tự cam kết bằng tài
  khoản phụ; và **clone né luật** (IP riêng, tài khoản trên 7 ngày tuổi, cam kết rải rác, trộn với
  người ủng hộ thật) để mọi tín hiệu đều dưới ngưỡng luật; **một laptop nhiều Gmail** (các tài
  khoản tạo sẵn từ lâu, không hoạt động, cùng IP + trình duyệt, không trùng IP chủ dự án phần lớn
  trường hợp).

Mục 1 so ba bộ luật: trước 14/12 (chung IP tới 1,0), 14/12 (chung IP đơn thuần tối đa 0,6; lên
Cao khi thêm đăng nhập luân phiên cùng thiết bị hoặc tài khoản tạo sẵn không hoạt động) và 18/12
(dấu hiệu yếu phải được củng cố bằng tiền: nhóm nghi vấn nắm phần lớn số tiền cam kết, không thì
hạ về 0,2; mẫu tài khoản mới tối đa 0,6). Kịch bản **clone góp tiền nhỏ** (thổi số người ủng hộ
hơn là thổi tiền) chỉ thêm sau khi đã chọn ngưỡng 18/12, để đo cái giá của việc dựa vào tiền.

Mỗi chiến dịch được tính đặc trưng giống backend (``pledge-integrity.service.ts`` cho cấp chiến
dịch, ``pledge-transactions.ts`` cho từng cam kết) rồi chấm bằng đúng ``FraudDetectorService``
đang chạy (luật + mô hình giao dịch). Phần sau thử một mô hình học trên đặc trưng cấp chiến dịch
của dữ liệu mô phỏng, **không có clone né luật lúc huấn luyện**, để xem mô hình có bắt được kiểu
gian lận chưa từng thấy hay không.

Kết quả chỉ là phép kiểm thử dưới các giả định của nhóm, không phải bằng chứng hiệu quả ngoài
thực tế. Ghi ``models/pledge_simulation_metrics.json``. Chạy từ ``ai-service``::

    ..\\scripts\\python-ai.cmd -X utf8 -W ignore scripts/simulate_pledge_fraud.py
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from collections import Counter, defaultdict
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import app.services.fraud_detector as fraud_module  # noqa: E402
from app.services.fraud_detector import (  # noqa: E402
    HIGH_MIN_SCORE,
    MEDIUM_MIN_SCORE,
    FraudDetectorService,
)

HOUR = 1.0
DAY = 24.0
NEW_ACCOUNT_DAYS = 7  # như pledge-integrity.service.ts
MIN_BACKERS = 5
CAMPAIGN_DAYS = 30
# IP nhà mạng di động dùng chung (CGNAT): người lạ có thể trùng IP với nhau.
CGNAT_POOL = 1500
CGNAT_SHARE = 0.3
TARGET_FPR = 0.05
DORMANT_MAX_ACTIVE_DAYS = 1  # như pledge-integrity.service.ts
# Chuỗi trình duyệt đã rút gọn (Chrome UA reduction) nên nhiều máy khác nhau trùng chuỗi: phân phối
# lệch, vài chuỗi phổ biến chiếm phần lớn — ký túc xá vẫn có thể trùng IP + trình duyệt.
UA_SHARE = np.array([0.30, 0.18, 0.12, 0.09, 0.07, 0.06, 0.05, 0.04, 0.03, 0.03, 0.02, 0.01])
UA_SHARE = UA_SHARE / UA_SHARE.sum()

NORMAL = ("organic", "friends_launch", "campus")
# Bình thường nhưng khác giả định lúc huấn luyện: chỉ dùng để kiểm tra báo nhầm.
NORMAL_UNSEEN = ("young_platform",)
FRAUD_SEEN = ("clone_ring", "inflate_abandon", "self_pledge")
FRAUD_EVASIVE = ("evasive_clone", "laptop_aged", "clone_small")
SCENARIO_LABELS = {
    "organic": "Ủng hộ tự nhiên",
    "friends_launch": "Ra mắt kéo người quen",
    "campus": "Dự án sinh viên (chung IP ký túc xá)",
    "clone_ring": "Vòng tài khoản clone",
    "inflate_abandon": "Thổi phồng rồi bỏ không trả",
    "self_pledge": "Chủ dự án tự cam kết bằng tài khoản phụ",
    "evasive_clone": "Clone né luật (chưa từng thấy lúc huấn luyện)",
    "laptop_aged": "Một laptop nhiều Gmail tạo sẵn (chưa thấy lúc huấn luyện)",
    "clone_small": "Clone góp tiền nhỏ (chưa thấy lúc huấn luyện / chỉnh luật)",
    "young_platform": "Bình thường trên nền tảng mới mở (chưa thấy lúc huấn luyện)",
}
# Bộ luật đem so: trước 14/12, 14/12, đang chạy (18/12).
RULESETS = ("v1213", "v1214", "current")


@dataclass
class Backer:
    uid: str
    created: float  # giờ
    first_at: float  # giờ cam kết đầu tiên cho chiến dịch
    amount: float
    ips: set[str]
    other_campaigns: int  # số chiến dịch KHÁC đã ủng hộ
    history: list[tuple[float, float]] = field(default_factory=list)  # (giờ, số tiền) trước đó
    bank: str | None = None
    unpaid: bool = False
    ua: str = ""
    # Số ngày có hoạt động trước khi cam kết (không tính ngày đăng ký).
    active_days: int = 0
    # Lượt đăng nhập lúc cam kết: (giờ, IP), cùng trình duyệt `ua`.
    sessions: list[tuple[float, str]] = field(default_factory=list)


@dataclass
class Campaign:
    cid: str
    scenario: str
    fraud: int
    owner_ips: set[str]
    owner_bank: str
    owner_age_days: float
    goal: float
    backers: list[Backer]
    scan_at: float
    payment_requested: bool


class Simulator:
    def __init__(self, seed: int) -> None:
        self.rng = np.random.default_rng(seed)
        self.next_id = 0

    def uid(self, prefix: str) -> str:
        self.next_id += 1
        return f"{prefix}{self.next_id}"

    # --- người ủng hộ -------------------------------------------------------------------------
    def regular(self, at: float, *, fresh: bool = False) -> Backer:
        """Người ủng hộ thật: tài khoản cũ, có lịch sử, IP nhà riêng (đôi khi IP nhà mạng chung)."""
        r = self.rng
        age_days = r.uniform(0.05, 5) if fresh else float(np.exp(r.normal(math.log(200), 1.0)))
        uid = self.uid("u")
        previous = 0 if fresh else int(r.geometric(0.35) - 1)
        typical = float(np.exp(r.normal(math.log(200_000), 0.7)))
        if r.random() < 0.05:  # nhà tài trợ / người ủng hộ lớn
            typical *= float(r.uniform(5, 30))
        history = sorted(
            (at - r.uniform(1, max(2.0, age_days * DAY)), typical * float(np.exp(r.normal(0, 0.4))))
            for _ in range(previous)
        )
        ips = {f"home-{uid}"}
        if r.random() < CGNAT_SHARE:
            ips.add(f"cgnat-{r.integers(CGNAT_POOL)}")
        if fresh:
            active_days = 0
        elif r.random() < 0.25:  # đăng ký từ lâu nhưng hiếm khi vào (người thật cũng có kiểu này)
            active_days = int(r.integers(0, 3))
        else:
            active_days = int(r.geometric(1 / max(2.0, min(age_days, 180) / 8)))
        return Backer(
            uid=uid,
            created=at - age_days * DAY,
            first_at=at,
            amount=round(typical * float(np.exp(r.normal(0, 0.4))), -3),
            ips=ips,
            other_campaigns=previous if previous < 3 else int(r.integers(2, previous + 1)),
            history=history,
            active_days=max(active_days, previous),
        )

    def browser(self) -> str:
        return f"ua-{self.rng.choice(len(UA_SHARE), p=UA_SHARE)}"

    def clone(
        self,
        at: float,
        owner_ips: set[str],
        *,
        share_owner_ip: bool,
        ip_pool: str,
        age_days: float,
        amount: float,
        ua: str = "",
    ) -> Backer:
        uid = self.uid("c")
        ips = {next(iter(owner_ips))} if share_owner_ip else {ip_pool}
        return Backer(
            uid=uid,
            created=at - age_days * DAY,
            first_at=at,
            amount=round(amount, -3),
            ips=ips,
            other_campaigns=0,
            ua=ua,
        )

    def organic_times(self, n: int, start: float) -> np.ndarray:
        # Ủng hộ dồn ở đầu và cuối chiến dịch, rải trong 30 ngày.
        r = self.rng
        early = r.exponential(2 * DAY, n)
        late = CAMPAIGN_DAYS * DAY - r.exponential(2 * DAY, n)
        mid = r.uniform(0, CAMPAIGN_DAYS * DAY, n)
        pick = r.choice(3, size=n, p=[0.4, 0.25, 0.35])
        return start + np.clip(np.choose(pick, [early, late, mid]), 0, CAMPAIGN_DAYS * DAY)

    # --- chiến dịch ---------------------------------------------------------------------------
    def campaign(self, scenario: str) -> Campaign:
        r = self.rng
        cid = self.uid("camp")
        start = 0.0
        owner_ips = {f"home-owner-{cid}"}
        fraud = int(scenario not in NORMAL + NORMAL_UNSEEN)
        # Chủ dự án gian lận cũng có thể dùng tài khoản lâu năm: cùng phân phối tuổi với người thật.
        owner_age = float(np.exp(r.normal(math.log(400), 0.8)))
        backers: list[Backer] = []

        if scenario == "organic":
            n = int(r.integers(6, 60))
            backers = [self.regular(t) for t in self.organic_times(n, start)]
            unpaid_rate = r.uniform(0.0, 0.25)
        elif scenario == "young_platform":
            # Nền tảng mới mở vài tháng: mọi tài khoản 3–90 ngày tuổi, ít lịch sử ủng hộ.
            n = int(r.integers(6, 60))
            backers = [self.regular(t) for t in self.organic_times(n, start)]
            for b in backers:
                age = float(r.uniform(3, 90))
                b.created = b.first_at - age * DAY
                b.other_campaigns = int(r.random() < 0.3)
                b.history = [(b.first_at - r.uniform(1, age) * DAY, b.amount)] * b.other_campaigns
                b.active_days = min(b.active_days, int(age))
            unpaid_rate = r.uniform(0.0, 0.25)
        elif scenario == "friends_launch":
            n_friends = int(r.integers(5, 15))
            for _ in range(n_friends):
                t = start + r.exponential(6 * HOUR)
                backers.append(self.regular(t, fresh=r.random() < 0.7))
            if r.random() < 0.4:  # người nhà dùng chung Wi-Fi với chủ dự án
                backers[0].ips.add(next(iter(owner_ips)))
            n_rest = int(r.integers(0, 20))
            backers += [self.regular(t) for t in self.organic_times(n_rest, start)]
            unpaid_rate = r.uniform(0.0, 0.3)
        elif scenario == "campus":
            dorm = f"dorm-{cid}"
            n_students = int(r.integers(3, 7))
            # 30%: cả nhóm cam kết cùng lúc ngay sau buổi giới thiệu dự án.
            together = r.random() < 0.3
            t_event = start + r.uniform(0, 3 * DAY)
            for _ in range(n_students):
                at = t_event + r.uniform(0, HOUR) if together else start + r.uniform(0, 3 * DAY)
                b = self.regular(at, fresh=r.random() < 0.3)
                b.ips.add(dorm)
                backers.append(b)
            backers += [self.regular(t) for t in self.organic_times(int(r.integers(3, 30)), start)]
            unpaid_rate = r.uniform(0.0, 0.3)
        elif scenario in ("clone_ring", "inflate_abandon"):
            k = int(r.integers(4, 13))
            goal_part = float(np.exp(r.normal(math.log(30_000_000), 0.6)))
            t0 = start + r.uniform(0, 10 * DAY)
            share = r.random() < 0.5
            pool = f"vpn-{cid}"
            operator = self.browser()  # một người điều khiển cả vòng clone
            for _ in range(k):
                backers.append(
                    self.clone(
                        t0 + r.uniform(0, 2 * HOUR),
                        owner_ips,
                        share_owner_ip=share and r.random() < 0.5,
                        ip_pool=pool if r.random() < 0.7 else f"ip-{self.uid('x')}",
                        age_days=r.uniform(0.01, 3),
                        amount=goal_part / k * r.uniform(0.6, 1.4),
                        ua=operator,
                    )
                )
            backers += [self.regular(t) for t in self.organic_times(int(r.integers(0, 8)), start)]
            unpaid_rate = r.uniform(0.0, 0.2)
        elif scenario == "self_pledge":
            k = int(r.integers(1, 3))
            t0 = start + r.uniform(20, 29) * DAY
            owner_browser = self.browser()
            for _ in range(k):
                backers.append(
                    self.clone(
                        t0 + r.uniform(0, 12 * HOUR),
                        owner_ips,
                        share_owner_ip=True,
                        ip_pool="",
                        age_days=r.uniform(1, 60),
                        amount=float(np.exp(r.normal(math.log(8e6), 0.5))),
                        ua=owner_browser,
                    )
                )
            backers += [self.regular(t) for t in self.organic_times(int(r.integers(5, 40)), start)]
            unpaid_rate = r.uniform(0.0, 0.25)
        elif scenario == "evasive_clone":
            # Mỗi clone một IP riêng, tuổi 8-40 ngày (quá mốc 7 ngày), rải trong 2-6 ngày, có lịch
            # sử ủng hộ nhỏ ở 0-1 chiến dịch khác, trộn với người ủng hộ thật.
            k = int(r.integers(5, 12))
            goal_part = float(np.exp(r.normal(math.log(8_000_000), 0.6)))
            t0 = start + r.uniform(0, 10 * DAY)
            spread = r.uniform(2, 6) * DAY
            for _ in range(k):
                b = self.clone(
                    t0 + r.uniform(0, spread),
                    owner_ips,
                    share_owner_ip=False,
                    ip_pool=f"mobile-{self.uid('m')}",
                    age_days=r.uniform(8, 40),
                    amount=goal_part / k * r.uniform(0.6, 1.4),
                )
                b.active_days = int(r.integers(2, 7))  # được "nuôi" vài ngày cho giống người thật
                if r.random() < 0.5:
                    b.other_campaigns = 1
                    b.history = [(b.first_at - r.uniform(1, 5) * DAY, 50_000.0)]
                backers.append(b)
            backers += [self.regular(t) for t in self.organic_times(int(r.integers(4, 15)), start)]
            unpaid_rate = r.uniform(0.0, 0.2)
        elif scenario == "laptop_aged":
            # Một người, một laptop, nhiều Gmail đăng ký từ 1-13 tháng trước và để đó; không đổi
            # IP / trình duyệt. 30% chính là chủ dự án (trùng IP chủ dự án), còn lại là người
            # quen giúp. 60% ngồi bấm một lượt (1-2 giờ), 40% rải mỗi ngày một tài khoản.
            k = int(r.integers(4, 11))
            laptop_ip = next(iter(owner_ips)) if r.random() < 0.3 else f"home-helper-{cid}"
            laptop_ua = self.browser()
            t0 = start + r.uniform(0, 20 * DAY)
            one_sitting = r.random() < 0.6
            for i in range(k):
                at = t0 + r.uniform(0, 2 * HOUR) if one_sitting else t0 + i * DAY + r.uniform(0, 3)
                b = self.clone(
                    at,
                    owner_ips,
                    share_owner_ip=False,
                    ip_pool=laptop_ip,
                    age_days=r.uniform(30, 400),
                    amount=float(np.exp(r.normal(math.log(300_000), 0.6))),
                    ua=laptop_ua,
                )
                b.active_days = int(r.integers(0, 2))
                backers.append(b)
            backers += [self.regular(t) for t in self.organic_times(int(r.integers(3, 25)), start)]
            unpaid_rate = r.uniform(0.0, 0.2)
        elif scenario == "clone_small":
            # Tài khoản mới, mỗi tài khoản một IP di động và một trình duyệt, góp số tiền cỡ người
            # thật, dồn trong 1 ngày, trộn với người ủng hộ thật: thổi số người hơn là thổi tiền.
            backers = [self.regular(t) for t in self.organic_times(int(r.integers(6, 60)), start)]
            k = int(r.integers(5, 12))
            t0 = start + r.uniform(0, 10 * DAY)
            for _ in range(k):
                backers.append(
                    self.clone(
                        t0 + r.uniform(0, DAY),
                        owner_ips,
                        share_owner_ip=False,
                        ip_pool=f"mobile-{self.uid('m')}",
                        age_days=r.uniform(0.01, 5),
                        amount=float(np.exp(r.normal(math.log(200_000), 0.5))),
                    )
                )
            unpaid_rate = r.uniform(0.0, 0.25)
        else:
            raise ValueError(scenario)

        for b in backers:
            if not b.ua:
                b.ua = self.browser()
            # Đăng nhập lúc cam kết, từ mỗi mạng người đó dùng (dè dặt: dễ trùng hơn thực tế).
            b.sessions = [(b.first_at - float(r.uniform(0, 0.5)), ip) for ip in sorted(b.ips)]
        payment_requested = bool(r.random() < 0.6)
        clones = [b for b in backers if b.uid.startswith("c")]
        for b in backers:
            b.unpaid = bool(payment_requested and r.random() < unpaid_rate)
        if payment_requested and scenario == "inflate_abandon":
            for b in clones:
                b.unpaid = bool(r.random() < 0.9)
        if scenario == "clone_ring" and clones and r.random() < 0.15:
            clones[0].bank = "owner-bank"  # clone khai trùng tài khoản nhận tiền của chủ dự án
        last = max(b.first_at for b in backers)
        scan_at = (start + CAMPAIGN_DAYS * DAY + 3 * DAY) if payment_requested else last + HOUR
        goal = sum(b.amount for b in backers) * r.uniform(0.8, 1.2)
        return Campaign(
            cid,
            scenario,
            fraud,
            owner_ips,
            "owner-bank",
            owner_age,
            goal,
            backers,
            scan_at,
            payment_requested,
        )


# --- đặc trưng giống backend -------------------------------------------------------------------
def densest_window(times: list[float], window: float) -> int:
    times = sorted(times)
    best, j = 0, 0
    for i, t in enumerate(times):
        while t - times[j] > window:
            j += 1
        best = max(best, i - j + 1)
    return best


def busiest_distinct_window(events: list[tuple[float, str]], window: float) -> int:
    """Như busiestDistinctWindow: số người khác nhau nhiều nhất trong một khung dài `window`."""
    events = sorted(events)
    inside: Counter = Counter()
    best, j = 0, 0
    for t, uid in events:
        inside[uid] += 1
        while t - events[j][0] > window:
            inside[events[j][1]] -= 1
            if inside[events[j][1]] == 0:
                del inside[events[j][1]]
            j += 1
        best = max(best, len(inside))
    return best


def is_dormant(b: Backer) -> bool:
    """Tạo trên 7 ngày, chưa ủng hộ dự án khác, trước khi cam kết hoạt động tối đa 1 ngày."""
    return (
        b.first_at - b.created >= NEW_ACCOUNT_DAYS * DAY
        and b.other_campaigns == 0
        and b.active_days <= DORMANT_MAX_ACTIVE_DAYS
    )


def device_and_dormant(c: Campaign) -> tuple[int, int, int]:
    """(nhóm chung IP lớn nhất, số TK luân phiên trên 1 thiết bị, số TK tạo sẵn chung IP)."""
    users_by_ip: dict[str, set[str]] = defaultdict(set)
    events: dict[tuple[str, str], list[tuple[float, str]]] = defaultdict(list)
    for b in c.backers:
        for ip in b.ips:
            users_by_ip[ip].add(b.uid)
        for t, ip in b.sessions:
            events[(ip, b.ua)].append((t, b.uid))
    dormant = {b.uid for b in c.backers if is_dormant(b)}
    max_group = max((len(group) for group in users_by_ip.values()), default=0)
    switch = max((busiest_distinct_window(e, HOUR) for e in events.values()), default=0)
    sleepers = max((len(group & dormant) for group in users_by_ip.values()), default=0)
    return max_group, switch, sleepers


def amount_shares(c: Campaign) -> dict[str, float]:
    """Tỷ trọng tiền của nhóm nghi vấn như backend: chung IP chủ dự án, nhóm chung IP, TK mới."""
    total = sum(b.amount for b in c.backers)
    if total <= 0:
        return {}
    users_by_ip: dict[str, list[Backer]] = defaultdict(list)
    for b in c.backers:
        for ip in b.ips:
            users_by_ip[ip].append(b)
    group = max(
        (sum(b.amount for b in g) for g in users_by_ip.values() if len(g) >= 3), default=0.0
    )
    owner = sum(b.amount for b in c.backers if b.ips & c.owner_ips)
    fresh = sum(
        b.amount for b in c.backers if 0 <= b.first_at - b.created < NEW_ACCOUNT_DAYS * DAY
    )
    return {
        "backers_shared_ip_owner_amount_share": round(owner / total, 4),
        "backers_shared_ip_group_amount_share": round(group / total, 4),
        "new_account_amount_share": round(fresh / total, 4),
    }


def ring_features(c: Campaign) -> dict[str, float]:
    """Đặc trưng ``ring_*`` riêng cho mô hình nhóm tài khoản ảo, như backend tính."""
    n = len(c.backers)
    if n == 0:
        return {}
    amounts = np.array([b.amount for b in c.backers], dtype=float)
    total = float(amounts.sum()) or 1.0
    others = np.array([b.other_campaigns for b in c.backers])
    times = [b.first_at for b in c.backers]
    median = float(np.median(amounts))
    return {
        "ring_one_other_ratio": round(float((others <= 1).mean()), 4),
        "ring_single_amount_share": round(float(amounts[others == 0].sum()) / total, 4),
        "ring_one_other_amount_share": round(float(amounts[others <= 1].sum()) / total, 4),
        "ring_burst_24h_ratio": round(densest_window(times, DAY) / n, 4),
        "ring_burst_7d_ratio": round(densest_window(times, 7 * DAY) / n, 4),
        "ring_top_amount_share": round(float(amounts.max()) / total, 4),
        "ring_log_mean_median_gap": round(
            math.log1p(float(amounts.mean())) - math.log1p(median), 4
        ),
    }


def integrity_features(c: Campaign, *, ruleset: str = "current") -> dict[str, float]:
    """Như PledgeIntegrityService.analyze, chỉ gồm đặc trưng mà bộ luật ``ruleset`` có."""
    n = len(c.backers)
    max_group, switch, sleepers = device_and_dormant(c)
    shared_owner = sum(1 for b in c.backers if b.ips & c.owner_ips)
    same_bank = sum(1 for b in c.backers if b.bank == c.owner_bank)
    fresh = sum(1 for b in c.backers if 0 <= b.first_at - b.created < NEW_ACCOUNT_DAYS * DAY)
    single = sum(1 for b in c.backers if b.other_campaigns == 0)
    burst = densest_window([b.first_at for b in c.backers], HOUR)
    features: dict[str, float] = {
        "integrity_backer_count": n,
        "backers_shared_ip_owner": shared_owner,
        "backers_shared_ip_max_group": max_group,
        "backers_same_bank_owner": same_bank,
    }
    if ruleset != "v1213":
        features["backers_device_switch_max"] = switch
        features["backers_shared_ip_dormant_max"] = sleepers
    if ruleset == "current":
        features.update(amount_shares(c))
        features.update(ring_features(c))
    if n:
        features["new_account_backer_ratio"] = round(fresh / n, 4)
        features["single_campaign_backer_ratio"] = round(single / n, 4)
        features["pledge_burst_ratio"] = round(burst / n, 4)
    if c.payment_requested:
        features["payment_requested_count"] = n
        features["unpaid_pledge_ratio"] = round(sum(b.unpaid for b in c.backers) / n, 4)
    else:
        features["payment_requested_count"] = 0
    # Đặc trưng cấp chiến dịch khác mà backend gửi (buildCampaignFraudFeatures).
    recent = Counter(b.uid for b in c.backers if c.scan_at - HOUR < b.first_at <= c.scan_at)
    features["contribution_count_1h"] = max(recent.values(), default=0)
    features["failed_payment_count"] = 0
    features["total_payment_count"] = n
    features["new_account_days"] = math.floor(c.owner_age_days)
    return features


def pledge_transactions(c: Campaign, log_stats: tuple[float, float]) -> list[tuple[str, dict]]:
    """Như buildPledgeTransactions: đặc trưng theo người ủng hộ tại thời điểm cam kết."""
    mean, std = log_stats
    rows = []
    for b in c.backers:
        previous = [amount for t, amount in b.history if t < b.first_at]
        recent = 1 + sum(1 for t, _ in b.history if b.first_at - HOUR < t < b.first_at)
        z = None
        if len(previous) >= 2 and np.std(previous) > 0:
            z = (b.amount - float(np.mean(previous))) / float(np.std(previous))
        elif std > 0:
            z = (math.log1p(b.amount) - mean) / std
        features = {
            "contribution_count_1h": recent,
            "failed_payment_count": 0,
            "total_payment_count": len(previous) + 1,
            "new_account_days": math.floor(max(0.0, b.first_at - b.created) / DAY),
        }
        if z is not None:
            features["amount_z_score"] = float(np.clip(z, -10, 10))
        rows.append((b.uid, features))
    return rows


def learning_features(c: Campaign) -> list[float]:
    """Đặc trưng cấp chiến dịch cho mô hình học thử: cùng dữ liệu thô backend đang có."""
    n = len(c.backers)
    ages = np.array([max(0.0, b.first_at - b.created) / DAY for b in c.backers])
    amounts = np.array([b.amount for b in c.backers])
    others = np.array([b.other_campaigns for b in c.backers])
    times = [b.first_at for b in c.backers]
    users_by_ip: dict[str, set[str]] = defaultdict(set)
    for b in c.backers:
        for ip in b.ips:
            users_by_ip[ip].add(b.uid)
    young = ages < 45
    _, switch, sleepers = device_and_dormant(c)
    return [
        n,
        sum(1 for b in c.backers if b.ips & c.owner_ips),
        max(len(g) for g in users_by_ip.values()),
        switch,
        sleepers,
        float((ages < NEW_ACCOUNT_DAYS).mean()),
        float(young.mean()),
        float(np.median(np.log1p(ages))),
        float((others == 0).mean()),
        float((others <= 1).mean()),
        densest_window(times, HOUR) / n,
        densest_window(times, DAY) / n,
        densest_window(times, 7 * DAY) / n,
        float(amounts.max() / amounts.sum()),
        float(amounts[young].sum() / amounts.sum()),
        float(sum(b.unpaid for b in c.backers) / n) if c.payment_requested else math.nan,
    ]


LEARNING_FEATURE_NAMES = [
    "backers",
    "shared_ip_owner",
    "max_ip_group",
    "device_switch_max",
    "shared_ip_dormant_max",
    "new7_ratio",
    "young45_ratio",
    "median_log_age",
    "single_ratio",
    "one_other_or_less_ratio",
    "burst_1h",
    "burst_24h",
    "burst_7d",
    "top_backer_share",
    "young_money_share",
    "unpaid_ratio",
]


def level_of(score: float) -> str:
    return "high" if score >= HIGH_MIN_SCORE else "medium" if score >= MEDIUM_MIN_SCORE else "low"


def _vector_key(vector: list[float]) -> tuple[float | None, ...]:
    return tuple(None if math.isnan(value) else value for value in vector)


def prime_percentiles(detector: FraudDetectorService, rows: list[dict[str, float]]) -> None:
    """Chấm mô hình giao dịch một lần cho mọi cam kết (gọi lẻ từng chiến dịch rất chậm).

    Kết quả y hệt chấm lẻ: chỉ thay ``_percentiles`` của đúng đối tượng này bằng bảng tra.
    """
    vectors = [detector._vector(row) for row in rows]
    original = detector._percentiles
    batch = original(vectors)
    if batch is None:
        return
    table = {_vector_key(v): p for v, p in zip(vectors, batch, strict=True)}

    def cached(items: list[list[float]]) -> list[float] | None:
        found = [table.get(_vector_key(v)) for v in items]
        if any(p is None for p in found):
            return original(items)
        return [float(p) for p in found if p is not None]

    detector._percentiles = cached  # type: ignore[method-assign]


@contextmanager
def ruleset_constants(name: str) -> Iterator[None]:
    """Tạm đặt hằng số luật như bộ luật ``name`` (đặc trưng thiếu thì luật tự giữ điểm cũ)."""
    saved = (fraud_module.SHARED_IP_ONLY_MAX, fraud_module.CLONE_PATTERN_MAX)
    if name != "current":
        fraud_module.CLONE_PATTERN_MAX = 0.8
    if name == "v1213":
        fraud_module.SHARED_IP_ONLY_MAX = 1.0
    try:
        yield
    finally:
        fraud_module.SHARED_IP_ONLY_MAX, fraud_module.CLONE_PATTERN_MAX = saved


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--per-scenario", type=int, default=600)
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args()

    detector = FraudDetectorService()
    # Phân phối log(1 + số tiền) của "toàn nền tảng" cho z-score khi người ủng hộ chưa có lịch sử.
    probe = Simulator(args.seed - 1)
    sample = [probe.regular(0.0).amount for _ in range(5000)]
    log_stats = (float(np.mean(np.log1p(sample))), float(np.std(np.log1p(sample))))

    def build(seed: int, scenarios: tuple[str, ...]) -> list[Campaign]:
        sim = Simulator(seed)
        return [sim.campaign(s) for s in scenarios for _ in range(args.per_scenario)]

    all_scenarios = NORMAL + FRAUD_SEEN + FRAUD_EVASIVE + NORMAL_UNSEEN
    test = build(args.seed + 1, all_scenarios)
    transactions = {c.cid: pledge_transactions(c, log_stats) for c in test}
    prime_percentiles(detector, [tx for rows in transactions.values() for _, tx in rows])

    # 1. Bộ chấm đang chạy (luật + mô hình giao dịch) với từng bộ luật, trên cùng tập kiểm tra.
    levels: dict[str, dict[str, Counter]] = {name: defaultdict(Counter) for name in RULESETS}
    reasons: dict[str, Counter] = defaultdict(Counter)
    model_lifted = Counter()
    scores = []
    for name in RULESETS:
        with ruleset_constants(name):
            for c in test:
                result = detector.score(
                    "CAMPAIGN",
                    c.cid,
                    integrity_features(c, ruleset=name),
                    transactions=transactions[c.cid],
                )
                level = level_of(result.risk_score)
                levels[name][c.scenario][level] += 1
                if name != "current":
                    continue
                if level != level_of(result.evidences.get("score_rule", 0.0)):
                    model_lifted[c.scenario] += 1
                for reason in result.reasons:
                    reasons[c.scenario][reason.group] += 1
                scores.append(result.risk_score)
    scores = np.array(scores)

    def rate(scenario: str, levels_: tuple[str, ...], name: str = "current") -> float:
        counts = levels[name][scenario]
        return sum(counts[lv] for lv in levels_) / sum(counts.values())

    print("\n1) Bộ chấm đang chạy (luật + mô hình giao dịch), mỗi kịch bản", args.per_scenario)
    print(
        f"{'Kịch bản':58s} {'<14/12 ≥V':>10s} {'14/12 ≥V':>9s} {'14/12 Cao':>10s}"
        f" {'Mới ≥V':>7s} {'Mới Cao':>8s} {'AI đổi mức':>11s}"
    )
    system_report = {}
    for s in all_scenarios:
        medium_up, high = rate(s, ("medium", "high")), rate(s, ("high",))
        lifted = model_lifted[s] / args.per_scenario
        print(
            f"{SCENARIO_LABELS[s]:58s} {rate(s, ('medium', 'high'), 'v1213'):10.1%}"
            f" {rate(s, ('medium', 'high'), 'v1214'):9.1%} {rate(s, ('high',), 'v1214'):10.1%}"
            f" {medium_up:7.1%} {high:8.1%} {lifted:11.1%}"
        )
        system_report[s] = {
            "label": SCENARIO_LABELS[s],
            "fraud": s not in NORMAL + NORMAL_UNSEEN,
            "before_medium_or_high": round(rate(s, ("medium", "high"), "v1213"), 4),
            "before_high": round(rate(s, ("high",), "v1213"), 4),
            "rules_1214_medium_or_high": round(rate(s, ("medium", "high"), "v1214"), 4),
            "rules_1214_high": round(rate(s, ("high",), "v1214"), 4),
            "medium_or_high": round(medium_up, 4),
            "high": round(high, 4),
            "model_changed_level": round(lifted, 4),
            "top_reasons": dict(reasons[s].most_common(4)),
        }
    normal_rates = {
        name: round(
            float(np.mean([rate(s, ("medium", "high"), name) for s in NORMAL])), 4
        )
        for name in RULESETS
    }
    print(
        "Báo nhầm ≥Vừa trên chiến dịch bình thường: "
        + ", ".join(f"{name} {value:.1%}" for name, value in normal_rates.items())
    )

    # 2. Mô hình học trên dữ liệu mô phỏng, KHÔNG có clone né luật lúc huấn luyện.
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.metrics import roc_auc_score

    train = build(args.seed + 2, NORMAL + FRAUD_SEEN)
    valid = build(args.seed + 3, NORMAL + FRAUD_SEEN)
    matrix = lambda cs: np.array([learning_features(c) for c in cs])  # noqa: E731
    labels = lambda cs: np.array([c.fraud for c in cs])  # noqa: E731
    model = HistGradientBoostingClassifier(
        max_iter=200,
        learning_rate=0.05,
        max_leaf_nodes=15,
        min_samples_leaf=40,
        random_state=args.seed,
    )
    model.fit(matrix(train), labels(train))
    valid_scores = model.predict_proba(matrix(valid))[:, 1]
    test_scores = model.predict_proba(matrix(test))[:, 1]
    test_names = np.array([c.scenario for c in test])
    normal_test = np.isin(test_names, NORMAL)
    # Ngưỡng chọn trên tập valid: báo nhầm TARGET_FPR chiến dịch bình thường.
    system_fpr = float((scores[normal_test] >= MEDIUM_MIN_SCORE).mean())
    valid_normal = np.isin(np.array([c.scenario for c in valid]), NORMAL)
    threshold = float(np.quantile(valid_scores[valid_normal], 1 - TARGET_FPR))
    flagged = test_scores >= threshold

    print("\n2) Mô hình học trên dữ liệu mô phỏng (không thấy 'clone né luật' lúc huấn luyện),")
    print(
        f"   ngưỡng chọn trên valid để báo nhầm {TARGET_FPR:.0%} chiến dịch bình thường "
        f"(bộ chấm đang chạy: {system_fpr:.1%})"
    )
    print(f"{'Kịch bản':48s} {'Đang chạy':>10s} {'Mô hình học':>12s}")
    learned_report = {}
    for s in all_scenarios:
        mask = test_names == s
        learned = float(flagged[mask].mean())
        print(f"{SCENARIO_LABELS[s]:48s} {rate(s, ('medium', 'high')):10.1%} {learned:12.1%}")
        learned_report[s] = round(learned, 4)
    evasive = np.isin(test_names, (*NORMAL, "evasive_clone"))
    y_ev = (test_names[evasive] == "evasive_clone").astype(int)
    auc_learned = float(roc_auc_score(y_ev, test_scores[evasive]))
    auc_system = float(roc_auc_score(y_ev, scores[evasive]))
    print(
        f"ROC-AUC tách 'clone né luật' khỏi chiến dịch bình thường: đang chạy {auc_system:.3f}, "
        f"mô hình học {auc_learned:.3f}"
    )

    from sklearn.inspection import permutation_importance

    importance = permutation_importance(
        model, matrix(valid), labels(valid), scoring="roc_auc", n_repeats=3, random_state=args.seed
    )
    ranked = sorted(
        zip(LEARNING_FEATURE_NAMES, importance.importances_mean, strict=True),
        key=lambda item: -item[1],
    )
    print(
        "Đặc trưng mô hình học dựa vào nhiều nhất:",
        ", ".join(f"{name} {value:.3f}" for name, value in ranked[:6]),
    )

    out = ROOT / "models" / "pledge_simulation_metrics.json"
    out.write_text(
        json.dumps(
            {
                "generated_at": datetime.now(UTC).replace(microsecond=0).isoformat(),
                "note": (
                    "Dữ liệu mô phỏng theo giả định của nhóm; là phép kiểm thử, không phải bằng "
                    "chứng hiệu quả ngoài thực tế. Mô hình học ở mục 2 không được đưa vào hệ thống."
                ),
                "per_scenario": args.per_scenario,
                "seed": args.seed,
                "system": system_report,
                "normal_false_alarm_rate_medium": round(system_fpr, 4),
                "normal_false_alarm_rate_medium_by_ruleset": normal_rates,
                "rulesets": {
                    "v1213": "trước 14/12: chung IP tới 1,0",
                    "v1214": "14/12: chung IP tối đa 0,6 + luật thiết bị / tài khoản tạo sẵn",
                    "current": (
                        "18/12: dấu hiệu yếu cần nhóm nghi vấn nắm phần lớn số tiền cam kết "
                        "(không thì 0,2), mẫu tài khoản mới tối đa 0,6"
                    ),
                },
                "learned_model": {
                    "trained_on": list(NORMAL + FRAUD_SEEN),
                    "threshold_false_alarm_rate_on_valid": TARGET_FPR,
                    "medium_or_high_by_scenario": learned_report,
                    "evasive_vs_normal_roc_auc": {
                        "system": round(auc_system, 4),
                        "learned": round(auc_learned, 4),
                    },
                    "top_features": {name: round(float(value), 4) for name, value in ranked[:8]},
                },
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\nĐã ghi {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
