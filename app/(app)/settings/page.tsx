import { LoaderSettings } from '@/components/loader-settings'
import { PageHeader } from '@/components/page-header'
import { StockpileSettings } from '@/components/stockpile-settings'
import { SurveyJournal } from '@/components/survey-journal'
import { TelegramSettingsSection } from '@/components/telegram-settings-section'
import { getBalances, getLoaders, getStockpileAdjustments } from '@/lib/queries'
import { requireOperatorPage } from '@/lib/session'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const user = await requireOperatorPage()
  const [loaders, piles, surveys] = await Promise.all([getLoaders(), getBalances(), getStockpileAdjustments()])

  return (
    <>
      <PageHeader
        title="Настройки"
        description="Погрузчики и вес ковша, исходные остатки и содержание золота по штабелям. Время — Хабаровск (UTC+10)."
      />
      <div className="flex min-w-0 flex-col gap-6">
        <div className="max-w-xl">
          <LoaderSettings loaders={loaders} />
        </div>
        <StockpileSettings stockpiles={piles} />
        <SurveyJournal entries={surveys} />
        {user.role === 'admin' ? <TelegramSettingsSection /> : null}
      </div>
    </>
  )
}
