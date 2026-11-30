"""
What past policy changed — one entry per dated policy, with the figures
before and after it.

Each entry names the policy, when it took effect (Gregorian and Ethiopian
calendar), the ministry, its source, and one or two indicators measured in
the year before and the first full year after. It is a before/after
comparison, not a causal estimate: other things changed in the same years,
and the page says so.

Used by the Ministry of Education page and the Ministry of Labour and Skills
page (`ministry` = "MOE" or "MOL").
"""
from __future__ import annotations

import pandas as pd

from services import _datasets as ds
from services._cache import ttl_cache


def _ec(year: int) -> int:
    return year - 8


def _series(df: pd.DataFrame, value) -> dict[int, float]:
    return {int(y): float(v) for y, v in value(df).items()}


def _indicator(name: str, unit: str, series: dict[int, float], before: int, after: int,
               better: str = "up") -> dict:
    b, a = series.get(before), series.get(after)
    change = None if b in (None, 0) or a is None else round((a - b) / abs(b) * 100, 1)
    return {
        "name": name, "unit": unit, "before_year": before, "after_year": after,
        "before": None if b is None else round(b, 2), "after": None if a is None else round(a, 2),
        "change_pct": change, "better": better,
        "series": [{"year": y, "value": round(v, 2)} for y, v in sorted(series.items())],
    }


