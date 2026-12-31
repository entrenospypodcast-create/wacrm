import { AiError, type ProviderResult } from '../types'
import { MAX_OUTPUT_TOKENS } from '../defaults'
import {
  mergeConsecutive,
  normalizeUsage,
  providerHttpError,
  toNetworkError,
  type ProviderArgs,
} from './shared'
import { TOOL_MAX_OUTPUT_TOKENS, chatWithTools, toolDeadline, type ChatCompletionMessage } from '../tools'
import { getT } from '@/lib/i18n/translate'

const t = getT('LibErrors')

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'

interface OpenAiResponse {
  choices?: { message?: ChatCompletionMessage }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
  }
}

/**
 * Call OpenAI's Chat Completions endpoint with the caller's own key.
 * Returns the raw assistant text + token usage (handoff parsing happens
 * in `generateReply`).
 */
export async function generateOpenAi(args: ProviderArgs): Promise<ProviderResult> {
  const { systemPrompt, messages, timeoutMs, tools } = args
  const history = [{ role: 'system', content: systemPrompt }, ...mergeConsecutive(messages)]

  if (tools?.length) {
    const left = toolDeadline(timeoutMs)
    return chatWithTools({
      messages: history,
      tools,
      post: async (body) => {
        const data = await postOpenAi(args, { ...body, max_completion_tokens: TOOL_MAX_OUTPUT_TOKENS }, left())
        return { message: data?.choices?.[0]?.message, usage: usageOf(data) }
      },
    })
  }

  const data = await postOpenAi(args, { messages: history, max_completion_tokens: MAX_OUTPUT_TOKENS }, timeoutMs)
  const text = data?.choices?.[0]?.message?.content
  if (!text || typeof text !== 'string' || !text.trim()) {
    throw new AiError(t('ai.emptyResponse', { provider: 'OpenAI' }), {
      code: 'empty_response',
    })
  }
  return { text, usage: usageOf(data) }
}

function usageOf(data: OpenAiResponse | null) {
  return normalizeUsage({
    prompt: data?.usage?.prompt_tokens,
    completion: data?.usage?.completion_tokens,
    total: data?.usage?.total_tokens,
  })
}

async function postOpenAi(
  { apiKey, model }: ProviderArgs,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<OpenAiResponse | null> {
  let res: Response
  try {
    res = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) {
    throw await providerHttpError('OpenAI', res)
  }

  return (await res.json().catch(() => null)) as OpenAiResponse | null
}
