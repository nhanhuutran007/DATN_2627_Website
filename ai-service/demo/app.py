"""Góp Mầm — demo dự đoán khả năng thành công (Streamlit)."""

import os
from datetime import date, timedelta
from pathlib import Path

import altair as alt
import gopmam_predict as gp
import pandas as pd
import streamlit as st

# Thư mục mô hình: biến môi trường GOPMAM_MODELS_DIR, nếu không thì thư mục "models" cạnh thư mục
# chứa file này — trên máy là ai-service/models/ (đúng bản web đang chạy), trên Colab là
# /content/models (app.py nằm ở /content/gopmam_demo/).
MODELS_DIR = Path(
    os.environ.get("GOPMAM_MODELS_DIR") or Path(__file__).resolve().parent.parent / "models"
)
UP, DOWN, BASE = "#2e7d32", "#c62828", "#9e9e9e"
VND_AXIS = (
    "datum.value >= 1e9 ? format(datum.value / 1e9, '~g') + ' tỷ' : "
    "format(datum.value / 1e6, '~g') + ' tr'"
)

st.set_page_config(page_title="Góp Mầm — Dự đoán thành công", page_icon="🌱", layout="wide")


@st.cache_resource
def load_model(folder: str) -> gp.SuccessModel:
    return gp.SuccessModel(folder)


try:
    model = load_model(str(MODELS_DIR))
except Exception as error:  # noqa: BLE001
    st.error(f"Không nạp được mô hình trong {MODELS_DIR}: {error}")
    st.stop()

metrics = model.metrics
chosen = metrics.get("chosen") or {}

# --- Thanh bên: thông tin mô hình ---------------------------------------------------------------
with st.sidebar:
    st.header("Mô hình")
    st.markdown(f"**Phiên bản:** `{model.version}`")
    if model.notebook_updated:
        st.markdown(f"**Notebook cập nhật:** {model.notebook_updated}")
    st.markdown(f"**Thuật toán:** {metrics.get('best_model', '?')}")
    st.markdown("**Đặc trưng:** " + ", ".join(f"`{f}`" for f in model.features))
    if chosen:
        c1, c2 = st.columns(2)
        c1.metric("ROC-AUC", f"{chosen.get('roc_auc', 0):.3f}")
        c2.metric("Brier", f"{chosen.get('brier', 0):.3f}")
        if "ece" in chosen:
            st.metric("Sai lệch hiệu chuẩn (ECE)", f"{chosen['ece']:.3f}")
    dataset = metrics.get("dataset") or {}
    if dataset:
        st.caption(
            f"Dữ liệu: {dataset.get('rows', 0):,} dự án Kickstarter ({dataset.get('period', '')}), "
            f"tỷ lệ đạt mục tiêu {model.base_rate:.1%}."
        )
    st.info("Kết quả chỉ để tham khảo. Mọi quyết định xét duyệt do con người thực hiện.")

st.title("🌱 Dự đoán khả năng đạt mục tiêu gây quỹ")
tab_predict, tab_eval = st.tabs(["Dự đoán thử", "Đánh giá mô hình"])

