import { AiError, type AiUsage, type ChatMessage, type ProviderResult } from '../types'
import { MAX_OUTPUT_TOKENS } from '../defaults'
import {
  mergeConsecutive,
  normalizeUsage,
  providerHttpError,
  toNetworkError,
  type ProviderArgs,
} from './shared'
import { MAX_TOOL_ROUNDS, TOOL_MAX_OUTPUT_TOKENS, addUsage, runTool, toolDeadline } from '../tools'
import { getT } from '@/lib/i18n/translate'

const t = getT('LibErrors')

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'

interface AnthropicResponse {
  content?: { type?: string; text?: string; id?: string; name?: string; input?: unknown }[]
  stop_reason?: string
  usage?: { input_tokens?: number; output_tokens?: number }
}

/**
 * Anthropic's Messages API requires strictly alternating roles that
 * begin with `user`. Merge consecutive turns, then drop any leading
 * assistant turns (an agent greeting before the customer said anything)
 * so the transcript always starts on the customer. Guarantees a valid,
 * non-empty payload.
 */
function normalizeForAnthropic(messages: ChatMessage[]): ChatMessage[] {
  const merged = mergeConsecutive(messages)
  while (merged.length > 0 && merged[0].role === 'assistant') {
    merged.shift()
  }
  if (merged.length === 0) {
    return [{ role: 'user', content: '(The customer has not sent a message yet.)' }]
  }
  return merged
}

/**
 * Call Anthropic's Messages endpoint with the caller's own key.
 * Returns the raw assistant text + token usage (handoff parsing happens
 * in `generateReply`).
 */
export async function generateAnthropic(args: ProviderArgs): Promise<ProviderResult> {
  const { systemPrompt, messages, timeoutMs, tools } = args
  const history: { role: string; content: unknown }[] = normalizeForAnthropic(messages)

  if (tools?.length) {
    const left = toolDeadline(timeoutMs)
    const defs = tools.map(({ name, description, parameters }) => ({
      name,
      description,
      input_schema: parameters,
    }))
    let usage: AiUsage | null = null
    for (let round = 1; ; round++) {
      const last = round === MAX_TOOL_ROUNDS
      const data = await postAnthropic(
        args,
        {
          system: systemPrompt,
          max_tokens: TOOL_MAX_OUTPUT_TOKENS,
          messages: history,
          tools: defs,
          tool_choice: { type: last ? 'none' : 'auto' },
        },
        left(),
      )
      usage = addUsage(usage, usageOf(data))
      if (last || data?.stop_reason !== 'tool_use') return { text: textOf(data), usage }
      // El turno vuelve entero: incluye bloques de razonamiento que la API
      // exige recibir sin cambios.
      history.push({ role: 'assistant', content: data.content })
      const results = []
      for (const b of data.content ?? []) {
        if (b.type !== 'tool_use') continue
        results.push({
          type: 'tool_result',
          tool_use_id: b.id,
          content: await runTool(tools, b.name ?? '', b.input),
        })
      }
      history.push({ role: 'user', content: results })
    }
  }

  const data = await postAnthropic(
    args,
    { system: systemPrompt, max_tokens: MAX_OUTPUT_TOKENS, messages: history },
    timeoutMs,
  )
  const text = textOf(data)
  if (!text) {
    throw new AiError(t('ai.emptyResponse', { provider: 'Anthropic' }), {
      code: 'empty_response',
    })
  }
  return { text, usage: usageOf(data) }
}

function textOf(data: AnthropicResponse | null): string {
  return (data?.content ?? [])
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
    .trim()
}

/** Anthropic reports input/output but no total — normalizeUsage sums. */
function usageOf(data: AnthropicResponse | null) {
  return normalizeUsage({
    prompt: data?.usage?.input_tokens,
    completion: data?.usage?.output_tokens,
  })
}

async function postAnthropic(
  { apiKey, model }: ProviderArgs,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<AnthropicResponse | null> {
  let res: Response
  try {
    res = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) {
    throw await providerHttpError('Anthropic', res)
  }

  return (await res.json().catch(() => null)) as AnthropicResponse | null
}
