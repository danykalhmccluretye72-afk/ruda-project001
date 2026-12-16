export type Role = 'admin' | 'user' | 'kirankan' | 'loader' | 'info' | 'geologist'

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Администратор',
  user: 'Оператор',
  kirankan: 'Оператор Киранкан',
  loader: 'Погрузчик',
  info: 'Инфо',
  geologist: 'Геолог',
}

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: 'Администратор — всё, включая погрузчики и пользователей',
  user: 'Оператор — ввод данных и управление штабелями Перевального',
  kirankan: 'Оператор Киранкан — остатки и управление штабелями Киранкана',
  loader: 'Погрузчик — только задание шихты ковшами на текущую смену',
  info: 'Инфо — только просмотр остатков',
  geologist: 'Геолог — раздел «Геология»: эксплуатационные блоки и содержания',
}

/** Контроль эксплуатационных блоков — только для роли «Геолог». */
export function canUseGeologyBlocks(role: Role) {
  return role === 'geologist'
}

/** Ввод данных и управление штабелями Перевального. */
export function canEdit(role: Role) {
  return role === 'user' || role === 'admin'
}

/** Управление штабелями Киранкана. */
export function canManageKirankan(role: Role) {
  return role === 'kirankan' || role === 'admin'
}

/** Исполнение задания шихты ковшами (вкладка «Погрузчик»). */
export function canUseLoaderConsole(role: Role) {
  return role === 'loader' || role === 'user' || role === 'admin'
}

/** Маркшейдерские корректировки масс — скрыты от роли «Инфо». */
export function canViewSurvey(role: Role) {
  return role !== 'info'
}

export function normalizeRole(value: unknown): Role {
  return value === 'admin' ||
    value === 'info' ||
    value === 'kirankan' ||
    value === 'loader' ||
    value === 'geologist'
    ? value
    : 'user'
}
