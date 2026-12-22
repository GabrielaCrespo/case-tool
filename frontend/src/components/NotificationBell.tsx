import { useEffect, useState } from 'react'
import { cn } from '../lib/cn'
import { disablePush, enablePush, pushState } from '../lib/push'
import type { PushState } from '../lib/push'
import { BellIcon, BellOffIcon } from './icons'
import { useToast } from './ui/toast-context'

const TITLES: Record<PushState, string> = {
  unsupported: 'Este navegador no admite notificaciones push',
  denied: 'Las notificaciones están bloqueadas: permitilas desde el candado de la barra de direcciones',
  off: 'Activar notificaciones: te avisamos de los cambios de tu equipo aunque tengas el editor cerrado',
  on: 'Notificaciones activadas. Clic para desactivarlas en este navegador',
}

/**
 * Activa o desactiva las notificaciones push en este navegador. Pedir permiso
 * exige un clic del usuario: por eso es un botón y no algo automático.
 */
export function NotificationBell({ compact = false }: { compact?: boolean }) {
  const toast = useToast()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    void pushState()
      .then((value) => alive && setState(value))
      .catch(() => alive && setState('unsupported'))
    return () => {
      alive = false
    }
  }, [])

  // Sin soporte (por ejemplo, entrando por http desde otra máquina) no se
  // muestra nada: no hay nada que el usuario pueda hacer.
  if (state === null || state === 'unsupported') return null

  async function toggle() {
    if (busy || state === null) return
    setBusy(true)
    try {
      if (state === 'on') {
        await disablePush()
        setState('off')
        toast.info('Ya no vas a recibir notificaciones en este navegador.')
      } else {
        const next = await enablePush()
        setState(next)
        if (next === 'on') toast.success('Notificaciones activadas.')
        else if (next === 'denied')
          toast.error('El navegador bloqueó las notificaciones. Permitilas desde el candado de la barra de direcciones.')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron activar las notificaciones.')
    } finally {
      setBusy(false)
    }
  }

  const on = state === 'on'

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={on}
      title={TITLES[state]}
      aria-label={TITLES[state]}
      className={cn(
        'flex shrink-0 items-center gap-1.5 rounded-[3px] border px-2 py-1.5 text-[12.5px] font-medium transition-colors disabled:opacity-60',
        on
          ? 'border-ink-200 text-ink-700 hover:bg-ink-50'
          : 'border-signal-200 bg-signal-50 text-signal-700 hover:bg-signal-100',
      )}
    >
      {on ? <BellIcon className="size-4" /> : <BellOffIcon className="size-4" />}
      {!compact && <span className="hidden lg:inline">{on ? 'Avisos' : 'Activar avisos'}</span>}
    </button>
  )
}
