"""
Institution intelligence — the University view.

Answers "which fields should we resource, expand, or consolidate?" for ONE
institution at a time.

Row scoping: every public function takes `institution` as its first argument,
and the router always passes the value from the caller's JWT rather than from a
query parameter. A university therefore cannot request another's data even by
crafting the request. Peer comparisons are anonymised to "Peer A/B/C..." so
benchmarking never leaks a named competitor's figures.
"""
import pandas as pd

from . import _datasets as ds
from ._cache import ttl_cache


def _scoped(institution: str) -> pd.DataFrame:
    """All enrollment rows for one institution, or raise if unknown."""
    e = ds.enrollment()
    sub = e[e['institution_name'] == institution]
    if sub.empty:
        raise ValueError(f"Unknown institution '{institution}'")
    return sub


# ── Profile ───────────────────────────────────────────────────────────────────

@ttl_cache
def get_profile(institution: str) -> dict:
    sub = _scoped(institution)

    by_year = sub.groupby('year')['enrollment_count'].sum()
    # enrollment_count is first-year intake; students on roll is the stock
    # across all years of study. Older files may lack it.
    roll_col = 'students_on_roll_count' if 'students_on_roll_count' in sub.columns else 'enrollment_count'
    roll_by_year = sub.groupby('year')[roll_col].sum()
    apps_by_year = sub.groupby('year')['applications_count'].sum()
    growth = ds.cagr(
        float(by_year.get(ds.YEAR_MIN, 0)),
        float(by_year.get(ds.YEAR_MAX, 0)),
        ds.YEAR_MAX - ds.YEAR_MIN,
    )

    years = sorted(int(y) for y in by_year.index)
    yoy = None
    latest_enrollment = int(by_year.loc[years[-1]]) if years else 0
    if len(years) >= 2:
        prev, last = float(by_year.loc[years[-2]]), float(by_year.loc[years[-1]])
        yoy = round((last - prev) / prev * 100, 1) if prev else None

    capacity_util = None
    try:
        from ml.features.model1 import c4_quota
        quota = c4_quota.frame()
        q = quota[quota["institution"] == institution] if "institution" in quota.columns else quota
        if not q.empty and "program_capacity" in q.columns:
            qy = int(q["year"].max())
            cap = float(q[q["year"] == qy]["program_capacity"].sum())
            if cap > 0:
                capacity_util = round(latest_enrollment / cap * 100, 1)
    except Exception:
        capacity_util = None

    trends = get_trends(institution)

    return {
        'institution':       institution,
        'type':              sub['institution_type'].mode().iloc[0],
        'state':             sub['institution_state'].mode().iloc[0],
        'region':            sub['institution_state'].mode().iloc[0],
        'campus_setting':    sub['campus_setting'].mode().iloc[0],
        'total_enrollment':  int(sub['enrollment_count'].sum()),
        'latest_enrollment': latest_enrollment,
        'enrollment_cagr_pct': growth,
        'yoy_change_pct':    yoy,
        'capacity_utilization_pct': capacity_util,
        'total_applications': int(sub['applications_count'].sum()),
        'students_on_roll':  int(roll_by_year.loc[years[-1]]) if years else 0,
        'intake_latest':     latest_enrollment,
        'applications_latest_year': int(apps_by_year.loc[years[-1]]) if years else 0,
        'applicants_per_place': (round(float(apps_by_year.loc[years[-1]]) / latest_enrollment, 1)
                                 if years and latest_enrollment else None),
        'programs':          int(sub['program_name'].nunique()),
        'avg_acceptance_rate_pct': round(float(sub['acceptance_rate_pct'].mean()), 1),
        'avg_yield_rate_pct': round(float(sub['yield_rate_pct'].mean()), 1),
        'avg_employment_rate_pct': round(float(sub['employment_rate_6mo_pct'].mean()), 1),
        'series': [
            {'year': int(y), 'enrollment': int(v), 'students_on_roll': int(roll_by_year.loc[y])}
            for y, v in by_year.items()
        ],
        'trends': trends['series'],
        'trends_notes': trends['notes'],
        'dataset_label': ds.DATASET_LABEL,
    }


