import { describe, expect, it, vi } from "vitest";
import { buildSteps, chain, type ChainStep } from "@/lib/classifyChain";
import { ModelError } from "@/lib/errors";

const ok = { postings: [], truncated: false };
const step = (name: string, run: (t: string) => Promise<typeof ok>) => ({
  name,
  run,
});

describe("chain", () => {
  it("normalizes deadline text from any step", async () => {
    const raw: ChainStep = {
      name: "a",
      run: async () => ({
        postings: [
          {
            isInternship: true,
            title: "A",
            deadlineText: "Apply by 31 Dec 2026",
            applyUrl: null,
          },
        ],
        truncated: false,
      }),
    };
    const r = await chain([raw])("t");
    expect(r.postings[0].deadlineText).toBe("31 Dec 2026");
  });
  it("returns the first success and skips later steps", async () => {
    const second = vi.fn(async () => ok);
    const c = chain([step("a", async () => ok), step("b", second)]);
    await c("t");
    expect(second).not.toHaveBeenCalled();
  });

  for (const err of [
    new ModelError("MODEL_TIMEOUT", "x"),
    new ModelError("MODEL_RATE_LIMITED", "x", 429),
    new ModelError("MODEL_INVALID_OUTPUT", "x"),
    new ModelError("MODEL_HTTP_ERROR", "x", 503),
  ]) {
    it(`switches on ${err.code}`, async () => {
      const onSwitch = vi.fn();
      const c = chain(
        [
          step("a", async () => {
            throw err;
          }),
          step("b", async () => ok),
        ],
        onSwitch,
      );
      await expect(c("t")).resolves.toEqual(ok);
      expect(onSwitch).toHaveBeenCalledWith("a", "b", err);
    });
  }

  it("does not switch on 4xx or other errors", async () => {
    const second = vi.fn(async () => ok);
    const c = chain([
      step("a", async () => {
        throw new ModelError("MODEL_HTTP_ERROR", "x", 403);
      }),
      step("b", second),
    ]);
    await expect(c("t")).rejects.toMatchObject({ status: 403 });
    const d = chain([
      step("a", async () => {
        throw new Error("config");
      }),
      step("b", second),
    ]);
    await expect(d("t")).rejects.toThrow("config");
    expect(second).not.toHaveBeenCalled();
  });

  it("throws the last error when every step fails", async () => {
    const last = new ModelError("MODEL_TIMEOUT", "last");
    const c = chain([
      step("a", async () => {
        throw new ModelError("MODEL_TIMEOUT", "first");
      }),
      step("b", async () => {
        throw last;
      }),
    ]);
    await expect(c("t")).rejects.toBe(last);
  });
});

describe("buildSteps", () => {
  it("orders gemini, fallback gemini, github, groq, openrouter, rules", () => {
    const names = buildSteps({
      GEMINI_API_KEY: "k",
      GEMINI_MODEL: "a",
      GEMINI_FALLBACK_MODEL: "b",
      GH_MODELS_TOKEN: "t",
      GH_MODELS_MODEL: "openai/x",
      GROQ_API_KEY: "g",
      GROQ_MODEL: "m",
      OPENROUTER_API_KEY: "o",
      OPENROUTER_MODEL: "z:free",
      ENABLE_RULES_FALLBACK: "1",
    }).map((s) => s.name);
    expect(names).toEqual([
      "gemini:a",
      "gemini:b",
      "github:openai/x",
      "groq:m",
      "openrouter:z:free",
      "rules",
    ]);
  });

  it("skips providers missing a key or model, and rules are off by default", () => {
    const names = buildSteps({
      GEMINI_API_KEY: "k",
      GEMINI_MODEL: "a",
      GROQ_API_KEY: "g",
    }).map((s) => s.name);
    expect(names).toEqual(["gemini:a"]);
  });

  it("keeps a gemini step when nothing else is configured", () => {
    expect(buildSteps({}).map((s) => s.name)).toEqual(["gemini:default"]);
  });

  it("omits gemini when only another provider is configured", () => {
    expect(
      buildSteps({ GROQ_API_KEY: "g", GROQ_MODEL: "m" }).map((s) => s.name),
    ).toEqual(["groq:m"]);
  });
});
