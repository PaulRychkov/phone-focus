import { useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BatteryCharging,
  CheckCircle2,
  Clock,
  FileText,
  HelpCircle,
  ListChecks,
  Radio,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  XCircle,
  Zap,
} from 'lucide-react'
import {
  bridge,
  formatAgo,
  formatClock,
  formatDuration,
  readChecks,
  readDelivery,
  readLog,
  readSnapshot,
  readStatus,
  type AppUsage,
  type Check,
  type Delivery,
  type LogEntry,
  type Snapshot,
  type Status,
} from './bridge'
import CloseDialog, { type CloseQuestion } from './CloseDialog'

const CATEGORIES: Record<string, { name: string; color: string; distracting: boolean }> = {
  work: { name: 'Работа', color: '#007D9C', distracting: false },
  productivity: { name: 'Продуктивность', color: '#00ADD8', distracting: false },
  communication: { name: 'Общение', color: '#10B981', distracting: false },
  reading: { name: 'Чтение', color: '#5DC9E2', distracting: false },
  social: { name: 'Соцсети', color: '#EF4444', distracting: true },
  video: { name: 'Видео', color: '#F59E0B', distracting: true },
  games: { name: 'Игры', color: '#A855F7', distracting: true },
  other: { name: 'Прочее', color: '#94A3B8', distracting: false },
}

function categoryMeta(id: string) {
  return CATEGORIES[id] ?? CATEGORIES.other
}

