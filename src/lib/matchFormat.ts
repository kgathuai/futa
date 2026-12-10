/**
 * Match length formatting.
 *
 * Most sports are played for a fixed time ("90 min"). Pool is played to a
 * target instead: a friendly is a race to a set number of racks, not a clock.
 */

/** Sports whose match length is expressed as "race to N" instead of minutes. */
export const RACE_SPORTS = ['Pool Table'] as const

export const DEFAULT_RACE_TO = 5

/** Sports decided over sets rather than a clock. */
export const SET_SPORTS = ['Volleyball', 'Tennis', 'Paddle Tennis', 'Table Tennis'] as const

export const DEFAULT_SETS = 3
export const SET_OPTIONS = [1, 3, 5, 7]

export const isSetSport = (sport?: string | null) =>
  SET_SPORTS.includes((sport ?? '').trim() as (typeof SET_SPORTS)[number])

export const isValidSets = (value: number) =>
  Number.isInteger(value) && value >= 1 && value <= 7 && value % 2 === 1

/** Racks a player/team can race to. Kept small — these are social friendlies. */
// Pool is raced to an odd number of racks so a match can't finish level.
export const RACE_TO_OPTIONS = [1, 3, 5, 7, 9, 11, 13, 15]
export const RACE_TO_HINT = 'Odd numbers only: 1, 3, 5 … 15.'
export const isValidRaceTo = (value: number) =>
  Number.isInteger(value) && value >= 1 && value <= 15 && value % 2 === 1

export const isRaceSport = (sport?: string | null) =>
  RACE_SPORTS.includes((sport ?? '').trim() as (typeof RACE_SPORTS)[number])

/**
 * Human-readable match length: "Race to 5" for pool, "90 min" otherwise.
 * Returns an empty string when there is nothing sensible to show.
 */
export function formatMatchLength(match: {
  sport?: string | null
  raceTo?: number | null
  sets?: number | null
  durationMinutes?: number | null
}) {
  if (isRaceSport(match.sport)) {
    return `Race to ${match.raceTo && match.raceTo > 0 ? match.raceTo : DEFAULT_RACE_TO}`
  }

  if (isSetSport(match.sport)) {
    return `${match.sets && match.sets > 0 ? match.sets : DEFAULT_SETS} sets`
  }

  return match.durationMinutes ? `${match.durationMinutes} min` : ''
}


/** Local `datetime-local` value (YYYY-MM-DDTHH:mm) for a date or ISO string. */
export const toDateTimeInputValue = (value: string | Date) => {
  const date = value instanceof Date ? value : new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return ''
  }
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
