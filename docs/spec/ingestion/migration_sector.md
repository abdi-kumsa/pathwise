# migration_sector

**Serves:** M2.C9 Labour-force demographics and migration (sector split)  
**Collection priority:** see M2.C9  
**Intended source:** IOM / ESS (estimate until ingested)  
**Refresh cadence:** annual  
**Currency / units:** ETB where monetary; counts of people otherwise.  
**Provenance:** generated files are `simulated`. A real file can replace
`data/ethiopia/migration_sector.parquet` without changing service code if these
columns and keys are preserved.

## Keys

`region`, `sector`, `year` (2016–2026). Sector totals per region and year equal
the `skilled_emigration_count` and `return_migration_count` in
`labour_demographics`.

## Columns

- `skilled_emigration_count` — skilled emigrants by sector of training (M2.C9.V3 split by sector)
- `returnee_employment_count` — returning migrants working in the sector (M2.C9.V6)
- `returnee_investment_etb` — investment by returnees in the sector (M2.C9.V7)

## Replacement rule

Replace the whole file; keep the keys and column names above. Mark official
rows with `provenance: official` and a `source` column.