# --- Tab 1: dự đoán thử -------------------------------------------------------------------------
with tab_predict:
    left, right = st.columns([1, 2], gap="large")
    with left:
        st.subheader("Thông tin chiến dịch")
        title = st.text_input("Tên chiến dịch", "Tủ sách thiếu nhi cho điểm trường Tả Van")
        category = st.selectbox(
            "Lĩnh vực", gp.PLATFORM_CATEGORIES, index=gp.PLATFORM_CATEGORIES.index("Giáo dục")
        )
        goal = st.number_input(
            "Mục tiêu (₫)", min_value=1_000_000, max_value=5_000_000_000,
            value=50_000_000, step=5_000_000, format="%d",
        )
        st.caption(f"= {goal:,.0f} ₫".replace(",", "."))
        duration = st.slider("Thời gian kêu gọi (ngày)", 7, 60, 30)
        start = st.date_input("Ngày bắt đầu gây quỹ", date.today() + timedelta(days=3))
        st.caption(f"Tên có {len(title.split())} từ · bắt đầu {gp.WEEKDAYS[start.weekday()]}, "
                   f"tháng {start.month}.")
        # Chỉ hiện khi mô hình có dùng (từ 2026.12-real.4, dữ liệu Kickstarter Web Robots).
        has_video = (
            st.checkbox("Có video giới thiệu", value=True)
            if "has_video" in model.features else False
        )
        owner_count = (
            st.number_input("Đây là dự án thứ mấy của chủ dự án", 1, 20, 1)
            if "owner_campaign_count" in model.features else 1
        )

    inputs = gp.campaign_inputs(
        category, goal, duration, title, start,
        has_video=has_video, owner_campaign_count=int(owner_count),
    )
    result = model.predict(inputs)
    probability = result["probability"]

    with right:
        st.subheader("Kết quả")
        m1, m2, m3 = st.columns(3)
        m1.metric(
            "Khả năng đạt mục tiêu", f"{probability:.1%}",
            f"{(probability - model.base_rate) * 100:+.1f} điểm so với mặt bằng",
        )
        m2.metric("Mặt bằng chung", f"{model.base_rate:.1%}")
        m3.metric("Đánh giá", gp.relative_level(probability, model.base_rate))
        if result["untrained_category"]:
            st.warning(
                "Dữ liệu huấn luyện không có lĩnh vực này nên ước lượng lấy trung bình trên các "
                "lĩnh vực mô hình đã học."
            )

        st.markdown("**Các yếu tố ảnh hưởng** (so với mức thường gặp, đơn vị: điểm phần trăm)")
        if result["factors"]:
            factors = pd.DataFrame(
                [{"Yếu tố": f["label"], "Điểm": round(f["impact"] * 100, 1),
                  "Chiều": "Giúp tăng" if f["impact"] > 0 else "Kéo giảm"}
                 for f in result["factors"]]
            )
            chart = (
                alt.Chart(factors)
                .mark_bar()
                .encode(
                    x=alt.X("Điểm:Q", title="điểm phần trăm"),
                    y=alt.Y("Yếu tố:N", sort=None, title=None,
                            axis=alt.Axis(labelLimit=220, labelFontSize=12)),
                    color=alt.Color("Chiều:N", scale=alt.Scale(
                        domain=["Giúp tăng", "Kéo giảm"], range=[UP, DOWN]), legend=None),
                    tooltip=["Yếu tố", "Điểm", "Chiều"],
                )
                .properties(height=40 * len(factors) + 20)
            )
            st.altair_chart(chart, width="stretch")
        else:
            st.caption("Không yếu tố nào lệch quá 0,5 điểm so với mức thường gặp.")

    st.divider()
    st.subheader("Nếu thay đổi thì sao?")
    w1, w2 = st.columns(2)

    goals = [g for g in (2e6, 5e6, 1e7, 2e7, 3e7, 5e7, 7.5e7, 1e8, 1.5e8, 2e8, 3e8, 5e8, 1e9)]
    goal_df = pd.DataFrame({"Mục tiêu (₫)": goals,
                            "Khả năng": model.curve(inputs, "goal_amount", goals)})
    with w1:
        st.markdown("**Theo mục tiêu gây quỹ** (các thông tin khác giữ nguyên)")
        x_goal = alt.X("Mục tiêu (₫):Q", scale=alt.Scale(type="log"),
                       axis=alt.Axis(labelExpr=VND_AXIS, values=goals))
        y_prob = alt.Y("Khả năng:Q", axis=alt.Axis(format="%"), scale=alt.Scale(domain=[0, 1]))
        line = alt.Chart(goal_df).mark_line(point=True).encode(
            x=x_goal, y=y_prob,
            tooltip=[alt.Tooltip("Mục tiêu (₫):Q", format=",.0f"),
                     alt.Tooltip("Khả năng:Q", format=".1%")],
        )
        current = alt.Chart(
            pd.DataFrame({"Mục tiêu (₫)": [goal], "Khả năng": [probability]})
        ).mark_point(size=160, filled=True, color=DOWN).encode(x=x_goal, y=y_prob)
        base = alt.Chart(pd.DataFrame({"Khả năng": [model.base_rate]})).mark_rule(
            strokeDash=[4, 4], color=BASE).encode(y=y_prob)
        st.altair_chart(line + current + base, width="stretch")

    days = list(range(7, 61))
    day_df = pd.DataFrame({"Số ngày": days, "Khả năng": model.curve(inputs, "duration_days", days)})
    with w2:
        st.markdown("**Theo thời gian kêu gọi** (7–60 ngày)")
        x_days = alt.X("Số ngày:Q", scale=alt.Scale(domain=[7, 60], nice=False))
        y_prob = alt.Y("Khả năng:Q", axis=alt.Axis(format="%"), scale=alt.Scale(domain=[0, 1]))
        line = alt.Chart(day_df).mark_line().encode(
            x=x_days, y=y_prob,
            tooltip=["Số ngày", alt.Tooltip("Khả năng:Q", format=".1%")],
        )
        current = alt.Chart(
            pd.DataFrame({"Số ngày": [duration], "Khả năng": [probability]})
        ).mark_point(size=160, filled=True, color=DOWN).encode(x=x_days, y=y_prob)
        base = alt.Chart(pd.DataFrame({"Khả năng": [model.base_rate]})).mark_rule(
            strokeDash=[4, 4], color=BASE).encode(y=y_prob)
        st.altair_chart(line + current + base, width="stretch")

    st.markdown("**Cùng thông tin, đổi lĩnh vực** (vạch đứt = mặt bằng chung)")
    cats = pd.DataFrame(
        [{"Lĩnh vực": r["category"], "Khả năng": r["probability"],
          "Nhóm": "Đang chọn" if r["category"] == category
          else ("Chưa có dữ liệu huấn luyện" if r["untrained"] else "Khác")}
         for r in model.by_category(inputs)]
    )
    x_cat = alt.X("Khả năng:Q", axis=alt.Axis(format="%"), scale=alt.Scale(domain=[0, 1]))
    bars = alt.Chart(cats).mark_bar().encode(
        x=x_cat,
        y=alt.Y("Lĩnh vực:N", sort="-x", title=None,
                axis=alt.Axis(labelLimit=260, labelOverlap=False, labelFontSize=12)),
        color=alt.Color("Nhóm:N", scale=alt.Scale(
            domain=["Đang chọn", "Khác", "Chưa có dữ liệu huấn luyện"],
            range=[DOWN, "#66bb6a", "#bdbdbd"])),
        tooltip=["Lĩnh vực", alt.Tooltip("Khả năng:Q", format=".1%"), "Nhóm"],
    ).properties(height=26 * len(cats))
    base = alt.Chart(pd.DataFrame({"Khả năng": [model.base_rate]})).mark_rule(
        strokeDash=[4, 4], color=BASE).encode(x=x_cat)
    st.altair_chart(bars + base, width="stretch")

