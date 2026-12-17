import { classifyPosting } from "./classify";
import type { ClassifyResult } from "./classify";
import { classifyOpenAICompatible } from "./classifyOpenAI";
import { normalizeDeadlineText } from "./deadlineText";
import { ModelError } from "./errors";
import { ruleClassify } from "./ruleClassify";

export type TextClassifier = (text: string) => Promise<ClassifyResult>;
export interface ChainStep {
  name: string;
  run: TextClassifier;
}
type Env = Record<string, string | undefined>;

// Errors where another model or provider may still succeed.
export function isSwitchable(e: unknown): boolean {
  return (
    e instanceof ModelError &&
    (e.code === "MODEL_TIMEOUT" ||
      e.code === "MODEL_RATE_LIMITED" ||
      e.code === "MODEL_INVALID_OUTPUT" ||
      (e.code === "MODEL_HTTP_ERROR" && (e.status ?? 0) >= 500))
  );
}

function withNormalizedDeadlines(result: ClassifyResult): ClassifyResult {
  return {
    ...result,
    postings: result.postings.map((p) => ({
      ...p,
      deadlineText: normalizeDeadlineText(p.deadlineText),
    })),
  };
}
export function chain(
  steps: ChainStep[],
  onSwitch?: (from: string, to: string, error: ModelError) => void,
): TextClassifier {
  if (steps.length === 0)
    throw new Error("classifier chain needs at least one step");
  return async (text) => {
    let last: unknown;
    for (let i = 0; i < steps.length; i++) {
      try {
        return withNormalizedDeadlines(await steps[i].run(text));
      } catch (e) {
        if (!isSwitchable(e)) throw e;
        last = e;
        if (onSwitch && i + 1 < steps.length)
          onSwitch(steps[i].name, steps[i + 1].name, e as ModelError);
      }
    }
    throw last;
  };
}

export function buildSteps(env: Env = process.env): ChainStep[] {
  const others: ChainStep[] = [];

  if (env.GH_MODELS_TOKEN && env.GH_MODELS_MODEL) {
    const apiKey = env.GH_MODELS_TOKEN;
    const model = env.GH_MODELS_MODEL;
    others.push({
      name: `github:${model}`,
      run: (t) =>
        classifyOpenAICompatible(t, {
          baseUrl: "https://models.github.ai/inference",
          apiKey,
          model,
        }),
    });
  }
  if (env.GROQ_API_KEY && env.GROQ_MODEL) {
    const apiKey = env.GROQ_API_KEY;
    const model = env.GROQ_MODEL;
    others.push({
      name: `groq:${model}`,
      run: (t) =>
        classifyOpenAICompatible(t, {
          baseUrl: "https://api.groq.com/openai/v1",
          apiKey,
          model,
        }),
    });
  }
  if (env.OPENROUTER_API_KEY && env.OPENROUTER_MODEL) {
    const apiKey = env.OPENROUTER_API_KEY;
    const model = env.OPENROUTER_MODEL;
    others.push({
      name: `openrouter:${model}`,
      run: (t) =>
        classifyOpenAICompatible(t, {
          baseUrl: "https://openrouter.ai/api/v1",
          apiKey,
          model,
        }),
    });
  }

  const gemini: ChainStep[] = [];
  const primary = env.GEMINI_MODEL;
  const fallback = env.GEMINI_FALLBACK_MODEL;
  // Keep a Gemini step when nothing else is configured so a missing key or model gives a clear error.
  if (env.GEMINI_API_KEY || others.length === 0) {
    gemini.push({
      name: `gemini:${primary ?? "default"}`,
      run: (t) => classifyPosting(t, primary ? { model: primary } : undefined),
    });
    if (fallback && fallback !== primary) {
      gemini.push({
        name: `gemini:${fallback}`,
        run: (t) => classifyPosting(t, { model: fallback }),
      });
    }
  }

  const steps = [...gemini, ...others];
  if (env.ENABLE_RULES_FALLBACK === "1") {
    steps.push({ name: "rules", run: async (t) => ruleClassify(t) });
  }
  return steps;
}

export function buildClassifier(
  env: Env = process.env,
  log: (m: string) => void = console.log,
): TextClassifier {
  return chain(buildSteps(env), (from, to, e) =>
    log(`classifier ${from} failed (${e.code}), trying ${to}`),
  );
}
