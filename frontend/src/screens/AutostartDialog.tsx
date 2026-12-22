import { bridge } from '../bridge'
import { Button, Dialog } from '../ui'

export function AutostartDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Проверить автозапуск?" onClose={onClose} testId="autostart-dialog">
      <p className="mt-3 text-body text-muted">
        Focus закроется и должен сам запуститься через полминуты: придёт уведомление «Автозапуск работает». Если
        уведомления нет, откройте Focus: здесь будет «Не работает».
      </p>
      <div className="mt-6 flex flex-col gap-2">
        <Button
          variant="filled"
          full
          data-testid="autostart-confirm"
          onClick={() => {
            onClose()
            bridge.testAutostart()
          }}
        >
          Закрыть и проверить
        </Button>
        <Button variant="text" full onClick={onClose} data-testid="autostart-cancel">
          Отмена
        </Button>
      </div>
    </Dialog>
  )
}
