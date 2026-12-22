import { useFocusData, type FocusData } from './hooks/useFocusData'
import { useNavigation, type PageId } from './hooks/useNavigation'
import { AppSettings } from './screens/AppSettings'
import { Delivery } from './screens/Delivery'
import { Home } from './screens/Home'
import { Log } from './screens/Log'
import { Permissions } from './screens/Permissions'
import { Stats } from './screens/Stats'
import { TurnOffDialog } from './screens/TurnOffDialog'
import { Page } from './ui'

const TITLES: Record<PageId, string> = {
  permissions: 'Разрешения',
  delivery: 'Доставка',
  log: 'Журнал работы',
  stats: 'Статистика',
  app: 'Приложение',
}

export default function App() {
  const { data, refresh } = useFocusData()
  const navigation = useNavigation()
  const { pages, turnOff, open, back, askTurnOff } = navigation

  const content = (page: PageId, loaded: FocusData) => {
    switch (page) {
      case 'permissions':
        return <Permissions data={loaded} open={open} refresh={refresh} />
      case 'delivery':
        return <Delivery data={loaded} refresh={refresh} />
      case 'log':
        return <Log data={loaded} />
      case 'stats':
        return <Stats data={loaded} />
      case 'app':
        return <AppSettings data={loaded} refresh={refresh} open={open} askTurnOff={askTurnOff} />
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col" {...(pages.length > 0 ? { inert: '' } : {})}>
        <Home data={data} open={open} refresh={refresh} />
      </div>
      {data &&
        pages.map((page, index) => (
          <Page key={`${index}-${page}`} title={TITLES[page]} covered={index < pages.length - 1} onBack={back}>
            {content(page, data)}
          </Page>
        ))}
      {turnOff && <TurnOffDialog step={turnOff} onChange={askTurnOff} />}
    </div>
  )
}
