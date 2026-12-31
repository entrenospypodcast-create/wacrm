import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(), generateReply: vi.fn(), engineSendText: vi.fn(), menu: vi.fn(),
  conv: {} as Record<string, unknown>, bots: 0, anterior: '', ultimo: 'w1',
  updates: [] as Record<string, unknown>[], orden: [] as string[],
}))
vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }))
vi.mock('./context', () => ({ buildConversationContext: async () => [{ role: 'user', content: 'Hola' }] }))
vi.mock('./knowledge', () => ({ retrieveKnowledge: async () => [] }))
vi.mock('./generate', () => ({ generateReply: h.generateReply }))
vi.mock('./usage', () => ({ logAiUsage: async () => {} }))
vi.mock('@/lib/flows/engine', () => ({ dispatchInboundToFlows: h.menu }))
vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.engineSendText, loadAccountMetaCredentials: async () => ({}) }))
vi.mock('@/lib/whatsapp/meta-api', () => ({ sendTypingIndicator: async () => {} }))
vi.mock('./admin-client', () => ({
  supabaseAdmin: () => ({
    rpc: async () => ({ data: true, error: null }),
    from: (tabla: string) => {
      let cols = ''
      const resultado = () => {
        if (tabla === 'automations') return { data: [] }
        if (tabla === 'contacts') return { data: { name: 'Ana', phone: '+595981000111' } }
        if (tabla === 'conversations') return { data: h.conv, error: null }
        if (cols === 'id') return { count: h.bots }
        if (cols === 'created_at') return { data: [{ created_at: new Date().toISOString() }, { created_at: h.anterior }] }
        return { data: [{ message_id: h.ultimo }], error: null }
      }
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado()).then(ok) }
      for (const m of ['eq', 'in', 'is', 'gte', 'order', 'limit', 'maybeSingle']) q[m] = () => q
      q.select = (c: string) => { cols = c; return q }
      q.update = (p: Record<string, unknown>) => { h.updates.push(p); h.orden.push(Object.keys(p)[0]); return q }
      return q
    },
  }),
}))

import { atiendeLaAsistente, dispatchInboundToAiReply } from './auto-reply'

const responder = () => dispatchInboundToAiReply({ accountId: `a${Math.random()}`, conversationId: 'c', contactId: 'k', configOwnerUserId: 'u', inboundMessageId: 'w1' })
type Args = { tools: { name: string; run: (d: Record<string, unknown>) => Promise<string> }[] }
const usa = (nombre: string, datos: Record<string, unknown>, fin: () => unknown) => async (a: Args) => {
  await a.tools.find((t) => t.name === nombre)!.run(datos)
  return fin()
}
const TURNO = { tratamiento: 'Limpieza y profilaxis', fecha: '2027-01-05', hora: '09:00', nombre: 'Ana Prueba' }

beforeEach(() => {
  for (const [k, v] of [['URL', 'https://agenda.test'], ['ANON_KEY', 'p']]) vi.stubEnv(`CLINICA_SUPABASE_${k}`, v)
  vi.stubEnv('CLINICA_BOT_CLAVE', 'c')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('"ok"')))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.conv = { assigned_agent_id: null, ai_autoreply_disabled: false, ai_reply_count: 50, ai_handoff_summary: null }
  h.bots = 0; h.ultimo = 'w1'; h.anterior = new Date().toISOString(); h.updates = []; h.orden = []
  h.loadAiConfig.mockResolvedValue({ autoReplyEnabled: true, autoReplyMaxPerConversation: 3, systemPrompt: null, handoffAgentId: null })
  h.generateReply.mockResolvedValue({ text: '¡Hola!', handoff: false, usage: null })
  h.engineSendText.mockImplementation(async () => { h.orden.push('envio') })
  h.menu.mockResolvedValue({ consumed: true })
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })
const enviado = () => h.engineSendText.mock.calls.map((c) => c[0].text as string)

describe('respuesta automática con la recepcionista', () => {
  it('sigue atendiendo a quien ya recibió muchas respuestas, con tope diario', async () => {
    await responder()
    expect(enviado()).toEqual(['¡Hola!'])
    h.bots = 40
    await responder()
    expect(enviado()).toHaveLength(1)
  })
  it('si la IA falla sin haber hecho nada, abre el menú', async () => {
    h.generateReply.mockRejectedValue(new Error('cuota'))
    await responder()
    expect(h.menu).toHaveBeenCalledWith(expect.objectContaining({ message: expect.objectContaining({ text: 'menú' }) }))
    expect(enviado()).toEqual([])
    h.menu.mockResolvedValue({ consumed: false })
    await responder()
    expect(enviado()[0]).toContain('recepción')
  })
  it('si reservó y después falla o llega otro mensaje, avisa igual', async () => {
    h.generateReply.mockImplementation(usa('reservar_turno', TURNO, () => { throw new Error('corte') }))
    await responder()
    h.ultimo = 'w2'
    h.generateReply.mockImplementation(usa('reservar_turno', TURNO, () => ({ text: 'ok', handoff: false, usage: null })))
    await responder()
    expect(enviado()).toHaveLength(2)
    for (const t of enviado()) expect(t).toContain('Martes 5 de enero, 09:00')
    expect(h.menu).not.toHaveBeenCalled()
  })
  it('al derivar pausa, avisa al paciente y recién después asigna', async () => {
    h.loadAiConfig.mockResolvedValue({ autoReplyEnabled: true, autoReplyMaxPerConversation: 3, systemPrompt: null, handoffAgentId: 'r1' })
    h.generateReply.mockImplementation(usa('derivar_a_recepcion', { motivo: 'reclamo' }, () => ({ text: 'Claro que sí.', handoff: false, usage: null })))
    await responder()
    expect(h.updates[0]).toMatchObject({ ai_autoreply_disabled: true, ai_handoff_summary: expect.stringContaining('Reclamo') })
    expect(h.orden).toEqual(['ai_autoreply_disabled', 'envio', 'assigned_agent_id'])
  })
  it('derivada: calla mientras hay movimiento y retoma tras un día', async () => {
    h.conv = { ...h.conv, ai_autoreply_disabled: true, ai_handoff_summary: 'nota' }
    await responder()
    expect(enviado()).toEqual([])
    h.anterior = new Date(Date.now() - 25 * 3600_000).toISOString()
    await responder()
    expect(enviado()).toHaveLength(1)
    h.conv = { ...h.conv, ai_handoff_summary: null } // pausada a mano: no se toca
    await responder()
    expect(enviado()).toHaveLength(1)
  })
  it('el menú por palabras queda para cuando la IA está apagada', async () => {
    expect(await atiendeLaAsistente('a', 'Hola')).toBe(true)
    expect(await atiendeLaAsistente('a', 'menú')).toBe(false)
    h.loadAiConfig.mockResolvedValue(null)
    expect(await atiendeLaAsistente('a', 'Hola')).toBe(false)
    vi.unstubAllEnvs()
    expect(await atiendeLaAsistente('a', 'Hola')).toBe(false)
  })
})