# ── Programme portfolio ───────────────────────────────────────────────────────

@ttl_cache
def get_portfolio(institution: str) -> dict:
    """Every programme this institution runs, with its enrolment funnel and cost."""
    sub = _scoped(institution)

    rows = []
    for name, g in sub.groupby('program_name'):
        enrolled = int(g['enrollment_count'].sum())
        spend    = float(g['marketing_spend_usd'].sum())
        rows.append({
            'program':             name,
            'field':               g['field_of_study'].mode().iloc[0],
            'level':               g['program_level'].mode().iloc[0],
            'delivery_mode':       g['delivery_mode'].mode().iloc[0],
            'enrollment':          enrolled,
            'applications':        int(g['applications_count'].sum()),
            'inquiries':           int(g['inquiry_count'].sum()),
            'acceptance_rate_pct': round(float(g['acceptance_rate_pct'].mean()), 1),
            'yield_rate_pct':      round(float(g['yield_rate_pct'].mean()), 1),
            'tuition':             round(float(g['tuition_usd'].mean()), 2),
            'net_price':           round(float(g['net_price'].mean()), 2),
            'marketing_spend':     int(spend),
            'cost_per_enrollment': round(spend / enrolled, 2) if enrolled else 0.0,
            'employment_rate_pct': round(float(g['employment_rate_6mo_pct'].mean()), 1),
            'roi_10yr':            round(float(g['roi_10yr_usd'].mean()), 2),
            'competitor_programs': int(g['competitor_programs_count'].mean()),
            'competitor_avg_tuition': round(float(g['competitor_avg_tuition_usd'].mean()), 2),
        })

    rows.sort(key=lambda r: r['enrollment'], reverse=True)

    return {
        'institution':   institution,
        'programs':      rows,
        'dataset_label': ds.DATASET_LABEL,
    }


# ── Expansion opportunities ───────────────────────────────────────────────────

# Published in the response so the recommendation is auditable.
_EXPANSION_WEIGHTS = {
    'demand_growth':     0.35,   # is the labour market for this field growing?
    'own_momentum':      0.25,   # is our own enrolment in it growing?
    'competitive_room':  0.20,   # how crowded is the field with competitors?
    'yield_strength':    0.20,   # do admitted students actually enrol?
}

_EXPAND_THRESHOLD    = 60.0
_CONSOLIDATE_THRESHOLD = 35.0


