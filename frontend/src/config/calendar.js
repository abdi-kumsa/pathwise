/**
 * Ethiopian calendar (E.C.) labels for the data years.
 *
 * The tables use the Gregorian year in which most of the academic year falls:
 * 2025 = 2024/25 = 2017 E.C. (the E.C. year starts on 11 Meskerem, i.e.
 * 11 September). So E.C. = Gregorian - 8 for every data year, and the national
 * exam sat in mid-2025 is the "2017 E.C." exam, as the Ministry names it.
 */
export const ecYear = (y) => (y == null ? null : Number(y) - 8)

/** "2018 E.C." */
export const ecLabel = (y) => (y == null ? '—' : `${ecYear(y)} E.C.`)

/** "2018 E.C. (2025/26)" — E.C. first, the Gregorian academic year after it. */
export const ecFull = (y) => (y == null ? '—' : `${ecYear(y)} E.C. (${Number(y) - 1}/${String(y).slice(2)})`)

/** Short axis tick: "2018" in E.C. */
export const ecTick = (y) => String(ecYear(y))
