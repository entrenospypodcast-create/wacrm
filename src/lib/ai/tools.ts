import { AiError, type AiUsage, type ProviderResult } from './types'

/** Una acción que el modelo puede pedir mientras redacta la respuesta. */
export interface AiTool {
  name: string
  description: string
  /** JSON Schema de los datos de entrada. */
  parameters: Record<string, unknown>
  /** Nunca lanza: los fallos se cuentan al modelo como texto. */
  run: (input: Record<string, unknown>) => Promise<string>
}

/** Vueltas modelo → herramienta → modelo; en la última solo puede hablar. */
export const MAX_TOOL_ROUNDS = 6
/** Tope de todas las vueltas juntas: el webhook dispone de 60 s. */
const TOOL_BUDGET_MS = 40_000
/** Más holgado que sin herramientas: el razonamiento también cuenta. */
export const TOOL_MAX_OUTPUT_TOKENS = 4096

export function toolDeadline(timeoutMs: number): () => number {
  const end = Date.now() + TOOL_BUDGET_MS
  return () => {
    const left = Math.min(timeoutMs, end - Date.now())
    if (left <= 0) throw new AiError('AI tool loop timed out', { code: 'timeout', status: 504 })
    return left
  }
}

export async function runTool(tools: AiTool[], name: string, input: unknown): Promise<string> {
  const tool = tools.find((t) => t.name === name)
  if (!tool) return 'Error: esa herramienta no existe.'
  let data = input
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data || '{}')
    } catch {
      return 'Error: los datos no son un JSON válido.'
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'Error: faltan datos.'
  return tool.run(data as Record<string, unknown>)
}

export function addUsage(a: AiUsage | null, b: AiUsage | null): AiUsage | null {
  if (!a || !b) return a ?? b
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  }
}

interface ToolCall {
  id: string
  function: { name: string; arguments: string }
}
export interface ChatCompletionMessage {
  content?: string | null
  tool_calls?: ToolCall[]
  /** Gemini puede adjuntar aquí datos que exige recibir de vuelta. */
  extra_content?: unknown
}

/**
 * Bucle de herramientas para las API con formato chat/completions (OpenAI,
 * Gemini, Groq…). `post` hace una llamada y devuelve el mensaje del modelo.
 */
export async function chatWithTools(args: {
  messages: unknown[]
  tools: AiTool[]
  post: (body: Record<string, unknown>) => Promise<{ message: ChatCompletionMessage | undefined; usage: AiUsage | null }>
}): Promise<ProviderResult> {
  const { tools, post } = args
  const messages = [...args.messages]
  const defs = tools.map(({ name, description, parameters }) => ({
    type: 'function',
    function: { name, description, parameters },
  }))
  let usage: AiUsage | null = null
  for (let round = 1; ; round++) {
    const last = round === MAX_TOOL_ROUNDS
    const res = await post({ messages, tools: defs, tool_choice: last ? 'none' : 'auto' })
    usage = addUsage(usage, res.usage)
    const calls = res.message?.tool_calls ?? []
    if (last || calls.length === 0) return { text: res.message?.content?.trim() ?? '', usage }
    // Las llamadas vuelven tal como llegaron: Gemini adjunta en ellas una
    // firma y rechaza la conversación si falta.
    messages.push({
      role: 'assistant',
      content: res.message?.content ?? null,
      tool_calls: calls,
      ...(res.message?.extra_content ? { extra_content: res.message.extra_content } : {}),
    })
    for (const c of calls) {
      messages.push({
        role: 'tool',
        tool_call_id: c.id,
        content: await runTool(tools, c.function.name, c.function.arguments),
      })
    }
  }
}