@ttl_cache
def get_expansion_opportunities(institution: str) -> dict:
    """Rank this institution's programmes for expansion, hold, or consolidation.

    Combines the institution's own trajectory with national labour demand for
    the field, and discounts fields already crowded with competitor programmes.
    """
    sub = _scoped(institution)
    j = ds.jobs()

    # National demand CAGR per field, computed once.
    openings = j.pivot_table(index='job_family', columns='year',
                             values='job_openings_count', aggfunc='sum').fillna(0)
    span = ds.YEAR_MAX - ds.YEAR_MIN
    demand_growth = {
        f: ds.cagr(float(openings.loc[f].get(ds.YEAR_MIN, 0)),
                   float(openings.loc[f].get(ds.YEAR_MAX, 0)), span)
        for f in openings.index
    }

    records = []
    for name, g in sub.groupby('program_name'):
        field = g['field_of_study'].mode().iloc[0]
        by_year = g.groupby('year')['enrollment_count'].sum()

        records.append({
            'program':           name,
            'field':             field,
            'own_growth_pct':    ds.cagr(float(by_year.get(ds.YEAR_MIN, 0)),
                                         float(by_year.get(ds.YEAR_MAX, 0)), span),
            'demand_growth_pct': demand_growth.get(field, 0.0),
            'enrollment':        int(g['enrollment_count'].sum()),
            'yield_rate_pct':    round(float(g['yield_rate_pct'].mean()), 1),
            'competitor_programs': int(g['competitor_programs_count'].mean()),
            'tuition':           round(float(g['tuition_usd'].mean()), 2),
            'competitor_avg_tuition': round(float(g['competitor_avg_tuition_usd'].mean()), 2),
            'employment_rate_pct': round(float(g['employment_rate_6mo_pct'].mean()), 1),
        })

    if not records:
        return {
            'institution': institution,
            'programs': [],
            'weights': _EXPANSION_WEIGHTS,
            'method': 'No programmes in scope.',
            'fit_classification_used': False,
            'dataset_label': ds.DATASET_LABEL,
        }

    df = pd.DataFrame(records)
    # Fewer competitors = more room, so invert before normalising.
    df['room'] = -df['competitor_programs']

    components = {
        'demand_growth':    ds.normalise(df['demand_growth_pct']),
        'own_momentum':     ds.normalise(df['own_growth_pct']),
        'competitive_room': ds.normalise(df['room']),
        'yield_strength':   ds.normalise(df['yield_rate_pct']),
    }
    df['score'] = (sum(components[k] * w for k, w in _EXPANSION_WEIGHTS.items()) * 100).round(1)

    out = []
    for _, r in df.sort_values('score', ascending=False).iterrows():
        score = float(r['score'])
        if score >= _EXPAND_THRESHOLD:
            rec = 'Expand'
        elif score <= _CONSOLIDATE_THRESHOLD:
            rec = 'Consolidate'
        else:
            rec = 'Hold'

        out.append({
            'program':           r['program'],
            'field':             r['field'],
            'score':             score,
            'recommendation':    rec,
            'rationale':         _rationale(rec, r),
            'own_growth_pct':    float(r['own_growth_pct']),
            'demand_growth_pct': float(r['demand_growth_pct']),
            'enrollment':        int(r['enrollment']),
            'yield_rate_pct':    float(r['yield_rate_pct']),
            'competitor_programs': int(r['competitor_programs']),
            'tuition':           float(r['tuition']),
            'competitor_avg_tuition': float(r['competitor_avg_tuition']),
            'price_position':    _price_position(r['tuition'], r['competitor_avg_tuition']),
            'factors': [
                {'factor': k, 'weight': w,
                 'normalised': round(float(components[k].loc[r.name]), 3),
                 'contribution': round(float(components[k].loc[r.name]) * w * 100, 1)}
                for k, w in _EXPANSION_WEIGHTS.items()
            ],
        })

    return {
        'institution': institution,
        'programs':    out,
        'weights':     _EXPANSION_WEIGHTS,
        'thresholds':  {'expand': _EXPAND_THRESHOLD, 'consolidate': _CONSOLIDATE_THRESHOLD},
        'method': (
            "Each factor is min-max normalised across this institution's own "
            "programmes, then combined with the published weights. Scores rank "
            "programmes against each other, not against an absolute standard. "
            "Graduate fit classification does not enter."
        ),
        'fit_classification_used': False,
        'dataset_label': ds.DATASET_LABEL,
    }


def _rationale(rec: str, r) -> str:
    if rec == 'Expand':
        return (f"National demand for {r['field']} is growing {r['demand_growth_pct']:.1f}%/yr "
                f"and only {int(r['competitor_programs'])} competitor programmes serve it.")
    if rec == 'Consolidate':
        return (f"Own enrolment is trending {r['own_growth_pct']:.1f}%/yr against "
                f"{int(r['competitor_programs'])} competing programmes — review viability.")
    return (f"Demand growth {r['demand_growth_pct']:.1f}%/yr with a "
            f"{r['yield_rate_pct']:.0f}% yield — maintain current capacity.")


def _price_position(tuition: float, competitor: float) -> str:
    if competitor <= 0:
        return 'unknown'
    delta = (tuition - competitor) / competitor * 100
    if delta > 10:
        return 'premium'
    if delta < -10:
        return 'discount'
    return 'parity'


# ── Resource efficiency ───────────────────────────────────────────────────────

