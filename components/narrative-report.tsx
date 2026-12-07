import type { Narrative, NarrativeTone } from '@/lib/shift-narrative'
import { cn } from '@/lib/utils'

const TONE: Record<NarrativeTone, string> = {
  ok: 'text-primary',
  warn: 'text-destructive',
  muted: 'text-muted-foreground',
}

export function NarrativeReport({ report }: { report: Narrative }) {
  return (
    <article className="flex flex-col gap-8">
      {report.groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="flex flex-col gap-5">
          <h2 className="border-b border-border pb-2 text-lg font-semibold text-balance">{g.title}</h2>
          {g.sections.map((s) => (
            <div key={s.title} className="flex flex-col gap-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.title}</h3>
              <ul className="flex flex-col gap-1">
                {s.lines.map((l, i) => (
                  <li
                    key={i}
                    className={cn('text-sm leading-relaxed text-pretty', l.indent && 'pl-5', l.tone && TONE[l.tone])}
                  >
                    {l.indent ? <span aria-hidden="true">{'· '}</span> : null}
                    {l.text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </article>
  )
}