function StatsCard({ snapshot }: { snapshot: Snapshot | null }) {
  const apps = snapshot?.today.apps ?? []
  const byCategory = new Map<string, number>()
  for (const a of apps) {
    byCategory.set(a.category, (byCategory.get(a.category) ?? 0) + a.foreground_seconds)
  }
  const rows = Array.from(byCategory.entries())
    .map(([id, seconds]) => ({ id, seconds, ...categoryMeta(id) }))
    .sort((x, y) => y.seconds - x.seconds)
  const max = rows.reduce((m, r) => Math.max(m, r.seconds), 0)
  const total = snapshot?.today.total_foreground_seconds ?? 0
  const distracting = rows.filter((r) => r.distracting).reduce((s, r) => s + r.seconds, 0)
  const topApps: AppUsage[] = [...apps].sort((a, b) => b.foreground_seconds - a.foreground_seconds).slice(0, 6)

  return (
    <Card title="Статистика за сегодня" icon={<BarChart3 className="h-5 w-5" />}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">
          Данных пока нет. Нажми «Замерить сейчас» или подожди ближайший замер.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-semibold text-ink">{formatDuration(total)}</span>
            <span className="text-sm text-muted">разблокировок: {snapshot?.today.unlocks ?? 0}</span>
          </div>
          <div className="text-sm text-muted">
            Отвлекающих: <span className="font-medium text-danger">{formatDuration(distracting)}</span>
            {total > 0 && ` (${Math.round((distracting / total) * 100)}%)`}
          </div>

          <div className="flex flex-col gap-2.5">
            {rows.map((r) => (
              <div key={r.id}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-ink">
                    <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: r.color }} />
                    {r.name}
                  </span>
                  <span className="text-muted">{formatDuration(r.seconds)}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${max > 0 ? (r.seconds / max) * 100 : 0}%`, backgroundColor: r.color }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 pt-3">
            <div className="mb-2 text-sm font-medium text-ink">Приложения</div>
            <div className="flex flex-col gap-1.5">
              {topApps.map((a) => (
                <div key={a.package} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 truncate text-ink">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: categoryMeta(a.category).color }}
                    />
                    <span className="truncate">{a.label}</span>
                  </span>
                  <span className="shrink-0 text-muted">{formatDuration(a.foreground_seconds)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}

function OptionRow({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string
  hint: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 py-3">
      <input
        type="checkbox"
        className="mt-1 h-5 w-5 shrink-0 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="block text-ink">{title}</span>
        <span className="block text-sm text-muted">{hint}</span>
      </span>
    </label>
  )
}

function formatCursor(ms: number): string {
  if (!ms) return 'лента ещё не отправлялась'
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `последнее событие ${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function CollectCard({ status, onChanged }: { status: Status; onChanged: () => void }) {
  const set = (name: 'events' | 'media' | 'health', value: boolean) => {
    bridge.setOption(name, value)
    onChanged()
  }
  return (
    <Card title="Что собирать" icon={<ListChecks className="h-5 w-5" />}>
      <div className="divide-y divide-slate-100">
        <OptionRow
          title="Все события телефона"
          hint={`Каждое открытие приложения, экран, разблокировки — с точным временем. При первом запуске догружаются 7 дней. ${formatCursor(status.eventsCursor)}`}
          checked={status.collectEvents}
          onChange={(v) => set('events', v)}
        />
        <OptionRow
          title="Что играет: YouTube и другие плееры"
          hint="Название видео или трека, канал, начало и пауза. Нужен доступ к уведомлениям."
          checked={status.collectMedia}
          onChange={(v) => set('media', v)}
        />
        {status.collectMedia && !status.notificationAccess && (
          <p className="py-3 text-sm text-muted">
            Если Android пишет «Ограниченная настройка»: открой{' '}
            <button className="text-primary-dark underline" onClick={bridge.openAppDetails}>
              сведения о приложении
            </button>
            , меню ⋮ → «Разрешить ограниченные настройки», затем снова «Выдать».
          </p>
        )}
        <OptionRow
          title="Сон, тренировки и показатели тела"
          hint="Из Health Connect: туда их пишет Mi Fitness. Точное время сна с фазами и каждой тренировки, 7 дней назад; вес, рост, жир и другие показатели тела с датой и временем. Шаги и пульс читаются только для проверки, что браслет вообще пишет в Health Connect."
          checked={status.collectHealth}
          onChange={(v) => set('health', v)}
        />
        {status.collectHealth && (
          <p className="py-3 text-sm text-muted">
            В Mi Fitness: «Профиль» → «Сторонние данные» → Health Connect → «Подключить» и разрешить запись сна,
            тренировок, веса и роста.
          </p>
        )}
      </div>
    </Card>
  )
}

function AppCard({ status, onChanged, onAsk }: { status: Status; onChanged: () => void; onAsk: (q: CloseQuestion) => void }) {
  const outline = 'rounded-card border px-3 py-1.5 text-sm transition'
  return (
    <Card title="Приложение" icon={<Activity className="h-5 w-5" />}>
      <div className="divide-y divide-slate-100">
        <div className="flex items-center gap-3 py-3">
          <BatteryCharging className={`h-5 w-5 ${status.mode === 'on' ? 'text-success' : 'text-muted'}`} />
          <span>{status.mode === 'on' ? 'Сбор включён и работает в фоне' : 'Сбор выключен'}</span>
        </div>
        <label className="flex cursor-pointer items-start gap-3 py-3">
          <input
            type="checkbox"
            data-testid="no-self-restore"
            className="mt-1 h-5 w-5 shrink-0 accent-primary"
            checked={!status.selfRestore}
            onChange={(e) => {
              bridge.setSelfRestore(!e.target.checked)
              onChanged()
            }}
          />
          <span>
            <span className="block text-ink">Не самовосстанавливать</span>
            <span className="block text-sm text-muted">
              {status.selfRestore
                ? 'Сейчас приложение работает всегда: если его закрыть, смахнуть или выгрузить, оно включится само.'
                : 'При закрытии появится вопрос. После подтверждения приложение само не вернётся, а данные продолжат собираться.'}
            </span>
          </span>
        </label>
        <div className="flex flex-wrap gap-2 pt-3">
          <button
            data-testid="app-close"
            className={`${outline} border-primary text-primary-dark hover:bg-primary-light/10`}
            onClick={() => (status.selfRestore ? bridge.closeApp() : onAsk('close'))}
          >
            Закрыть
          </button>
          <button
            data-testid="app-exit"
            className={`${outline} border-danger text-danger hover:bg-danger hover:text-white`}
            onClick={() => onAsk('exit')}
          >
            Выключить полностью
          </button>
        </div>
      </div>
    </Card>
  )
}

function CheckIcon({ state }: { state: Check['state'] }) {
  if (state === 'ok') return <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
  if (state === 'missing') return <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
  if (state === 'warn') return <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-primary-dark" />
  return <HelpCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted" />
}

function ChecksCard({ checks, onChanged }: { checks: Check[]; onChanged: () => void }) {
  const problems = checks.filter((c) => c.state === 'missing' || c.state === 'warn').length
  return (
    <Card title="Разрешения и доступы" icon={<ShieldCheck className="h-5 w-5" />}>
      <p className="mb-1 text-sm text-muted">
        {checks.length === 0
          ? 'Проверка доступна только на телефоне.'
          : problems === 0
            ? 'Всё выдано. Список перепроверяется при каждом открытии приложения и каждом замере.'
            : `Нужно поправить: ${problems}. Список перепроверяется при каждом открытии приложения и каждом замере.`}
      </p>
      <div className="divide-y divide-slate-100">
        {checks.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-4 py-3">
            <div className="flex items-start gap-3">
              <CheckIcon state={c.state} />
              <div>
                <div className="text-ink">
                  {c.title}
                  {c.required && c.state !== 'ok' && <span className="ml-1 text-xs text-danger">обязательно</span>}
                </div>
                <div
                  className={
                    c.state === 'missing' ? 'text-sm text-danger' : c.state === 'warn' ? 'text-sm text-primary-dark' : 'text-sm text-muted'
                  }
                >
                  {c.detail}
                </div>
              </div>
            </div>
            {c.action && c.state !== 'ok' && (
              <button
                onClick={() => {
                  bridge.openCheck(c.id)
                  window.setTimeout(onChanged, 1500)
                }}
                className="shrink-0 rounded-card border border-primary px-3 py-1.5 text-sm text-primary-dark transition hover:bg-primary-light/10"
              >
                {c.action}
              </button>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

const DELIVERY_NAMES: Record<string, string> = {
  'phone.usage.snapshot': 'Замеры экрана',
  'phone.activity.events': 'Лента событий',
  'phone.app.heartbeat': 'Сигнал «приложение работает»',
}

const COLLECT_NAMES: Record<string, string> = {
  usage: 'Экран и приложения',
  events: 'События телефона',
  media: 'Что играет',
  sleep: 'Сон',
  workout: 'Тренировки',
}

function DeliveryCard({ delivery }: { delivery: Delivery | null }) {
  if (!delivery) return null
  const sent = Object.entries(delivery.delivered)
  const got = Object.entries(delivery.collected)
  return (
    <Card title="Связь с ботом" icon={<Radio className="h-5 w-5" />}>
      <div className="flex flex-col gap-3 text-sm">
        {!delivery.configured && (
          <p className="text-danger">Адрес бота или chat_id не задан — данные копятся на телефоне.</p>
        )}
        {delivery.last_error && (
          <p className="text-danger">
            Последняя ошибка ({formatAgo(delivery.last_error_at)}): {delivery.last_error}
          </p>
        )}
        <div className="flex justify-between">
          <span className="text-muted">Сигнал боту</span>
          <span className={delivery.last_heartbeat_error ? 'text-danger' : 'text-ink'}>
            {delivery.last_heartbeat_error ? `ошибка: ${delivery.last_heartbeat_error}` : formatAgo(delivery.last_heartbeat_at)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted">В очереди</span>
          <span className="text-ink">{delivery.pending}</span>
        </div>
        <div className="border-t border-slate-100 pt-3">
          <div className="mb-1.5 font-medium text-ink">Последняя доставка</div>
          {sent.length === 0 ? (
            <p className="text-muted">Ещё ничего не дошло до бота.</p>
          ) : (
            sent.map(([type, ms]) => (
              <div key={type} className="flex justify-between">
                <span className="text-muted">{DELIVERY_NAMES[type] ?? type}</span>
                <span className="text-ink">{formatAgo(ms)}</span>
              </div>
            ))
          )}
        </div>
        <div className="border-t border-slate-100 pt-3">
          <div className="mb-1.5 font-medium text-ink">Последний сбор</div>
          {got.length === 0 ? (
            <p className="text-muted">Сбор ещё не запускался.</p>
          ) : (
            got.map(([kind, ms]) => (
              <div key={kind} className="flex justify-between">
                <span className="text-muted">{COLLECT_NAMES[kind] ?? kind}</span>
                <span className="text-ink">{formatAgo(ms)}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </Card>
  )
}

function LogCard({ tick }: { tick: number }) {
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [limit, setLimit] = useState(50)
  const [entries, setEntries] = useState<LogEntry[]>([])
  useEffect(() => {
    setEntries(readLog(limit, onlyProblems ? 'warn' : 'info').reverse())
  }, [tick, limit, onlyProblems])
  const color = (level: LogEntry['level']) =>
    level === 'error' ? 'text-danger' : level === 'warn' ? 'text-primary-dark' : 'text-ink'
  return (
    <Card title="Журнал работы" icon={<FileText className="h-5 w-5" />}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            className="h-4 w-4 accent-primary"
            checked={onlyProblems}
            onChange={(e) => setOnlyProblems(e.target.checked)}
          />
          только проблемы
        </label>
        <button
          onClick={bridge.shareLog}
          className="flex items-center gap-1.5 rounded-card border border-slate-300 px-3 py-1.5 text-sm text-muted transition hover:border-primary hover:text-primary-dark"
        >
          <Share2 className="h-4 w-4" />
          Отправить журнал
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-muted">Записей пока нет.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {entries.map((e, i) => (
            <div key={`${e.t}-${i}`} className="text-sm leading-snug">
              <span className="text-muted">{formatClock(e.t)} · {e.area}</span>
              <div className={`whitespace-pre-wrap break-words ${color(e.level)}`}>{e.msg}</div>
            </div>
          ))}
          {entries.length >= limit && (
            <button className="mt-1 text-sm text-primary-dark underline" onClick={() => setLimit(limit + 100)}>
              Показать ещё
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

function Card({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-card bg-surface p-5 shadow-sm ring-1 ring-slate-200">
      <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-ink">
        <span className="text-primary-dark">{icon}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

export default function App() {
  const [status, setStatus] = useState<Status>(readStatus)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(readSnapshot)
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [chat, setChat] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [checks, setChecks] = useState<Check[]>(readChecks)
  const [delivery, setDelivery] = useState<Delivery | null>(readDelivery)
  const [tick, setTick] = useState(0)
  const [question, setQuestion] = useState<CloseQuestion | null>(null)

  const refresh = () => {
    const next = readStatus()
    setStatus(next)
    setSnapshot(readSnapshot())
    setChecks(readChecks())
    setDelivery(readDelivery())
    setTick((t) => t + 1)
    return next
  }

  useEffect(() => {
    const initial = refresh()
    setUrl(initial.url)
    setToken(initial.token)
    setChat(initial.chat)
    window.refresh = () => refresh()
    window.askClose = () => setQuestion('close')
    const timer = window.setInterval(refresh, 5000)
    return () => window.clearInterval(timer)
  }, [])

  const input =
    'w-full rounded-card border border-slate-300 px-3 py-2 text-ink outline-none transition focus:border-primary'

  return (
    <div className="min-h-screen bg-canvas px-5 py-8 font-sans text-ink">
      {question && <CloseDialog question={question} onDone={() => setQuestion(null)} />}
      <div className="mx-auto flex max-w-md flex-col gap-5">
        <header>
          <h1 className="text-2xl font-semibold">
            Focus <span className="text-sm font-normal text-muted">{status.version ?? ''}</span>
          </h1>
          <p className="text-sm text-muted">Замер использования приложений раз в 10 минут</p>
        </header>

        <AppCard status={status} onChanged={refresh} onAsk={setQuestion} />

        <ChecksCard checks={checks} onChanged={refresh} />

        <CollectCard status={status} onChanged={refresh} />

        <Card title="Куда отправлять" icon={<Send className="h-5 w-5" />}>
          <div className="flex flex-col gap-3">
            <input
              className={input}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setSaved(false)
              }}
              placeholder="https://host:8083"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <input
              className={input}
              value={token}
              onChange={(e) => {
                setToken(e.target.value)
                setSaved(false)
              }}
              placeholder="Токен доступа"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <input
              className={input}
              value={chat}
              onChange={(e) => {
                setChat(e.target.value.replace(/[^\d-]/g, ''))
                setSaved(false)
              }}
              placeholder="chat_id"
              inputMode="numeric"
            />
            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  bridge.save(url, token, chat)
                  setSaved(true)
                  refresh()
                }}
                className="rounded-card bg-primary px-4 py-2 font-medium text-white transition hover:bg-primary-dark"
              >
                Сохранить
              </button>
              {saved && <span className="text-sm text-success">сохранено</span>}
            </div>
            <p className="text-sm text-muted">
              Пока адрес пустой, замеры копятся на телефоне и уйдут, как только адрес появится.
            </p>
          </div>
        </Card>

        <DeliveryCard delivery={delivery} />

        <StatsCard snapshot={snapshot} />

        <Card title="Последний замер" icon={<Clock className="h-5 w-5" />}>
          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink">{status.summary}</pre>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-sm text-muted">В очереди на отправку: {status.pending}</span>
            <div className="flex items-center gap-2">
              <button
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  bridge.sampleNow()
                  window.setTimeout(() => {
                    refresh()
                    setBusy(false)
                  }, 1500)
                }}
                className="flex items-center gap-1.5 rounded-card bg-primary px-3 py-1.5 text-sm text-white transition hover:bg-primary-dark disabled:opacity-60"
              >
                <Zap className="h-4 w-4" />
                {busy ? 'Замеряю…' : 'Замерить сейчас'}
              </button>
              <button
                onClick={refresh}
                className="flex items-center gap-1.5 rounded-card border border-slate-300 px-3 py-1.5 text-sm text-muted transition hover:border-primary hover:text-primary-dark"
              >
                <RefreshCw className="h-4 w-4" />
                Обновить
              </button>
            </div>
          </div>
        </Card>

        <Card title="Чтобы система не выгружала сбор" icon={<BatteryCharging className="h-5 w-5" />}>
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm leading-relaxed text-muted">
            <li>Разрешить автозапуск приложения.</li>
            <li>Батарея — «Не оптимизировать», отключить глубокую оптимизацию и оптимизацию в режиме сна.</li>
            <li>Закрепить приложение в списке недавних.</li>
            <li>На OnePlus настройка батареи иногда возвращается сама — проверяйте её здесь.</li>
            <li>Не нажимать «Остановить» в сведениях о приложении: после этого Android не будит его до ручного запуска.</li>
          </ol>
        </Card>

        <LogCard tick={tick} />
      </div>
    </div>
  )
}