@ttl_cache
def get_resource_efficiency(institution: str) -> dict:
    """The recruitment funnel and what each stage costs.

        marketing spend -> inquiries -> applications -> enrolments
    """
    sub = _scoped(institution)

    spend    = float(sub['marketing_spend_usd'].sum())
    inquiry  = float(sub['inquiry_count'].sum())
    apps     = float(sub['applications_count'].sum())
    enrolled = float(sub['enrollment_count'].sum())

    programs = []
    for name, g in sub.groupby('program_name'):
        s, i = float(g['marketing_spend_usd'].sum()), float(g['inquiry_count'].sum())
        a, en = float(g['applications_count'].sum()), float(g['enrollment_count'].sum())
        programs.append({
            'program':              name,
            'marketing_spend':      int(s),
            'inquiries':            int(i),
            'applications':         int(a),
            'enrollment':           int(en),
            'cost_per_inquiry':     round(s / i, 2) if i else 0.0,
            'cost_per_enrollment':  round(s / en, 2) if en else 0.0,
            'inquiry_to_app_pct':   round(a / i * 100, 1) if i else 0.0,
            'app_to_enroll_pct':    round(en / a * 100, 1) if a else 0.0,
        })

    # Most efficient = lowest cost per enrolment among programmes that enrolled anyone.
    ranked = sorted([p for p in programs if p['enrollment'] > 0],
                    key=lambda p: p['cost_per_enrollment'])

    return {
        'institution': institution,
        'funnel': [
            {'stage': 'Inquiries',    'count': int(inquiry)},
            {'stage': 'Applications', 'count': int(apps)},
            {'stage': 'Enrolments',   'count': int(enrolled)},
        ],
        'total_marketing_spend':    int(spend),
        'cost_per_enrollment':      round(spend / enrolled, 2) if enrolled else 0.0,
        'inquiry_to_app_pct':       round(apps / inquiry * 100, 1) if inquiry else 0.0,
        'app_to_enroll_pct':        round(enrolled / apps * 100, 1) if apps else 0.0,
        'programs':                 sorted(programs, key=lambda p: p['cost_per_enrollment']),
        'most_efficient_program':   ranked[0]['program'] if ranked else None,
        'least_efficient_program':  ranked[-1]['program'] if ranked else None,
        'departments':              get_departments(institution),
        'dataset_label': ds.DATASET_LABEL,
    }


# ── Peer benchmark ────────────────────────────────────────────────────────────

@ttl_cache
def get_peer_benchmark(institution: str) -> dict:
    """Compare against the other institutions, anonymised.

    Peers are labelled "Peer A", "Peer B", ... in a stable alphabetical order.
    Names are never returned, so a university can see where it stands without
    seeing a named competitor's internals.
    """
    e = ds.enrollment()
    if institution not in set(e['institution_name']):
        raise ValueError(f"Unknown institution '{institution}'")

    def _metrics(g: pd.DataFrame) -> dict:
        enrolled = float(g['enrollment_count'].sum())
        spend    = float(g['marketing_spend_usd'].sum())
        return {
            'enrollment':          int(enrolled),
            'applications':        int(g['applications_count'].sum()),
            'acceptance_rate_pct': round(float(g['acceptance_rate_pct'].mean()), 1),
            'yield_rate_pct':      round(float(g['yield_rate_pct'].mean()), 1),
            'avg_tuition':         round(float(g['tuition_usd'].mean()), 2),
            'avg_net_price':       round(float(g['net_price'].mean()), 2),
            'employment_rate_pct': round(float(g['employment_rate_6mo_pct'].mean()), 1),
            'roi_10yr':            round(float(g['roi_10yr_usd'].mean()), 2),
            'cost_per_enrollment': round(spend / enrolled, 2) if enrolled else 0.0,
        }

    me = _metrics(e[e['institution_name'] == institution])

    peers = []
    others = sorted(n for n in e['institution_name'].unique() if n != institution)
    for i, name in enumerate(others):
        peers.append({'label': f"Peer {chr(65 + i)}", **_metrics(e[e['institution_name'] == name])})

    # Percentile rank against peers. "Better" is not self-evident for every
    # metric — a high acceptance rate means less selectivity, and high tuition
    # is revenue to the institution but cost to the student. So the direction
    # used for each metric is declared here and returned to the caller, rather
    # than left implicit in the number.
    direction = {
        'enrollment':          'higher',
        'applications':        'higher',
        'acceptance_rate_pct': 'lower',   # lower = more selective
        'yield_rate_pct':      'higher',  # more admitted students choose us
        'avg_tuition':         'neutral',  # revenue vs affordability — not ranked
        'avg_net_price':       'lower',   # lower = more affordable to students
        'employment_rate_pct': 'higher',
        'roi_10yr':            'higher',
        'cost_per_enrollment': 'lower',   # lower = more efficient recruitment
    }

    standing = {}
    for metric, mine in me.items():
        d = direction.get(metric, 'higher')
        if d == 'neutral':
            continue
        peer_vals = [p[metric] for p in peers]
        if not peer_vals:
            continue
        beaten = sum(1 for v in peer_vals if (mine < v if d == 'lower' else mine > v))
        standing[metric] = round(beaten / len(peer_vals) * 100)

    return {
        'institution':   institution,
        'me':            me,
        'peers':         peers,
        'percentile':    standing,
        'direction':     direction,
        'peer_count':    len(peers),
        'note': (
            "Peer institutions are anonymised; ordering is stable but not disclosed. "
            "Percentile is the share of peers this institution beats, scored in the "
            "direction given by `direction`. Tuition is reported but not ranked — "
            "higher is revenue to the institution and cost to the student."
        ),
        'dataset_label': ds.DATASET_LABEL,
    }


