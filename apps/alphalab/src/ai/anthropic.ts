// Anthropic adapter: structured JSON outputs through the Messages API, in
// batch (half price, weekly rounds) or sync mode (retries, small runs).
// The model is pinned by the AI config; there is deliberately no
// server-side model fallback, because a refusal answered by another model
// would quietly change the experiment. A refusal is an invalid answer, and
// the arm holds (ARCHITECTURE §5.1 step 5).
//
// Credentials come from the environment (ANTHROPIC_API_KEY in .env.local, or
// an `ant auth login` profile). Nothing here logs prompts or responses.

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { costUsd, estimateUsd, type AiCall, type AiOutcome, type AiProvider, type AiUsage } from "./provider";

const usageOf = (model: string, u: Anthropic.Usage | null | undefined, batch: boolean): AiUsage => {
  const base = {
    inputTokens: u?.input_tokens ?? 0,
    outputTokens: u?.output_tokens ?? 0,
    cacheReadTokens: u?.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u?.cache_creation_input_tokens ?? 0,
    batch,
  };
  return { ...base, costUsd: costUsd(model, base) };
};

function params(model: string, c: AiCall): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: c.maxTokens,
    system: c.system,
    messages: [{ role: "user", content: c.prompt }],
    thinking: { type: "adaptive" },
    output_config: { effort: c.effort, format: { type: "json_schema", schema: zodOutputFormat(c.schema).schema } },
  };
}

function outcome(model: string, customId: string, msg: Anthropic.Message, batch: boolean): AiOutcome {
  const usage = usageOf(model, msg.usage, batch);
  if (msg.stop_reason === "refusal") return { customId, ok: false, error: "refused", usage };
  if (msg.stop_reason === "max_tokens") return { customId, ok: false, error: "truncated at max_tokens", usage };
  const text = msg.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text;
  if (!text) return { customId, ok: false, error: "no text in the response", usage };
  try {
    return { customId, ok: true, json: JSON.parse(text), usage };
  } catch {
    return { customId, ok: false, error: "response was not JSON", usage };
  }
}

export class AnthropicProvider implements AiProvider {
  readonly provider = "anthropic";
  private client = new Anthropic();
  constructor(readonly model: string) {}

  estimateUsd(calls: AiCall[], batch: boolean) {
    return estimateUsd(this.model, calls, batch);
  }

  async submit(calls: AiCall[], opts: { batch: boolean }): Promise<{ handle: string } | { outcomes: AiOutcome[] }> {
    if (!calls.length) return { outcomes: [] };
    if (opts.batch) {
      const b = await this.client.messages.batches.create({ requests: calls.map((c) => ({ custom_id: c.customId, params: params(this.model, c) })) });
      return { handle: b.id };
    }
    const outcomes: AiOutcome[] = [];
    let next = 0;
    const worker = async () => {
      while (next < calls.length) {
        const c = calls[next++];
        try {
          // Streamed so long outputs don't hit HTTP timeouts.
          const msg = await this.client.messages.stream(params(this.model, c)).finalMessage();
          outcomes.push(outcome(this.model, c.customId, msg, false));
        } catch (err) {
          outcomes.push({ customId: c.customId, ok: false, error: errorText(err), usage: null });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, calls.length) }, worker));
    return { outcomes };
  }

  async collect(handle: string): Promise<AiOutcome[] | null> {
    const b = await this.client.messages.batches.retrieve(handle);
    if (b.processing_status !== "ended") return null;
    const out: AiOutcome[] = [];
    for await (const r of await this.client.messages.batches.results(handle)) {
      if (r.result.type === "succeeded") out.push(outcome(this.model, r.custom_id, r.result.message, true));
      else out.push({ customId: r.custom_id, ok: false, error: r.result.type === "errored" ? `errored: ${r.result.error.error.type}` : r.result.type, usage: null });
    }
    return out;
  }
}

function errorText(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "authentication failed: set ANTHROPIC_API_KEY in .env.local or run `ant auth login`";
  if (err instanceof Anthropic.RateLimitError) return "rate limited";
  if (err instanceof Anthropic.BadRequestError) return `bad request: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `API error ${err.status}`;
  if (err instanceof Anthropic.APIConnectionError) return "connection error";
  return err instanceof Error ? err.message : String(err);
}
