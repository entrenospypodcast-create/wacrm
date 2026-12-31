import { beforeEach, expect, it, vi } from 'vitest'
import type { FakeTables } from '@/lib/flows/fake-db.test-helper'

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  pendientes: [] as (() => Promise<void> | void)[],
  propio: true,
  atender: vi.fn(),
}))
vi.mock('next/server', () => ({
  after: (cb: () => void) => { h.pendientes.push(cb) },
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, ...init }) },
}))
vi.mock('@supabase/supabase-js', async () => {
  const { createFakeDb } = await import('@/lib/flows/fake-db.test-helper')
  return { createClient: () => ({ from: (t: string) => createFakeDb(h.tables as FakeTables).from(t) }) }
})
vi.mock('@/lib/whatsapp/webhook-signature', () => ({ verifyMetaWebhookSignature: () => ({ secret: 's', hasOtherApps: false }) }))
vi.mock('@/lib/whatsapp/app-binding', () => ({ isSignedByAccountApp: async () => h.propio }))
vi.mock('@/lib/contacts/dedupe', () => ({
  findExistingContact: async () => ({ id: 'c1', name: 'Ana', phone: '595981000001' }),
  isUniqueViolation: () => false,
}))
vi.mock('@/lib/clinica/recepcion-crm', () => ({ atenderPorReglas: h.atender }))
import { POST } from './route'

const aviso = async (echo: Record<string, unknown>) => {
  const body = JSON.stringify({ entry: [{ id: 'w', changes: [{ field: 'smb_message_echoes', value: {
    metadata: { phone_number_id: 'pn' },
    message_echoes: [{ id: 'wamid.d1', from: '595981281852', to: '595981000001', timestamp: '1800000000', type: 'text', text: { body: 'Hola, soy la doctora' }, ...echo }],
  } }] }] })
  await POST(new Request('http://localhost/api/whatsapp/webhook', { method: 'POST', headers: { 'x-hub-signature-256': 'x' }, body }))
  for (const cb of h.pendientes.splice(0)) await cb()
}

beforeEach(() => {
  h.propio = true
  h.tables = {
    whatsapp_config: [{ id: 'g', account_id: 'a', user_id: 'u', phone_number_id: 'pn' }],
    conversations: [{ id: 'v', account_id: 'a', contact_id: 'c1', status: 'open' }],
    messages: [],
    flow_runs: [{ id: 'r', account_id: 'a', contact_id: 'c1', status: 'active' }, { id: 'r2', account_id: 'a', contact_id: 'c2', status: 'active' }],
  }
})

it('lo que se escribe desde el celular cuenta como respuesta de una persona', async () => {
  await aviso({})
  await aviso({}) // Meta puede repetir el aviso
  expect(h.tables.messages).toHaveLength(1)
  expect(h.tables.messages[0]).toMatchObject({ conversation_id: 'v', sender_type: 'agent', content_text: 'Hola, soy la doctora', message_id: 'wamid.d1' })
  expect(h.tables.conversations[0].last_message_text).toBe('Hola, soy la doctora')
  expect(h.tables.flow_runs.map((r) => r.status)).toEqual(['paused_by_agent', 'active'])
  expect(h.atender).not.toHaveBeenCalled()
})

it('una foto se anota; un borrado o un aviso ajeno, no', async () => {
  await aviso({ type: 'revoke', text: undefined })
  h.propio = false
  await aviso({})
  expect(h.tables.messages).toEqual([])
  h.propio = true
  await aviso({ type: 'image', text: undefined, image: {} })
  expect(h.tables.messages[0].content_text).toBe('[image]')
})