# ── Review series (December 2026 page-by-page feedback) ───────────────────────
# Department budgets, sponsorship, dormitories, academic staff, international
# programmes and months to first job are simulated estimates with no published
# anchor (data/ethiopia/reference/calibration.yaml, section review_2026_12).
# The rule behind each one travels with the figures so the page can print it.

ESTIMATE_NOTES = {
    'financing': (
        "Estimate: self-sponsored share is the extension / continuing-education "
        "intake at public universities, 8% in 2016 rising about 0.7 points a "
        "year; private universities 100%."
    ),
    'capacity': (
        "Estimate: dormitory beds are 82% of students on roll at public "
        "universities (halved in Tigray 2021-2023) and 5% at private ones; "
        "academic staff is students on roll divided by the faculty-student "
        "ratio; international programmes are 2-3 at research universities and "
        "0-1 elsewhere; international students are 1.2% of roll at AAU, 0.6% at "
        "other research universities and 0.2% elsewhere."
    ),
    'months_to_first_job': (
        "Estimate: median months to first job = 3 + (85 - employment rate) / 7, "
        "bounded 2-24. It tracks the graduate employment rate because no "
        "national tracer study exists."
    ),
    'department_budget': (
        "Estimate: requirement = students on roll x spending per student "
        "(CPI-adjusted) x field cost weight (medicine 1.6, engineering 1.25, "
        "sciences and agriculture 1.1) x 1.05-1.20 for backlog; allocation "
        "covers 72% of requirement on average (+5 points for lab-based fields, "
        "-30 points in Tigray 2021-2023); revenue = self-sponsored students x "
        "tuition + 8% of cost-sharing loans recovered (private universities: "
        "students x tuition)."
    ),
}

# Model 1 Layer 2 binding constraint -> the plain cause a dean would name.
CONSTRAINT_CAUSE = {
    'none':                  'No constraint',
    'available_seats':       'Capacity (seats)',
    'program_capacity':      'Capacity (seats)',
    'approved_intake_quota': 'Capacity (seats)',
    'esslce_eligibility':    'Entry requirement',
    'entrance_exam_cutoff':  'Entry requirement',
    'program_suspension':    'Programme suspended',
    'band_allocation':       'Placement directive',
    'band_directive':        'Placement directive',
}


def constraint_cause(binding) -> str:
    return CONSTRAINT_CAUSE.get(str(binding or 'none'), 'Other rule')


