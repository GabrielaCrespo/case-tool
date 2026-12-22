import { pushApi } from '../api/endpoints'

/**
 * Notificaciones push del navegador.
 *
 * El usuario las activa una vez con la campana de la barra superior; a partir
 * de ahí le llegan los avisos de sus proyectos aunque tenga el editor cerrado
 * (con el navegador abierto, o en el teléfono con Chrome). Todo esto es
 * opcional: si el navegador no lo soporta o algo falla, el editor no cambia.
 */

export type PushState = 'unsupported' | 'denied' | 'off' | 'on'

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/')
  return existing ?? navigator.serviceWorker.register('/sw.js', { scope: '/' })
}

function keyToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options.applicationServerKey
  if (!current) return false
  const a = new Uint8Array(current)
  return a.length === key.length && a.every((value, i) => value === key[i])
}

/** Estado actual en este navegador, sin pedir nada al usuario. */
export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager.getSubscription()
  return sub ? 'on' : 'off'
}

/**
 * Suscribe este navegador y se lo dice al backend. Si el servidor cambió de
 * claves (por ejemplo, tras reinstalarlo), la suscripción vieja ya no sirve y
 * se rehace.
 */
async function subscribe(): Promise<void> {
  const reg = await registration()
  await navigator.serviceWorker.ready
  const { public_key } = await pushApi.publicKey()
  const key = keyToBytes(public_key)

  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe().catch(() => undefined)
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })

  await pushApi.subscribe(sub.toJSON())
}

/** Lo llama la campana: pide permiso (hace falta un clic del usuario) y suscribe. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  await subscribe()
  return 'on'
}

/** Deja de recibir avisos en este navegador. */
export async function disablePush(): Promise<void> {
  if (!pushSupported()) return
  const reg = await navigator.serviceWorker.getRegistration('/')
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await pushApi.unsubscribe(sub.endpoint).catch(() => undefined)
  await sub.unsubscribe().catch(() => undefined)
}

/**
 * Al abrir el editor con sesión: si el usuario ya había dado permiso, se
 * vuelve a registrar la suscripción, por si el backend la perdió o este
 * navegador ahora es de otra persona. Nunca pregunta nada.
 */
export async function syncPush(): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return
  try {
    await subscribe()
  } catch {
    // Sin push no pasa nada: el editor sigue igual.
  }
}

/**
 * Al cerrar sesión: que este navegador deje de recibir los avisos de esa
 * cuenta. Se hace antes de borrar el token, que es lo que identifica al usuario.
 */
export async function forgetPushForLogout(): Promise<void> {
  if (!pushSupported()) return
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    const sub = await reg?.pushManager.getSubscription()
    if (sub) await pushApi.unsubscribe(sub.endpoint)
  } catch {
    // Si falla, la próxima persona que entre reasigna la suscripción.
  }
}
