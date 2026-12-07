'use client'

import { ChevronLeft, ChevronRight, Printer } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { shiftDateOffset } from '@/lib/shift'

export function DayPicker({
  path,
  value,
  today,
  query = '',
}: {
  path: string
  value: string
  today: string
  query?: string
}) {
  const router = useRouter()
  const href = (date: string) => `${path}?date=${date}${query}`

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Button asChild variant="outline" size="icon" aria-label="Предыдущие сутки">
        <Link href={href(shiftDateOffset(value, -1))}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Link>
      </Button>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="report-date" className="text-xs text-muted-foreground">
          Дата
        </Label>
        <Input
          id="report-date"
          type="date"
          className="w-40"
          value={value}
          onChange={(e) => e.target.value && router.push(href(e.target.value))}
        />
      </div>
      <Button asChild variant="outline" size="icon" aria-label="Следующие сутки">
        <Link href={href(shiftDateOffset(value, 1))}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </Button>
      {value !== today ? (
        <Button asChild variant="ghost">
          <Link href={href(today)}>Сегодня</Link>
        </Button>
      ) : null}
    </div>
  )
}

export function reportQuery({ hideArchive, showHistorical }: { hideArchive: boolean; showHistorical: boolean }) {
  return `${hideArchive ? '' : '&archive=1'}${showHistorical ? '&hist=1' : ''}`
}

export function ArchiveToggle({
  path,
  date,
  hideArchive,
  showHistorical = false,
}: {
  path: string
  date: string
  hideArchive: boolean
  showHistorical?: boolean
}) {
  const router = useRouter()
  const go = (next: { hideArchive: boolean; showHistorical: boolean }) =>
    router.push(`${path}?date=${date}${reportQuery(next)}`)
  const box = 'flex h-9 cursor-pointer items-center gap-2 rounded-md border border-input px-3 text-sm'
  return (
    <>
      <label className={box}>
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={hideArchive}
          onChange={(e) => go({ hideArchive: e.target.checked, showHistorical })}
        />
        Без архивных штабелей
      </label>
      <label className={box}>
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={showHistorical}
          onChange={(e) => go({ hideArchive, showHistorical: e.target.checked })}
        />
        С историческими штабелями
      </label>
    </>
  )
}

export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer className="size-4" aria-hidden="true" />
      Печать
    </Button>
  )
}