def denial_rate_pct(applications, offers):
    """Share of applicants who did not receive an offer. None when nobody applied."""
    apps = float(applications or 0)
    offs = float(offers or 0)
    if apps <= 0:
        return None
    return round(max(0.0, (apps - offs) / apps * 100), 1)


def _table(name: str, institution: str) -> pd.DataFrame:
    """One Ethiopia fact table scoped to the institution (empty if unknown)."""
    df = ds.ethiopia(name)
    if 'institution' not in df.columns:
        return df.iloc[0:0].copy()
    return df[df['institution'] == institution].copy()


def _num(x, dp: int = 1):
    """Round, mapping NaN / None to None so JSON never carries NaN."""
    if x is None:
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    if v != v:  # NaN
        return None
    return int(round(v)) if dp == 0 else round(v, dp)


def _wmean(frame: pd.DataFrame, col: str, weight: str):
    """Mean of `col` weighted by `weight`; plain mean when the weights are missing."""
    if frame.empty or col not in frame.columns:
        return None
    v = frame[col].astype(float)
    if weight in frame.columns:
        w = frame[weight].astype(float).fillna(0)
        if float(w.sum()) > 0:
            return float((v * w).sum() / w.sum())
    return float(v.mean()) if len(v) else None


def _roll(institution: str) -> pd.DataFrame:
    """Students on roll, intake and the six-month employment share by programme and year."""
    sub = _scoped(institution)
    cols = {
        'program_name': 'program',
        'students_on_roll_count': 'students_on_roll',
        'enrollment_count': 'intake',
        'employment_rate_6mo_pct': 'employment_6mo_pct',
    }
    keep = [c for c in cols if c in sub.columns] + ['year']
    out = sub[keep].rename(columns=cols)
    if 'students_on_roll' not in out.columns:
        out['students_on_roll'] = out.get('intake', 0)
    return out.groupby(['program', 'year'], as_index=False).agg({
        c: ('mean' if c == 'employment_6mo_pct' else 'sum')
        for c in out.columns if c not in ('program', 'year')
    })


@ttl_cache
def get_trends(institution: str) -> dict:
    """Per-year series behind the overview's Trends block.

    Career outcomes (six-month employment, weighted by intake), student
    progression (completion and retention), how students are financed
    (self-sponsored vs publicly financed) and academic quality (international
    programmes and students, accredited share, mean quality index).
    """
    roll = _roll(institution)
    cohort = _table('cohort_progression', institution)
    fin = _table('finance_support', institution).merge(
        roll[['program', 'year', 'students_on_roll']], on=['program', 'year'], how='left')
    cap = _table('institution_capacity', institution)

    years = sorted(int(y) for y in roll['year'].unique())
    series = []
    for y in years:
        r = roll[roll['year'] == y]
        c = cohort[cohort['year'] == y]
        f = fin[fin['year'] == y]
        k = cap[cap['year'] == y]
        self_share = _num(_wmean(f, 'self_sponsored_share_pct', 'students_on_roll'))
        series.append({
            'year': y,
            'employment_6mo_pct': _num(_wmean(r, 'employment_6mo_pct', 'intake')),
            'completion_rate_pct': _num(c['completion_rate_pct'].mean()) if not c.empty else None,
            'retention_rate_pct': _num(c['retention_rate_pct'].mean()) if not c.empty else None,
            'self_sponsored_share_pct': self_share,
            'publicly_financed_share_pct': (round(100 - self_share, 1)
                                            if self_share is not None else None),
            'international_programme_count': (
                _num(k['international_programme_count'].sum(), 0) if not k.empty else None),
            'international_student_count': (
                _num(k['international_student_count'].sum(), 0) if not k.empty else None),
            'accreditation_share_pct': (
                _num((k['accreditation_status'] == 'accredited').mean() * 100) if not k.empty else None),
            'program_quality_index': (
                _num(k['program_quality_index'].mean(), 3) if not k.empty else None),
        })
    return {
        'series': series,
        'notes': {
            'financing': ESTIMATE_NOTES['financing'],
            'academic_quality': ESTIMATE_NOTES['capacity'],
        },
    }


