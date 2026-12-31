import { beforeEach, expect, it, vi } from 'vitest'
import type { FakeTables } from '@/lib/flows/fake-db.test-helper'

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  pendientes: [] as (() => Promise<void> | void)[],
}))
vi.mock('next/server', () => ({
  after: (cb: () => void) => { h.pendientes.push(cb) },
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: 200, ...init }) },
}))
vi.mock('@supabase/supabase-js', async () => {
  const { createFakeDb } = await import('@/lib/flows/fake-db.test-helper')
  return { createClient: () => ({ from: (t: string) => createFakeDb(h.tables as FakeTables).from(t) }) }
})
vi.mock('@/lib/contacts/dedupe', () => ({
  findExistingContact: async () => ({ id: 'c1', name: 'Ana', phone: '595981000001' }),
  isUniqueViolation: () => false,
}))
import { encrypt } from '@/lib/whatsapp/encryption'
import { dualhookWebhook } from '@/lib/whatsapp/dualhook'
import { GET, POST } from './dualhook/[accountId]/[secret]/route'

const url = (path: string) => `https://crm.test${path}`
const cargar = (token: string) => {
  h.tables = {
    whatsapp_config: [{ id: 'g', account_id: 'a', user_id: 'u', phone_number_id: 'pn', access_token: encrypt(token) }],
    conversations: [{ id: 'v', account_id: 'a', contact_id: 'c1', status: 'open' }],
    messages: [],
    flow_runs: [],
  }
}
const avisar = async (path: string) => {
  const body = JSON.stringify({ entry: [{ id: 'w', changes: [{ field: 'smb_message_echoes', value: {
    metadata: { phone_number_id: 'pn' },
    message_echoes: [{ id: 'wamid.d1', from: '595981000009', to: '595981000001', timestamp: '1800000000', type: 'text', text: { body: 'Hola' } }],
  } }] }] })
  const res = await POST(new Request(url(path), { method: 'POST', headers: { 'x-hub-signature-256': 'sha256=de-dualhook' }, body }))
  for (const cb of h.pendientes.splice(0)) await cb()
  return res.status
}

beforeEach(() => {
  vi.stubEnv('ENCRYPTION_KEYS', '')
  vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64))
  vi.stubEnv('META_APP_SECRET', 'otro-secreto')
  cargar('dh_live_x')
})

it('acepta el aviso que llega a la dirección secreta de la cuenta', async () => {
  expect(await avisar(dualhookWebhook('a').path)).toBe(200)
  expect(h.tables.messages).toHaveLength(1)
})

it('rechaza una dirección inventada', async () => {
  expect(await avisar('/api/whatsapp/webhook/dualhook/a/inventada')).toBe(401)
  expect(h.tables.messages).toEqual([])
})

it('la dirección de otra cuenta, o un número conectado directo a Meta, no entran', async () => {
  await avisar(dualhookWebhook('b').path)
  cargar('EAAx')
  await avisar(dualhookWebhook('a').path)
  expect(h.tables.messages).toEqual([])
})

it('responde la verificación antes de que exista la configuración', async () => {
  h.tables.whatsapp_config = []
  const { path, verifyToken } = dualhookWebhook('a')
  const pedir = (token: string) => GET(new Request(url(`${path}?hub.mode=subscribe&hub.challenge=123&hub.verify_token=${token}`)))
  const ok = await pedir(verifyToken)
  expect(ok.status).toBe(200)
  expect(await ok.text()).toBe('123')
  expect((await pedir('mala')).status).toBe(403)
})
