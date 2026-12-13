import { bridge } from './bridge'

export type CloseQuestion = 'close' | 'exit'

const button = 'w-full rounded-card px-4 py-2.5 font-medium transition'

export default function CloseDialog({ question, onDone }: { question: CloseQuestion; onDone: () => void }) {
  const run = (action: () => void) => {
    action()
    onDone()
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-5" onClick={onDone}>
      <div
        role="dialog"
        aria-modal="true"
        data-testid="close-dialog"
        className="w-full max-w-sm rounded-card bg-surface p-5 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-semibold text-ink">
          {question === 'close' ? 'Выключить Focus?' : 'Выключить полностью?'}
        </h2>
        <p className="mt-2 text-sm text-muted">
          {question === 'close'
            ? 'Приложение и строка в шторке не появятся, пока не откроешь его снова. Экран, сон и тренировки продолжат собираться и уходить боту.'
            : 'Данные не будут собираться, и бот перестанет видеть телефон, сон и тренировки, пока не откроешь приложение снова.'}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {question === 'close' && (
            <button data-testid="close-turn-off" className={`${button} bg-primary text-white hover:bg-primary-dark`} onClick={() => run(bridge.turnOff)}>
              Выключить
            </button>
          )}
          <button data-testid="close-exit" className={`${button} border border-danger text-danger hover:bg-danger hover:text-white`} onClick={() => run(bridge.exitApp)}>
            Выключить полностью
          </button>
          <button data-testid="close-cancel" className={`${button} text-muted hover:bg-canvas`} onClick={onDone}>
            Отмена
          </button>
        </div>
      </div>
    </div>
  )
}
