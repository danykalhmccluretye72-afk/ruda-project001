import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const tonFormatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

/** Округлённый ноль из-за погрешности float (−0,04 → «−0,0») показываем как «0,0». */
export function noNegativeZero(value: number, digits: number) {
  const factor = 10 ** digits
  const rounded = Math.round(value * factor) / factor
  return rounded === 0 ? 0 : rounded
}

export function toFixedSafe(value: number, digits: number) {
  return noNegativeZero(value, digits).toFixed(digits)
}

export function formatTons(value: number) {
  return tonFormatter.format(noNegativeZero(value, 1))
}

/** Движение массы с учётом знака: «+1 200,0», «−350,0». */
export function formatSignedTons(value: number) {
  const rounded = noNegativeZero(value, 1)
  if (rounded > 0) return `+${formatTons(rounded)}`
  if (rounded < 0) return `−${formatTons(-rounded)}`
  return formatTons(0)
}

/**
 * Правило сайта: приход — зелёный шрифт, расход — красный, ноль — приглушённый.
 * Передавайте значение с тем знаком, который видит пользователь (подача и отгрузка — со знаком минус).
 * Сохраняется при любых редизайнах, в том числе unslop.
 */
export function movementTone(value: number) {
  const rounded = noNegativeZero(value, 1)
  if (rounded > 0) return 'text-success'
  if (rounded < 0) return 'text-destructive'
  return 'text-muted-foreground'
}

const dateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Vladivostok',
})

export function formatDateTime(value: Date | string) {
  return dateTimeFormatter.format(new Date(value))
}

const gradeFormatter = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatGrade(value: number) {
  return gradeFormatter.format(noNegativeZero(value, 2))
}

const metalFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

export function formatMetal(grams: number) {
  return metalFormatter.format(noNegativeZero(grams, 0))
}

const percentFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

export function formatPercent(value: number) {
  return `${percentFormatter.format(value)}%`
}
