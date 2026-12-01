"""Ethiopia reference dimensions for the Wave 1 simulated fact tables.

These are structural labels (real regions, real public HEIs, MoE bands), not
official statistics. Magnitudes in the fact tables are simulated.
"""

# Gregorian year Y is the Ethiopian (E.C.) year Y - 8 for the academic year
# (2025 = 2024/25 = 2017 E.C.). 2026 is 2018 E.C., the last completed year;
# 2027 (2019 E.C., the current year) is the first forecast year.
YEARS = list(range(2016, 2027))

# 12 regional states + two city administrations (DOC1 / Wave 1.1).
REGIONS = [
    {"code": "AA", "name": "Addis Ababa", "type": "city", "tigray_shock": False},
    {"code": "DD", "name": "Dire Dawa", "type": "city", "tigray_shock": False},
    {"code": "AM", "name": "Amhara", "type": "region", "tigray_shock": False},
    {"code": "OR", "name": "Oromia", "type": "region", "tigray_shock": False},
    {"code": "TG", "name": "Tigray", "type": "region", "tigray_shock": True},
    {"code": "SN", "name": "Sidama", "type": "region", "tigray_shock": False},
    {"code": "SE", "name": "South Ethiopia", "type": "region", "tigray_shock": False},
    {"code": "SW", "name": "South West Ethiopia", "type": "region", "tigray_shock": False},
    {"code": "CN", "name": "Central Ethiopia", "type": "region", "tigray_shock": False},
    {"code": "SO", "name": "Somali", "type": "region", "tigray_shock": False},
    {"code": "AF", "name": "Afar", "type": "region", "tigray_shock": False},
    {"code": "BG", "name": "Benishangul-Gumuz", "type": "region", "tigray_shock": False},
    {"code": "GM", "name": "Gambela", "type": "region", "tigray_shock": False},
    {"code": "HR", "name": "Harari", "type": "region", "tigray_shock": False},
]

# The MoE field each department belongs to. `program` is the field's flagship
# department (kept for joins that need one programme per field); the full list
# of departments is PROGRAMS below.
FIELDS = [
    {"field": "Engineering & Technology", "band": "Natural science", "stem": True,
     "program": "BSc Civil Engineering", "occupation": "Civil Engineer", "sector": "Construction"},
    {"field": "Natural & Computational Sciences", "band": "Natural science", "stem": True,
     "program": "BSc Computer Science", "occupation": "Software Developer", "sector": "ICT"},
    {"field": "Medicine & Health Sciences", "band": "Natural science", "stem": True,
     "program": "MD Medicine", "occupation": "General Practitioner", "sector": "Health"},
    {"field": "Agriculture & Life Sciences", "band": "Natural science", "stem": True,
     "program": "BSc Agriculture", "occupation": "Agronomist", "sector": "Agriculture"},
    {"field": "Business & Economics", "band": "Social science", "stem": False,
     "program": "BA Accounting", "occupation": "Accountant", "sector": "Finance"},
    {"field": "Social Sciences & Humanities", "band": "Social science", "stem": False,
     "program": "BA Sociology", "occupation": "Social Worker", "sector": "Public administration"},
    {"field": "Law", "band": "Social science", "stem": False,
     "program": "LLB Law", "occupation": "Legal Officer", "sector": "Public administration"},
    {"field": "Education", "band": "Social science", "stem": False,
     "program": "BEd Education", "occupation": "Secondary Teacher", "sector": "Education"},
]