@ttl_cache
def capacity_drivers(institution: str) -> dict:
    """Latest-year capacity behind each programme's admissions: staff, labs,
    classrooms and dormitory beds, with beds per student on roll."""
    cap = _table('institution_capacity', institution)
    if cap.empty:
        return {'year': None, 'programs': {}, 'note': ESTIMATE_NOTES['capacity']}
    year = int(cap['year'].max())
    k = cap[cap['year'] == year]
    roll = _roll(institution)
    on_roll = roll[roll['year'] == year].set_index('program')['students_on_roll']
    programs = {}
    for _, r in k.iterrows():
        students = int(on_roll.get(r['program'], 0) or 0)
        beds = _num(r.get('dormitory_beds'), 0)
        programs[r['program']] = {
            'faculty_student_ratio': _num(r.get('faculty_student_ratio')),
            'academic_staff_count':  _num(r.get('academic_staff_count'), 0),
            'laboratory_count':      _num(r.get('laboratory_count'), 0),
            'classroom_count':       _num(r.get('classroom_count'), 0),
            'dormitory_beds':        beds,
            'students_on_roll':      students,
            'beds_per_student':      (round(beds / students, 2)
                                      if beds is not None and students else None),
        }
    return {'year': year, 'programs': programs, 'note': ESTIMATE_NOTES['capacity']}


@ttl_cache
def dropout_by_field(institution: str) -> dict:
    """Latest-year dropout rate per field (mean of its programmes) with the
    institution-wide mean as the reference."""
    c = _table('cohort_progression', institution)
    if c.empty or 'dropout_rate_pct' not in c.columns:
        return {'year': None, 'rows': [], 'institution_mean_pct': None}
    year = int(c['year'].max())
    k = c[c['year'] == year]
    g = (k.groupby('field')['dropout_rate_pct'].agg(['mean', 'count'])
          .reset_index().sort_values('mean', ascending=False))
    rows = [
        {'field': f, 'dropout_rate_pct': round(float(m), 1), 'programmes': int(n)}
        for f, m, n in g.itertuples(index=False)
    ]
    return {
        'year': year,
        'rows': rows,
        'institution_mean_pct': round(float(k['dropout_rate_pct'].mean()), 1),
    }


@ttl_cache
def outcomes_by_department(institution: str) -> dict:
    """Where graduates end up, per programme and per field, latest year, plus
    the employment rate by field over the years."""
    out = _table('graduate_outcomes', institution)
    empty = {'year': None, 'by_programme': [], 'by_field': [], 'fields': [],
             'employment_by_field_years': [],
             'months_to_first_job_note': ESTIMATE_NOTES['months_to_first_job']}
    if out.empty:
        return empty
    has_months = 'median_months_to_first_job' in out.columns
    year = int(out['year'].max())
    agg = {
        'graduate_employment_rate_pct': ('graduate_employment_rate_pct', 'mean'),
        'median_earnings_etb': ('median_earnings_etb', 'mean'),
    }
    if has_months:
        agg['median_months_to_first_job'] = ('median_months_to_first_job', 'mean')
    k = out[out['year'] == year].groupby(['program', 'field'], as_index=False).agg(**agg)
    roll = _roll(institution)
    latest = roll[roll['year'] == year].set_index('program')
    by_programme = []
    for _, r in k.iterrows():
        six = latest['employment_6mo_pct'].get(r['program']) if 'employment_6mo_pct' in latest else None
        by_programme.append({
            'program': r['program'],
            'field': r['field'],
            'employment_rate_pct': _num(r['graduate_employment_rate_pct']),
            'employment_6mo_pct': _num(six),
            'median_pay_etb_month': _num(float(r['median_earnings_etb']) / 12, 0),
            'months_to_first_job': _num(r['median_months_to_first_job']) if has_months else None,
            'students_on_roll': int(latest['students_on_roll'].get(r['program'], 0) or 0),
        })
    by_programme.sort(key=lambda p: p['employment_rate_pct'] or 0, reverse=True)

    df = pd.DataFrame(by_programme)
    by_field = []
    for field, g in df.groupby('field'):
        by_field.append({
            'field': field,
            'programmes': int(len(g)),
            'employment_rate_pct': _num(_wmean(g, 'employment_rate_pct', 'students_on_roll')),
            'employment_6mo_pct': _num(_wmean(g.dropna(subset=['employment_6mo_pct']),
                                              'employment_6mo_pct', 'students_on_roll')),
            'median_pay_etb_month': _num(_wmean(g, 'median_pay_etb_month', 'students_on_roll'), 0),
            'months_to_first_job': _num(_wmean(g.dropna(subset=['months_to_first_job']),
                                               'months_to_first_job', 'students_on_roll')),
            'students_on_roll': int(g['students_on_roll'].sum()),
        })
    by_field.sort(key=lambda p: p['employment_rate_pct'] or 0, reverse=True)

    fy = out.groupby(['year', 'field'])['graduate_employment_rate_pct'].mean().reset_index()
    fields = sorted(out['field'].unique())
    years = sorted(int(y) for y in out['year'].unique())
    series = []
    for y in years:
        row = {'year': y}
        for f, v in fy[fy['year'] == y][['field', 'graduate_employment_rate_pct']].itertuples(index=False):
            row[f] = round(float(v), 1)
        series.append(row)
    return {
        'year': year,
        'by_programme': by_programme,
        'by_field': by_field,
        'fields': fields,
        'employment_by_field_years': series,
        'months_to_first_job_note': ESTIMATE_NOTES['months_to_first_job'],
    }


