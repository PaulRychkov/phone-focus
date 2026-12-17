import { capitalize } from './format'

const HTTP_REASONS: Record<string, string> = {
  '400': 'Данные не прошли проверку бота',
  '401': 'Бот не принял токен',
  '403': 'Доступ запрещён, проверьте токен',
  '404': 'Адрес приёма не найден',
  '408': 'Бот не ответил вовремя',
  '413': 'Пакет слишком большой',
  '422': 'Данные не прошли проверку бота',
  '429': 'Бот просит подождать',
}

const NETWORK_REASONS: Array<[RegExp, string]> = [
  [/адрес сервера не задан/i, 'Адрес бота не задан'],
  [/chat_id не задан/i, 'ID чата не задан'],
  [/no such host|lookup|dns/i, 'Не найден адрес сервера'],
  [/connection refused|refused/i, 'Сервер не принимает подключения'],
  [/timeout|deadline exceeded|timed out/i, 'Сервер не ответил вовремя'],
  [/x509|certificate|tls/i, 'Сертификат сервера не принят'],
  [/securityexception|permission/i, 'Нет разрешения'],
  [/unreachable|no route|offline/i, 'Нет сети'],
  [/reset by peer|eof|broken pipe/i, 'Соединение оборвалось'],
]

const hasLatinWords = (text: string) => /[A-Za-z]{3,}/.test(text)

export function humanizeError(raw: string): string {
  const text = raw.trim()
  if (!text) return ''
  for (const [pattern, reason] of NETWORK_REASONS) {
    if (pattern.test(text)) return reason
  }
  const code = /\b([45]\d\d)\b/.exec(text)?.[1]
  if (code) {
    if (HTTP_REASONS[code]) return HTTP_REASONS[code]
    return code.startsWith('5') ? `На сервере ошибка, код ${code}` : `Сервер ответил кодом ${code}`
  }
  if (/[а-яё]/i.test(text) && !hasLatinWords(text)) return capitalize(text)
  return 'Технический сбой'
}

const TECHNICAL_TAILS = [/(отправка:|сервер ответил|ошибка:)\s*(.*)$/is, /[A-Za-z.]*(?:Exception|Error)\b.*$/s]

export function humanizeLogMessage(message: string): string {
  const text = message.replace(/chat_id/g, 'ID чата').replace(/^нет:\s*/i, 'Нужно исправить: ')
  const tail = TECHNICAL_TAILS.map((pattern) => pattern.exec(text)).find((found) => found && hasLatinWords(found[0]))
  if (!tail) return capitalize(text)
  const head = text.slice(0, tail.index).replace(/[:;,\s]+$/, '')
  const reason = humanizeError(tail[0])
  return capitalize(head ? `${head}: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : reason)
}
