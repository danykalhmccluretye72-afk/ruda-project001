import type { GeoHistoryEntry } from '@/lib/geology/data'
import { formatDateTime } from '@/lib/geology/model'
import { SectionCard } from '@/components/geology/geo-ui'

export function BlockHistory({ entries }: { entries: GeoHistoryEntry[] }) {
  return (
    <SectionCard title="История изменений">
      {entries.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">Изменений пока нет.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                {['Дата и время', 'Пользователь', 'Действие', 'Этап', 'Поле', 'Было', 'Стало'].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">{formatDateTime(e.at)}</td>
                  <td className="px-4 py-2.5">{e.userName}</td>
                  <td className="px-4 py-2.5">{e.action}</td>
                  <td className="px-4 py-2.5 tabular-nums">{e.stage ? `п.${e.stage}` : '—'}</td>
                  <td className="px-4 py-2.5">{e.field ?? '—'}</td>
                  <td className="max-w-56 px-4 py-2.5 text-muted-foreground break-words">{e.oldValue ?? '—'}</td>
                  <td className="max-w-56 px-4 py-2.5 break-words">{e.newValue ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  )
}