# Departments (undergraduate programmes), about 17-19 as in the MoE placement
# list. `weight` is the department's share of its field's intake where it is
# offered; `max_generation` limits a department to older, larger universities
# (fourth-generation universities have no medical school, for example); `pref`
# is applicant preference within the field and `pay` the earnings premium
# within the field. All are ESTIMATES from university college pages.
PROGRAMS = [
    {"program": "BSc Civil Engineering", "field": "Engineering & Technology", "weight": 0.40, "max_generation": 4, "pref": 1.0, "pay": 1.0},
    {"program": "BSc Electrical & Computer Engineering", "field": "Engineering & Technology", "weight": 0.35, "max_generation": 3, "pref": 1.1, "pay": 1.05},
    {"program": "BSc Mechanical Engineering", "field": "Engineering & Technology", "weight": 0.25, "max_generation": 3, "pref": 0.9, "pay": 1.0},
    {"program": "BSc Computer Science", "field": "Natural & Computational Sciences", "weight": 0.45, "max_generation": 4, "pref": 1.4, "pay": 1.1},
    {"program": "BSc Biology", "field": "Natural & Computational Sciences", "weight": 0.30, "max_generation": 4, "pref": 0.7, "pay": 0.9},
    {"program": "BSc Chemistry", "field": "Natural & Computational Sciences", "weight": 0.25, "max_generation": 3, "pref": 0.6, "pay": 0.92},
    {"program": "MD Medicine", "field": "Medicine & Health Sciences", "weight": 0.30, "max_generation": 3, "pref": 2.0, "pay": 1.25},
    {"program": "BSc Nursing", "field": "Medicine & Health Sciences", "weight": 0.42, "max_generation": 4, "pref": 0.9, "pay": 0.88},
    {"program": "BSc Public Health", "field": "Medicine & Health Sciences", "weight": 0.28, "max_generation": 4, "pref": 0.8, "pay": 0.9},
    {"program": "BSc Agriculture", "field": "Agriculture & Life Sciences", "weight": 0.60, "max_generation": 4, "pref": 1.0, "pay": 1.0},
    {"program": "BSc Animal Science", "field": "Agriculture & Life Sciences", "weight": 0.40, "max_generation": 4, "pref": 0.8, "pay": 0.97},
    {"program": "BA Accounting", "field": "Business & Economics", "weight": 0.40, "max_generation": 4, "pref": 1.1, "pay": 1.0},
    {"program": "BA Management", "field": "Business & Economics", "weight": 0.35, "max_generation": 4, "pref": 0.9, "pay": 0.95},
    {"program": "BA Economics", "field": "Business & Economics", "weight": 0.25, "max_generation": 4, "pref": 1.0, "pay": 1.03},
    {"program": "BA Sociology", "field": "Social Sciences & Humanities", "weight": 0.45, "max_generation": 4, "pref": 0.9, "pay": 1.0},
    {"program": "BA Psychology", "field": "Social Sciences & Humanities", "weight": 0.25, "max_generation": 2, "pref": 1.0, "pay": 1.02},
    {"program": "BA Journalism & Communication", "field": "Social Sciences & Humanities", "weight": 0.30, "max_generation": 3, "pref": 1.1, "pay": 1.05},
    {"program": "LLB Law", "field": "Law", "weight": 1.0, "max_generation": 4, "pref": 1.0, "pay": 1.0},
    {"program": "BEd Education", "field": "Education", "weight": 1.0, "max_generation": 4, "pref": 1.0, "pay": 1.0},
]

# All 47 public universities and four private ones. Generation: 1 = first
# (before 2005), 2 = second (2006-2008), 3 = third (2011-2014), 4 = fourth
# (2015-2018); 0 = private or specialised. Region is the current regional state
# of the main campus (SNNPR split applied).
HEIS = [
    {"name": "Addis Ababa University", "type": "public", "generation": 1, "region": "Addis Ababa", "campus": "Sidist Kilo"},
    {"name": "Addis Ababa Science and Technology University", "type": "public", "generation": 2, "region": "Addis Ababa", "campus": "Akaki"},
    {"name": "Bahir Dar University", "type": "public", "generation": 1, "region": "Amhara", "campus": "Poly"},
    {"name": "University of Gondar", "type": "public", "generation": 1, "region": "Amhara", "campus": "Maraki"},
    {"name": "Jimma University", "type": "public", "generation": 1, "region": "Oromia", "campus": "Main"},
    {"name": "Haramaya University", "type": "public", "generation": 1, "region": "Oromia", "campus": "Main"},
    {"name": "Adama Science and Technology University", "type": "public", "generation": 2, "region": "Oromia", "campus": "Main"},
    {"name": "Hawassa University", "type": "public", "generation": 1, "region": "Sidama", "campus": "Main"},
    {"name": "Mekelle University", "type": "public", "generation": 1, "region": "Tigray", "campus": "Endayesus"},
    {"name": "Aksum University", "type": "public", "generation": 2, "region": "Tigray", "campus": "Main"},
    {"name": "Arba Minch University", "type": "public", "generation": 2, "region": "South Ethiopia", "campus": "Main"},
    {"name": "Dilla University", "type": "public", "generation": 2, "region": "South Ethiopia", "campus": "Main"},
    {"name": "Wolaita Sodo University", "type": "public", "generation": 2, "region": "South Ethiopia", "campus": "Main"},
    {"name": "Jigjiga University", "type": "public", "generation": 2, "region": "Somali", "campus": "Main"},
    {"name": "Ambo University", "type": "public", "generation": 2, "region": "Oromia", "campus": "Main"},
    {"name": "Wollo University", "type": "public", "generation": 2, "region": "Amhara", "campus": "Dessie"},
    {"name": "Debre Berhan University", "type": "public", "generation": 2, "region": "Amhara", "campus": "Main"},
    {"name": "Debre Markos University", "type": "public", "generation": 2, "region": "Amhara", "campus": "Main"},
    {"name": "Debre Tabor University", "type": "public", "generation": 3, "region": "Amhara", "campus": "Main"},
    {"name": "Woldia University", "type": "public", "generation": 3, "region": "Amhara", "campus": "Main"},
    {"name": "Injibara University", "type": "public", "generation": 4, "region": "Amhara", "campus": "Main"},
    {"name": "Debark University", "type": "public", "generation": 4, "region": "Amhara", "campus": "Main"},
    {"name": "Mekdela Amba University", "type": "public", "generation": 4, "region": "Amhara", "campus": "Main"},
    {"name": "Wollega University", "type": "public", "generation": 2, "region": "Oromia", "campus": "Nekemte"},
    {"name": "Madda Walabu University", "type": "public", "generation": 2, "region": "Oromia", "campus": "Robe"},
    {"name": "Arsi University", "type": "public", "generation": 3, "region": "Oromia", "campus": "Asella"},
    {"name": "Bule Hora University", "type": "public", "generation": 3, "region": "Oromia", "campus": "Main"},
    {"name": "Mettu University", "type": "public", "generation": 3, "region": "Oromia", "campus": "Main"},
    {"name": "Dembi Dollo University", "type": "public", "generation": 4, "region": "Oromia", "campus": "Main"},
    {"name": "Oda Bultum University", "type": "public", "generation": 4, "region": "Oromia", "campus": "Chiro"},
    {"name": "Salale University", "type": "public", "generation": 4, "region": "Oromia", "campus": "Fiche"},
    {"name": "Kotebe University of Education", "type": "public", "generation": 3, "region": "Addis Ababa", "campus": "Main"},
    {"name": "Ethiopian Civil Service University", "type": "public", "generation": 0, "region": "Addis Ababa", "campus": "Main"},
    {"name": "Adigrat University", "type": "public", "generation": 2, "region": "Tigray", "campus": "Main"},
    {"name": "Raya University", "type": "public", "generation": 4, "region": "Tigray", "campus": "Maichew"},
    {"name": "Jinka University", "type": "public", "generation": 4, "region": "South Ethiopia", "campus": "Main"},
    {"name": "Wolkite University", "type": "public", "generation": 3, "region": "Central Ethiopia", "campus": "Main"},
    {"name": "Wachemo University", "type": "public", "generation": 3, "region": "Central Ethiopia", "campus": "Hosaena"},
    {"name": "Werabe University", "type": "public", "generation": 4, "region": "Central Ethiopia", "campus": "Main"},
    {"name": "Mizan-Tepi University", "type": "public", "generation": 2, "region": "South West Ethiopia", "campus": "Mizan"},
    {"name": "Bonga University", "type": "public", "generation": 4, "region": "South West Ethiopia", "campus": "Main"},
    {"name": "Kebri Dehar University", "type": "public", "generation": 4, "region": "Somali", "campus": "Main"},
    {"name": "Samara University", "type": "public", "generation": 2, "region": "Afar", "campus": "Semera"},
    {"name": "Assosa University", "type": "public", "generation": 2, "region": "Benishangul-Gumuz", "campus": "Main"},
    {"name": "Gambella University", "type": "public", "generation": 3, "region": "Gambela", "campus": "Main"},
    {"name": "Dire Dawa University", "type": "public", "generation": 2, "region": "Dire Dawa", "campus": "Main"},
    {"name": "Unity University", "type": "private", "generation": 0, "region": "Addis Ababa", "campus": "Gerji"},
    {"name": "St. Mary's University", "type": "private", "generation": 0, "region": "Addis Ababa", "campus": "Mexico"},
    {"name": "Rift Valley University", "type": "private", "generation": 0, "region": "Oromia", "campus": "Adama"},
    {"name": "Admas University", "type": "private", "generation": 0, "region": "Addis Ababa", "campus": "Main"},
]

