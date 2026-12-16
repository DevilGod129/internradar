import { classifyPosting } from "./classify";
import { ModelError } from "./errors";

type Classifier = typeof classifyPosting;

export interface ModelChoice {
  primary?: string;
  fallback?: string;
}

function switchable(e: unknown): boolean {
  return (
    e instanceof ModelError &&
    (e.code === "MODEL_TIMEOUT" ||
      e.code === "MODEL_RATE_LIMITED" ||
      (e.code === "MODEL_HTTP_ERROR" && (e.status ?? 0) >= 500))
  );
}

export function makeClassifier(
  choice: ModelChoice,
  base: Classifier = classifyPosting,
): Classifier {
  const { primary, fallback } = choice;
  if (!fallback || fallback === primary) return base;
  return async (text, options) => {
    try {
      return await base(text, { ...options, model: options?.model ?? primary });
    } catch (e) {
      if (!switchable(e)) throw e;
      return base(text, { ...options, model: fallback });
    }
  };
}