@ttl_cache
def timeline(ministry: str = "MOE") -> dict:
    exam = ds.ethiopia("exam_placement")
    e = ds.enrollment()
    roll = "students_on_roll_count" if "students_on_roll_count" in e.columns else "enrollment_count"
    o = ds.ethiopia("graduate_outcomes")
    macro = ds.ethiopia("macro_financial").set_index("year")

    pass_rate = _series(exam, lambda d: (d.assign(p=d.exam_candidates_count * d.exam_pass_rate_pct / 100)
                                          .groupby("year").p.sum()
                                          / d.groupby("year").exam_candidates_count.sum() * 100))
    placed = _series(exam, lambda d: d.groupby("year").placed_count.sum())
    remedial = _series(exam, lambda d: d.groupby("year").remedial_placed_count.sum())
    on_roll = _series(e, lambda d: d.groupby("year")[roll].sum())
    private_share = _series(e, lambda d: d[d.institution_type == "private"].groupby("year")[roll].sum()
                            / d.groupby("year")[roll].sum() * 100)
    aau_fee = _series(e[e.institution_name == "Addis Ababa University"], lambda d: d.groupby("year").tuition_etb.median())
    pay = _series(o, lambda d: d.groupby("year").median_earnings_etb.median() / 12)
    real_pay = {y: v / float(macro.loc[y, "cpi_index"]) * 100 for y, v in pay.items() if y in macro.index}
    fx = {int(y): float(v) for y, v in macro["exchange_rate_etb_usd"].items()}
    infl = {int(y): float(v) for y, v in macro["inflation_rate_pct"].items()}

    moe = [
        {"id": "freshman_year", "date": "2019-10", "year": 2020,
         "title": "Freshman common year reintroduced",
         "what": "First-year students take a common year before their department; most degrees become four years.",
         "source": "https://www.universityworldnews.com/post.php?story=20190930054657294",
         "indicators": [_indicator("Students on roll", "students", on_roll, 2019, 2021)]},
        {"id": "exam_reform", "date": "2022-10", "year": 2022,
         "title": "National exam moved into universities; single 50% pass mark",
         "what": "The grade 12 exam is sat on university campuses to stop cheating; only those scoring 50% pass.",
         "source": "https://www.universityworldnews.com/post.php?story=20230201195745831",
         "indicators": [_indicator("Exam pass rate", "%", pass_rate, 2021, 2022),
                        _indicator("Placed directly into public universities", "students", placed, 2021, 2022)]},
        {"id": "remedial", "date": "2023-02", "year": 2023,
         "title": "Remedial programme for students below the pass mark",
         "what": "Students just below 50% can enter a university remedial programme and join a department after passing it.",
         "source": "https://ethiopianmonitor.com/2023/10/09/eslce-report-card-only-27000-grade-12-students-hit-50-mark/",
         "indicators": [_indicator("Placed through the remedial programme", "students", remedial, 2022, 2024)]},
        {"id": "private_shift", "date": "2022-10", "year": 2022,
         "title": "Demand shifts to private universities after the reform",
         "what": "With few passers, private institutions (which admit on their own terms within MoE rules) grow their share.",
         "source": "https://www.moe.gov.et/fact-sheets",
         "indicators": [_indicator("Private share of students (modelled universities)", "%", private_share, 2021, 2025)]},
        {"id": "aau_autonomy", "date": "2023-08", "year": 2025,
         "title": "Addis Ababa University autonomy (Proclamation 1294/2023)",
         "what": "AAU becomes autonomous and charges upfront fees from 2017 E.C. (2024/25).",
         "source": "https://www.universityworldnews.com/post.php?story=20230811144739871",
         "indicators": [_indicator("AAU tuition per year", "ETB", aau_fee, 2024, 2025, better="down")]},
        {"id": "cutoff_lowered", "date": "2025-09", "year": 2025,
         "title": "Pass mark lowered to 49.5% (295/600) after the 2017 E.C. results",
         "what": "The Ministry lowered the cut-off after results were released, raising the pass rate from 8.4% to 8.9%.",
         "source": "https://ethiopianmonitor.com/2025/09/14/grade-12-exam-results-8-4-of-the-students-hit-the-passing-mark/",
         "indicators": [_indicator("Exam pass rate", "%", pass_rate, 2024, 2025),
                        _indicator("Exam pass rate (next year)", "%", pass_rate, 2025, 2026)]},
    ]
    mol = [
        {"id": "agoa", "date": "2022-01", "year": 2022,
         "title": "AGOA trade preferences suspended by the United States",
         "what": "Duty-free access ends for Ethiopian garments; industrial parks lose orders and jobs.",
         "source": "https://www.business-humanrights.org/en/latest-news/ethiopia-nbe-report-reveals-11500-jobs-lost-18-foreign-companies-exiting-industrial-parks-following-agoa-suspension/",
         "indicators": []},
        {"id": "hiring_freeze", "date": "2022-07", "year": 2023,
         "title": "Civil-service hiring freeze (2015-2016 E.C.)",
         "what": "No new federal civil-service hires for about two fiscal years, for budget reasons.",
         "source": "https://thereportermagazines.com/3565/",
         "indicators": []},
        {"id": "birr_float", "date": "2024-07", "year": 2025,
         "title": "Birr floated (29 Jul 2024)",
         "what": "The exchange rate becomes market-based under the IMF programme; the birr loses more than half its dollar value.",
         "source": "https://addisinsight.net/2026/08/01/two-years-of-the-float-2-65b-in-imf-funding-24-nbe-auctions-and-a-birr-that-keeps-sliding/",
         "indicators": [_indicator("Birr per US dollar", "ETB", fx, 2024, 2026, better="down"),
                        _indicator("Inflation", "%", infl, 2024, 2026, better="down")]},
        {"id": "salary_rise", "date": "2025-09", "year": 2025,
         "title": "Civil-service salary increase (degree entry 11,500 birr)",
         "what": "Entry pay for a degree holder rises from 6,940 to 11,500 birr a month from Meskerem 2018 E.C.",
         "source": "https://addisstandard.com/ethiopia-raises-civil-servants-salaries-degree-holder-entry-pay-set-at-11500-birr-from-september/",
         "indicators": [_indicator("Graduate median pay", "ETB / month", pay, 2024, 2025),
                        _indicator("Graduate pay after inflation", "index", real_pay, 2024, 2025)]},
    ]
    try:
        parks = ds.ethiopia("fdi_industrial")
        jobs = _series(parks, lambda d: d.groupby("year").expected_employment.sum())
        mol[0]["indicators"].append(_indicator("Industrial-park jobs", "jobs", jobs, 2021, 2023))
    except Exception:
        pass
    try:
        hire = ds.ethiopia("public_hiring")
        plan = _series(hire, lambda d: d.groupby("year").civil_service_hiring_plan.sum())
        mol[1]["indicators"].append(_indicator("Civil-service hiring", "hires", plan, 2022, 2023))
    except Exception:
        pass

    items = moe if ministry == "MOE" else mol
    for it in items:
        it["ec_year"] = _ec(it["year"])
        it["indicators"] = [i for i in it["indicators"] if i["before"] is not None and i["after"] is not None]
    return {
        "ministry": ministry,
        "items": items,
        "caveat": ("Before and after each policy, not a causal estimate: other events (the 2020-2022 war, "
                   "COVID-19, drought, the 2024 float) moved the same figures in the same years. Figures are "
                   "simulated, calibrated to published values."),
    }
