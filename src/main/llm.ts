export const MODEL_STOPPED =
  "The model stopped before it finished. It is restarting, so try again.";

export interface PromptMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatServer {
  port: number;
  token: string;
}

export interface WriteOptions {
  sampling: { temperature: number; top_p: number; top_k: number };
  maxTokens: number;
  signal: AbortSignal;
  /** Lets the model think before it answers. That can take a minute. */
  thinks?: boolean;
  /** A JSON schema. The model cannot write anything that does not fit it. */
  schema?: object;
  onText?: (soFar: string) => void;
}

export interface Written {
  text: string;
  /** It was cut off at the length limit. */
  cutOff: boolean;
  /** What it thought before, if it was allowed to. */
  thoughts: string;
}

/**
 * A rough count that errs on the high side. English averages about four
 * characters per token. Every digit is a token of its own.
 */
export function estimateTokens(text: string): number {
  const digits = text.match(/\d/g)?.length ?? 0;
  return Math.ceil((text.length - digits) / 3) + digits + 8;
}

/** Marks that the model would take for the real thing are changed. */
export function harmless(text: string): string {
  return text.replace(/<\|/g, "< |").replace(/<(\/?)(think|tool_call)>/gi, "< $1$2>");
}

async function* readLines(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) if (line.trim()) yield line.trim();
  }
}

interface StreamChunk {
  choices?: { finish_reason?: string | null; delta?: { content?: string; reasoning?: string } }[];
}

/** Thinking is mostly off, because it takes too long while somebody waits. */
async function request(
  server: ChatServer,
  messages: PromptMessage[],
  options: object,
  signal: AbortSignal,
  schema?: object,
  thinks = false,
): Promise<Response> {
  const response = await fetch(`http://127.0.0.1:${server.port}/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${server.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messages,
      ...options,
      // Our own server takes the schema from here, see python/chat_server.py.
      chat_template_kwargs: { enable_thinking: thinks, answer_schema: schema },
    }),
    signal,
  });
  if (!response.ok) throw new Error(`The model answered with an error (${response.status}).`);
  return response;
}

interface Weighed {
  choices: { logprobs: { content: { top_logprobs: { token: string; logprob: number }[] }[] } }[];
}

/**
 * How likely each word is to be the model's whole answer, from 0 to 1. This says
 * more than the answer itself, and takes only as long as reading the question.
 */
export async function weigh(
  server: ChatServer,
  messages: PromptMessage[],
  signal: AbortSignal,
): Promise<Record<string, number>> {
  const options = { max_tokens: 1, temperature: 0, logprobs: true, top_logprobs: 10 };
  const response = await request(server, messages, options, signal);
  const { choices } = (await response.json()) as Weighed;
  const likely: Record<string, number> = {};
  for (const { token, logprob } of choices[0]?.logprobs.content[0]?.top_logprobs ?? []) {
    const word = token.trim().toLowerCase();
    likely[word] = (likely[word] ?? 0) + Math.exp(logprob);
  }
  return likely;
}

/** Have the model write something. */
export async function write(
  server: ChatServer,
  messages: PromptMessage[],
  { sampling, maxTokens, signal, schema, thinks, onText }: WriteOptions,
): Promise<Written> {
  const options = { stream: true, ...sampling, max_tokens: maxTokens };
  const response = await request(server, messages, options, signal, schema, thinks);
  if (!response.body) throw new Error(MODEL_STOPPED);
  let text = "";
  let thoughts = "";
  let cutOff = false;
  for await (const line of readLines(response.body)) {
    if (!line.startsWith("data: ")) continue;
    const event = line.slice("data: ".length);
    if (event === "[DONE]") return { text: text.trim(), cutOff, thoughts: thoughts.trim() };
    const choice = (JSON.parse(event) as StreamChunk).choices?.[0];
    if (choice?.finish_reason === "length") cutOff = true;
    thoughts += choice?.delta?.reasoning ?? "";
    if (!choice?.delta?.content) continue;
    text += choice.delta.content;
    onText?.(text.trimStart());
  }
  throw new Error(MODEL_STOPPED);
}