# Opening years from the World Bank industrial-park review (see calibration.yaml
# investment.park_openings). Debre Berhan added; Kombolcha and Hawassa corrected.
INDUSTRIAL_PARKS = [
    {"name": "Eastern Industrial Zone", "region": "Oromia", "opened": 2010},
    {"name": "Bole Lemi", "region": "Addis Ababa", "opened": 2014},
    {"name": "Hawassa Industrial Park", "region": "Sidama", "opened": 2016},
    {"name": "Kombolcha Industrial Park", "region": "Amhara", "opened": 2017},
    {"name": "Mekelle Industrial Park", "region": "Tigray", "opened": 2017},
    {"name": "Adama Industrial Park", "region": "Oromia", "opened": 2018},
    {"name": "Dire Dawa Industrial Park", "region": "Dire Dawa", "opened": 2018},
    {"name": "Debre Berhan Industrial Park", "region": "Amhara", "opened": 2019},
    {"name": "Jimma Industrial Park", "region": "Oromia", "opened": 2019},
    {"name": "Bahir Dar Industrial Park", "region": "Amhara", "opened": 2020},
]

SECTORS = sorted({f["sector"] for f in FIELDS} | {"Manufacturing", "Construction", "ICT", "Health", "Agriculture", "Finance", "Public administration", "Education"})


def shock_factor(region_name: str, year: int, institution: str | None = None) -> float:
    """University-operations factor (1.0 normal, 0.0 closed) from calibration.yaml.

    Institution overrides win over the region; COVID 2020 applies everywhere.
    These factors are estimates derived from dated, sourced events.
    """
    import calibration as C
    d = C.get("disruption")
    if institution and institution in d.get("institutions", {}):
        vals = d["institutions"][institution]
        if year in vals:
            return float(vals[year])
    vals = d.get("regions", {}).get(region_name, {})
    if year in vals:
        return float(vals[year])
    return float(d["covid_2020"]) if year == 2020 else 1.0


def esslce_pass_uplift(year: int) -> float:
    """Kept for compatibility; pass rates now come from calibration.yaml exam.pass_rate_pct."""
    return 0.0
