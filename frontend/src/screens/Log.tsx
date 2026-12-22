import { useEffect, useState } from 'react'
import { Share2 } from 'lucide-react'
import { bridge, readLog, type LogEntry } from '../bridge'
import { dayKey, formatDay, formatTime } from '../format'
import { humanizeLogMessage } from '../humanize'
import type { FocusData } from '../hooks/useFocusData'
import { areaName, LOG_LEVEL_WORDS } from '../labels'
import { Button, Dot, Empty, Section, Segmented } from '../ui'

const FIRST_PAGE = 50
const NEXT_PAGE = 100

type Filter = 'all' | 'problems'

interface DayGroup {
  key: string
  at: string
  entries: LogEntry[]
}

function groupByDay(entries: LogEntry[]): DayGroup[] {
  const groups: DayGroup[] = []
  for (const entry of entries) {
    const key = dayKey(entry.t)
    const last = groups[groups.length - 1]
    if (last?.key === key) last.entries.push(entry)
    else groups.push({ key, at: entry.t, entries: [entry] })
  }
  return groups
}

function Entry({ entry }: { entry: LogEntry }) {
  const word = LOG_LEVEL_WORDS[entry.level]
  return (
    <div role="listitem" data-testid="log-entry" className="flex gap-3 border-t border-hairline px-4 py-3 first:border-t-0">
      <span className="w-12 shrink-0 pt-0.5 text-secondary text-muted">{formatTime(entry.t)}</span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-body">{humanizeLogMessage(entry.msg)}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-secondary text-muted">
          <span>{areaName(entry.area)}</span>
          {word && (
            <span className="inline-flex items-center gap-2 font-medium text-ink">
              <Dot tone={entry.level === 'error' ? 'bad' : 'warn'} />
              {word}
            </span>
          )}
        </p>
      </div>
    </div>
  )
}

export function Log({ data }: { data: FocusData }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [limit, setLimit] = useState(FIRST_PAGE)
  const [read, setRead] = useState<{ filter: Filter; entries: LogEntry[] } | null>(null)
  useEffect(() => {
    let live = true
    void readLog(limit, filter === 'problems' ? 'warn' : 'info').then((got) => {
      if (live && got) setRead({ filter, entries: [...got].reverse() })
    })
    return () => {
      live = false
    }
  }, [data.revision, limit, filter])
  const shown = read?.filter === filter ? read : null
  const entries = shown?.entries ?? []
  const groups = groupByDay(entries)
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-2 px-4 pt-2">
        <Segmented
          label="Какие записи показывать"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Все' },
            { value: 'problems', label: 'Проблемы' },
          ]}
        />
        <Button variant="text" size="sm" icon={<Share2 aria-hidden className="h-5 w-5" />} onClick={bridge.shareLog}>
          Отправить журнал
        </Button>
      </div>
      {shown && entries.length === 0 && (
        <Empty
          title={filter === 'problems' ? 'Проблем не было' : 'Записей пока нет'}
          text={filter === 'problems' ? 'Ошибок и предупреждений в журнале нет.' : 'Записи появятся после первого замера.'}
        />
      )}
      {groups.map((group) => (
        <Section key={group.key} title={formatDay(group.at)}>
          {group.entries.map((entry, index) => (
            <Entry key={`${entry.t}-${index}`} entry={entry} />
          ))}
        </Section>
      ))}
      {shown && entries.length >= limit && (
        <div className="mt-4 flex justify-center">
          <Button variant="text" onClick={() => setLimit(limit + NEXT_PAGE)}>
            Показать ещё
          </Button>
        </div>
      )}
    </>
  )
}
