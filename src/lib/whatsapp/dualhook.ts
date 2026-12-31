/**
 * Dualhook: proveedor autorizado por Meta que permite usar el mismo número
 * en el celular (WhatsApp Business) y en el CRM.
 *
 * - Envíos: mismas rutas que Meta, pero en api.dualhook.com y con una clave
 *   `dh_live_…`. Esa clave no debe viajar nunca a otro servidor.
 * - Avisos: los manda Meta directo al CRM, firmados con el secreto de
 *   Dualhook, que no se puede comprobar. Por eso llegan a una dirección
 *   secreta, propia de cada cuenta, que solo vale para esa cuenta.
 */
import crypto from 'node:crypto'
import { deriveSecret } from './encryption'
import type { WebhookSigner } from './webhook-signature'

const KEY_PREFIX = 'dh_live_'
const HOST = 'api.dualhook.com'
/** Única versión que Dualhook documenta; no sigue a META_API_VERSION. */
export const DUALHOOK_API_BASE = `https://${HOST}/v25.0`

export function isDualhookKey(accessToken: unknown): boolean {
  return typeof accessToken === 'string' && accessToken.startsWith(KEY_PREFIX)
}

export function isDualhookUrl(url: URL): boolean {
  return url.protocol === 'https:' && url.host === HOST && !url.username && !url.password
}

/** La página siguiente de una lista, siempre dentro de Dualhook. */
export function dualhookPageUrl(next: string): string {
  const { pathname, searchParams } = new URL(next)
  searchParams.delete('access_token')
  return `${DUALHOOK_API_BASE}${pathname.replace(/^\/v\d+\.\d+/, '')}?${searchParams}`
}

const PATH = '/api/whatsapp/webhook/dualhook'
const pathSecret = (accountId: string) => deriveSecret(`dualhook-webhook:${accountId}`)
const verifyToken = (accountId: string) => deriveSecret(`dualhook-verify:${accountId}`)

/** Lo que se copia en Dualhook al conectar el número. */
export function dualhookWebhook(accountId: string): { path: string; verifyToken: string } {
  return { path: `${PATH}/${accountId}/${pathSecret(accountId)}`, verifyToken: verifyToken(accountId) }
}

function sameText(a: string, b: string): boolean {
  const hash = (s: string) => crypto.createHash('sha256').update(s).digest()
  return crypto.timingSafeEqual(hash(a), hash(b))
}

/** La cuenta dueña de la dirección secreta, o null si no es una válida. */
export function dualhookAccount(requestUrl: string): string | null {
  const { pathname } = new URL(requestUrl)
  if (!pathname.startsWith(`${PATH}/`)) return null
  const [accountId, secret, ...rest] = pathname.slice(PATH.length + 1).split('/')
  if (!accountId || !secret || rest.length > 0) return null
  return sameText(secret, pathSecret(accountId)) ? accountId : null
}

export function dualhookSigner(requestUrl: string): WebhookSigner | null {
  const accountId = dualhookAccount(requestUrl)
  return accountId ? { secret: '', hasOtherApps: false, dualhookAccountId: accountId } : null
}

export function dualhookVerifies(accountId: string, presented: string): boolean {
  return sameText(presented, verifyToken(accountId))
}
