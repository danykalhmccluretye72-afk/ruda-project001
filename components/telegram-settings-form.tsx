'use client'

import { useActionState } from 'react'
import type { ActionState } from '@/app/actions'
import { updateTelegramSettings } from '@/app/telegram-actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useActionToast } from '@/hooks/use-action-toast'
import type { TelegramSettingsView } from '@/lib/telegram/config'

const DEFAULT_API = 'https://api.telegram.org'

export function TelegramSettingsForm({ settings }: { settings: TelegramSettingsView }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(updateTelegramSettings, null)
  useActionToast(state)

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={settings.enabled}
          className="size-4 accent-primary"
        />
        Публиковать отчёт в начале каждой смены
      </label>

      <div className="flex flex-col gap-2">
        <Label htmlFor="tg-token">Токен бота</Label>
        <Input
          id="tg-token"
          name="token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          placeholder={settings.hasToken ? `сохранён (${settings.tokenHint})` : '123456789:AA…'}
          className="font-mono"
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          {settings.hasToken
            ? `Оставьте пустым, чтобы не менять${settings.tokenFromEnv ? ' (сейчас берётся из .env)' : ''}.`
            : 'Выдаёт @BotFather командой /newbot.'}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="tg-chat">ID чата</Label>
          <Input
            id="tg-chat"
            name="chatId"
            defaultValue={settings.chatId}
            maxLength={64}
            spellCheck={false}
            placeholder="-1001234567890"
            className="font-mono"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="tg-thread">ID темы (необязательно)</Label>
          <Input
            id="tg-thread"
            name="threadId"
            defaultValue={settings.threadId}
            inputMode="numeric"
            maxLength={20}
            placeholder="для форумов"
            className="font-mono"
          />
        </div>
      </div>

      <div className="flex max-w-60 flex-col gap-2">
        <Label htmlFor="tg-delay">Задержка после начала смены, мин</Label>
        <Input
          id="tg-delay"
          name="delayMin"
          type="number"
          min={0}
          max={120}
          step={1}
          defaultValue={settings.delayMin}
          className="font-mono"
        />
      </div>

      <fieldset className="flex flex-col gap-4 border-t border-border pt-4">
        <legend className="pt-4 text-sm font-medium">Соединение</legend>

        <div className="flex flex-col gap-2">
          <Label htmlFor="tg-proxy">Прокси (необязательно)</Label>
          <Input
            id="tg-proxy"
            name="proxyUrl"
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={500}
            placeholder={settings.hasProxy ? `сохранён (${settings.proxyHint})` : 'socks5://user:pass@host:1080'}
            className="font-mono"
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Поддерживаются socks5://, http:// и https://.{' '}
            {settings.hasProxy
              ? `Оставьте пустым, чтобы не менять${settings.proxyFromEnv ? ' (сейчас берётся из .env)' : ''}.`
              : 'Используйте только свой или корпоративный прокси.'}
          </p>
          {settings.hasProxy && !settings.proxyFromEnv ? (
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" name="clearProxy" className="size-4 accent-primary" />
              Удалить прокси и подключаться напрямую
            </label>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="tg-api">Адрес API</Label>
          <Input
            id="tg-api"
            name="apiUrl"
            type="url"
            defaultValue={settings.apiUrl === DEFAULT_API ? '' : settings.apiUrl}
            maxLength={300}
            spellCheck={false}
            placeholder={DEFAULT_API}
            className="font-mono"
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Для собственного ретранслятора (например, Cloudflare Worker). Пусто — {DEFAULT_API}.
          </p>
        </div>
      </fieldset>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Сохранение…' : 'Сохранить'}
        </Button>
      </div>
    </form>
  )
}
