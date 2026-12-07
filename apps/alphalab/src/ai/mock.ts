// A deterministic provider for tests and dry plumbing runs: answers come
// from a function, nothing leaves the machine, and every call is recorded so
// tests can check who asked for what.

import { estimateUsd, type AiCall, type AiOutcome, type AiProvider } from "./provider";

export class MockProvider implements AiProvider {
  readonly provider = "mock";
  readonly model = "mock";
  readonly calls: AiCall[] = [];
  private pending = new Map<string, AiOutcome[]>();
  constructor(private answer: (c: AiCall) => unknown | Error) {}

  estimateUsd(calls: AiCall[], batch: boolean) {
    return estimateUsd("mock", calls, batch);
  }

  private run(c: AiCall, batch: boolean): AiOutcome {
    this.calls.push(c);
    const usage = { inputTokens: Math.ceil((c.system.length + c.prompt.length) / 4), outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, batch, costUsd: 0.001 };
    const a = this.answer(c);
    return a instanceof Error ? { customId: c.customId, ok: false, error: a.message, usage } : { customId: c.customId, ok: true, json: a, usage };
  }

  async submit(calls: AiCall[], opts: { batch: boolean }) {
    const outcomes = calls.map((c) => this.run(c, opts.batch));
    if (!opts.batch) return { outcomes };
    const handle = `mockbatch_${this.pending.size + 1}`;
    this.pending.set(handle, outcomes);
    return { handle };
  }

  async collect(handle: string) {
    return this.pending.get(handle) ?? null;
  }
}