@ttl_cache
def get_departments(institution: str) -> dict:
    """Money by department, latest year: what each programme brings in, what it
    was allocated, what it needs, and the gap between the last two."""
    fin = _table('finance_support', institution)
    money = ['revenue_etb', 'budget_allocation_etb', 'budget_requirement_etb']
    if fin.empty or any(c not in fin.columns for c in money):
        return {'year': None, 'rows': [], 'totals': None, 'note': ESTIMATE_NOTES['department_budget']}
    year = int(fin['year'].max())
    k = fin[fin['year'] == year].groupby(['program', 'field'], as_index=False)[money].sum()
    roll = _roll(institution)
    on_roll = roll[roll['year'] == year].set_index('program')['students_on_roll']

    rows = []
    for r in k.itertuples(index=False):
        rev, alloc, req = float(r.revenue_etb), float(r.budget_allocation_etb), float(r.budget_requirement_etb)
        students = int(on_roll.get(r.program, 0) or 0)
        rows.append({
            'program':                r.program,
            'field':                  r.field,
            'revenue_etb':            int(round(rev)),
            'budget_allocation_etb':  int(round(alloc)),
            'budget_requirement_etb': int(round(req)),
            'funding_gap_etb':        int(round(req - alloc)),
            'coverage_pct':           round(alloc / req * 100, 1) if req else None,
            'revenue_share_of_requirement_pct': round(rev / req * 100, 1) if req else None,
            'students_on_roll':       students,
            'cost_per_student_etb':   int(round(alloc / students)) if students else None,
        })
    rows.sort(key=lambda d: d['funding_gap_etb'], reverse=True)

    rev = sum(d['revenue_etb'] for d in rows)
    alloc = sum(d['budget_allocation_etb'] for d in rows)
    req = sum(d['budget_requirement_etb'] for d in rows)
    students = sum(d['students_on_roll'] for d in rows)
    totals = {
        'revenue_etb':            rev,
        'budget_allocation_etb':  alloc,
        'budget_requirement_etb': req,
        'funding_gap_etb':        req - alloc,
        'coverage_pct':           round(alloc / req * 100, 1) if req else None,
        'revenue_share_of_requirement_pct': round(rev / req * 100, 1) if req else None,
        'students_on_roll':       students,
        'cost_per_student_etb':   int(round(alloc / students)) if students else None,
        'departments':            len(rows),
    }
    return {'year': year, 'rows': rows, 'totals': totals, 'note': ESTIMATE_NOTES['department_budget']}
