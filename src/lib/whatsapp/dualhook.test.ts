import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dualhookAccount, dualhookPageUrl, dualhookVerifies, dualhookWebhook } from './dualhook'
import { downloadMedia, getMediaUrl, sendTextMessage, uploadResumableMedia } from './meta-api'

const KEY = 'dh_live_prueba'
const sent: { url: string; auth: string | null }[] = []
let replies: Response[] = []

beforeEach(() => {
  sent.length = 0
  vi.stubEnv('ENCRYPTION_KEYS', '')
  vi.stubEnv('ENCRYPTION_KEY', 'a'.repeat(64))
  vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
    sent.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') })
    return replies.shift()!
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('dirección secreta', () => {
  const at = (path: string) => dualhookAccount(`https://crm.test${path}`)
  it('solo vale para su cuenta y entra en el límite de 200 caracteres', () => {
    const a = '11111111-1111-4111-8111-111111111111'
    const { path, verifyToken } = dualhookWebhook(a)
    expect(at(path)).toBe(a)
    expect(at(path.replace(a, 'otra'))).toBeNull()
    expect(at(`${path}x`)).toBeNull()
    expect(at(`${path}/x`)).toBeNull()
    expect(at('/api/whatsapp/webhook')).toBeNull()
    expect(dualhookVerifies(a, verifyToken)).toBe(true)
    expect(dualhookVerifies('otra', verifyToken)).toBe(false)
    expect(path).not.toContain(verifyToken)
    expect(`https://crm-clinica-san-fernando.netlify.app${path}`.length).toBeLessThanOrEqual(200)
  })
  it('no cambia al sumar una clave de cifrado nueva', () => {
    const before = dualhookWebhook('a')
    vi.stubEnv('ENCRYPTION_KEYS', `2:${'b'.repeat(64)}`)
    expect(dualhookWebhook('a')).toEqual(before)
  })
})

describe('envíos', () => {
  const send = (accessToken: string) => sendTextMessage({ phoneNumberId: '1', accessToken, to: '595981000001', text: 'Hola' })
  it('la clave de Dualhook va a Dualhook y la de Meta sigue yendo a Meta', async () => {
    replies = [Response.json({ messages: [{ id: 'm1' }] }), Response.json({ messages: [{ id: 'm2' }] })]
    expect(await send(KEY)).toEqual({ messageId: 'm1' })
    await send('EAAx')
    expect(sent[0]).toEqual({ url: 'https://api.dualhook.com/v25.0/1/messages', auth: `Bearer ${KEY}` })
    expect(sent[1].url).toMatch(/^https:\/\/graph\.facebook\.com\//)
  })
  it('baja archivos por Dualhook y no entrega la clave si lo redirigen', async () => {
    replies = [
      Response.json({ url: 'https://api.dualhook.com/v25.0/9/content', mime_type: 'image/jpeg' }),
      new Response(null, { status: 302, headers: { location: 'https://lookaside.fbsbx.com/x' } }),
      new Response('foto'),
    ]
    const { url } = await getMediaUrl({ mediaId: '9', accessToken: KEY })
    expect((await downloadMedia({ downloadUrl: url, accessToken: KEY })).buffer.toString()).toBe('foto')
    expect(sent.map((s) => s.auth)).toEqual([`Bearer ${KEY}`, `Bearer ${KEY}`, null])
    await expect(downloadMedia({ downloadUrl: 'https://malo.test/x', accessToken: KEY })).rejects.toThrow()
    await expect(downloadMedia({ downloadUrl: url, accessToken: 'EAAx' })).rejects.toThrow()
    expect(sent).toHaveLength(3)
  })
  it('nunca pone la clave en una dirección', async () => {
    await expect(uploadResumableMedia({ appId: '1', accessToken: KEY, fileName: 'a', mimeType: 'image/png', bytes: new Uint8Array(1) })).rejects.toThrow('WhatsApp Manager')
    expect(sent).toEqual([])
    expect(dualhookPageUrl('https://graph.facebook.com/v25.0/5/message_templates?access_token=z&after=q')).toBe('https://api.dualhook.com/v25.0/5/message_templates?after=q')
  })
})
