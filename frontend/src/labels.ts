import type { CheckState, LogLevel } from './bridge'

export const CATEGORY_NAMES: Record<string, string> = {
  work: 'Работа',
  productivity: 'Продуктивность',
  communication: 'Общение',
  reading: 'Чтение',
  social: 'Соцсети',
  video: 'Видео',
  games: 'Игры',
  other: 'Прочее',
}

export const DISTRACTING_CATEGORIES = new Set(['social', 'video', 'games'])

export const DELIVERY_NAMES: Record<string, string> = {
  'phone.usage.snapshot': 'Замеры экрана',
  'phone.activity.events': 'Лента событий',
  'phone.app.heartbeat': 'Сигнал «приложение работает»',
}

export const COLLECT_NAMES: Record<string, string> = {
  usage: 'Экран и приложения',
  events: 'События телефона',
  media: 'Что играет',
  sleep: 'Сон',
  workout: 'Тренировки',
  body: 'Показатели тела',
}

export const LOG_AREA_NAMES: Record<string, string> = {
  send: 'Отправка',
  collect: 'Сбор',
  usage: 'Экран',
  perm: 'Разрешения',
  health: 'Health Connect',
  service: 'Служба',
  exit: 'Остановки',
  crash: 'Сбой',
  window: 'Окно',
  cycle: 'Замер',
  alarm: 'Будильник',
  watchdog: 'Сторож',
  boot: 'Запуск',
  heartbeat: 'Связь с ботом',
  config: 'Настройки',
  media: 'Что играет',
}

export const LOG_LEVEL_WORDS: Record<LogLevel, string> = {
  info: '',
  warn: 'Предупреждение',
  error: 'Ошибка',
}

export const CHECK_STATE_WORDS: Record<CheckState, string> = {
  ok: 'В порядке',
  missing: 'Нужно исправить',
  warn: 'Желательно исправить',
  unknown: 'Проверьте вручную',
}

export const categoryName = (id: string) => CATEGORY_NAMES[id] ?? CATEGORY_NAMES.other
export const areaName = (area: string) => LOG_AREA_NAMES[area] ?? 'Приложение'
export const deliveryName = (type: string) => DELIVERY_NAMES[type] ?? 'Другие данные'
export const collectName = (kind: string) => COLLECT_NAMES[kind] ?? 'Другие данные'