def _corrected(scores: dict, key: str) -> float | None:
    """Brier/ECE đã hiệu chỉnh chọn mẫu (mô hình Web Robots) nếu có, không thì bản thường."""
    return scores.get(f"{key}_corrected", scores.get(key))


# --- Tab 2: đánh giá mô hình ---------------------------------------------------------------------
with tab_eval:
    experiments = metrics.get("experiments") or {}
    if experiments:
        st.subheader("So sánh các cấu hình (cùng tập test)")
        rows = []
        for name, item in experiments.items():
            test = item.get("test") or {}
            rows.append({
                "Cấu hình": name,
                "ROC-AUC (valid)": item.get("valid", {}).get("roc_auc"),
                "ROC-AUC (test)": test.get("roc_auc"),
                "PR-AUC": test.get("pr_auc"),
                "Brier": _corrected(test, "brier"),
                "ECE": _corrected(test, "ece"),
            })
        reference = metrics.get("deployed_reference") or {}
        if reference.get("metrics"):
            ref = reference["metrics"]
            rows.append({"Cấu hình": f"Đang triển khai ({reference.get('model_version')})",
                         "ROC-AUC (valid)": None, "ROC-AUC (test)": ref.get("roc_auc"),
                         "PR-AUC": ref.get("pr_auc"), "Brier": _corrected(ref, "brier"),
                         "ECE": _corrected(ref, "ece")})
        if chosen:
            calibrated = (metrics.get("calibration") or {}).get("used")
            label = "đã hiệu chỉnh" if calibrated else "không hiệu chỉnh"
            rows.append({"Cấu hình": f"➜ Bản chọn ({label})", "ROC-AUC (valid)": None,
                         "ROC-AUC (test)": chosen.get("roc_auc"), "PR-AUC": chosen.get("pr_auc"),
                         "Brier": _corrected(chosen, "brier"),
                         "ECE": _corrected(chosen, "ece")})
        table = pd.DataFrame(rows).round(4).astype(object)
        st.dataframe(table.where(table.notna(), "—"), hide_index=True, width="stretch")
        if reference:
            verdict = "ĐƯỢC THAY" if reference.get("adopted") else "GIỮ BẢN CŨ"
            st.markdown(
                "So với mô hình đang triển khai: ROC-AUC "
                f"**{reference.get('roc_auc_gain', 0):+.4f}**, "
                f"Brier giảm **{reference.get('brier_reduction', 0):+.4f}** → **{verdict}**."
            )
    elif chosen:
        st.subheader("Chỉ số trên tập test")
        st.json({k: v for k, v in chosen.items() if k != "confusion_matrix"})

    curves = (metrics.get("calibration") or {}).get("curves_test") or {}
    if curves:
        st.subheader("Đường hiệu chuẩn xác suất (tập test)")
        st.caption("Càng sát đường chéo, con số % càng đáng tin: dự đoán 60% thì thực tế ~60% đạt.")
        data = pd.DataFrame(
            [{"Mô hình": label, "Xác suất dự đoán": x, "Tỷ lệ thực tế": y}
             for label, curve in curves.items()
             for x, y in zip(curve["mean_pred"], curve["frac_pos"], strict=True)]
        )
        x_pred = alt.X("Xác suất dự đoán:Q", scale=alt.Scale(domain=[0, 1]))
        y_real = alt.Y("Tỷ lệ thực tế:Q", scale=alt.Scale(domain=[0, 1]))
        diagonal = alt.Chart(
            pd.DataFrame({"Xác suất dự đoán": [0, 1], "Tỷ lệ thực tế": [0, 1]})
        ).mark_line(strokeDash=[4, 4], color=BASE).encode(x=x_pred, y=y_real)
        lines = alt.Chart(data).mark_line(point=True).encode(
            x=x_pred,
            y=y_real,
            color=alt.Color("Mô hình:N", legend=alt.Legend(orient="bottom", labelLimit=400,
                                                             columns=1)),
            tooltip=["Mô hình", alt.Tooltip("Xác suất dự đoán:Q", format=".2f"),
                     alt.Tooltip("Tỷ lệ thực tế:Q", format=".2f")],
        )
        st.altair_chart(diagonal + lines, width="stretch")

    impact = metrics.get("feature_impact") or {}
    drops = {k: v.get("permutation_roc_auc_drop") for k, v in impact.items()
             if isinstance(v, dict) and v.get("permutation_roc_auc_drop") is not None}
    if drops:
        st.subheader("Mức quan trọng của đặc trưng")
        st.caption("ROC-AUC giảm bao nhiêu khi xáo trộn ngẫu nhiên đặc trưng đó.")
        df = pd.DataFrame({"Đặc trưng": [gp.FEATURE_LABELS.get(k, k) for k in drops],
                           "Giảm ROC-AUC": list(drops.values())})
        st.altair_chart(alt.Chart(df).mark_bar(color=UP).encode(
            x="Giảm ROC-AUC:Q",
            y=alt.Y("Đặc trưng:N", sort="-x", title=None, axis=alt.Axis(labelLimit=220))),
            width="stretch")

    diagnostics = MODELS_DIR / "success_diagnostics.png"
    if diagnostics.is_file():
        st.subheader("Biểu đồ chẩn đoán từ notebook")
        st.image(str(diagnostics))

    limitations = metrics.get("limitations") or []
    if limitations:
        st.subheader("Hạn chế")
        for item in limitations:
            st.markdown(f"- {item}")
