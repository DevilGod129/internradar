import { describe, expect, it, vi } from "vitest";
import { makeClassifier } from "@/lib/classifyFallback";
import { ModelError } from "@/lib/errors";

const ok = { postings: [], truncated: false };

describe("makeClassifier", () => {
  it("returns the base classifier when no fallback is set", () => {
    const base = vi.fn();
    expect(makeClassifier({ primary: "a" }, base)).toBe(base);
    expect(makeClassifier({ primary: "a", fallback: "a" }, base)).toBe(base);
  });

  it("uses the primary model first and does not touch the fallback on success", async () => {
    const base = vi.fn().mockResolvedValue(ok);
    const classify = makeClassifier({ primary: "a", fallback: "b" }, base);
    await classify("text");
    expect(base).toHaveBeenCalledTimes(1);
    expect(base.mock.calls[0][1]).toMatchObject({ model: "a" });
  });

  for (const err of [
    new ModelError("MODEL_TIMEOUT", "timeout"),
    new ModelError("MODEL_RATE_LIMITED", "quota", 429),
    new ModelError("MODEL_HTTP_ERROR", "overloaded", 503),
  ]) {
    it(`falls back to the second model on ${err.code}`, async () => {
      const base = vi.fn().mockRejectedValueOnce(err).mockResolvedValueOnce(ok);
      const classify = makeClassifier({ primary: "a", fallback: "b" }, base);
      await expect(classify("text")).resolves.toEqual(ok);
      expect(base).toHaveBeenCalledTimes(2);
      expect(base.mock.calls[1][1]).toMatchObject({ model: "b" });
    });
  }

  it("does not fall back on invalid output or client errors", async () => {
    for (const err of [
      new ModelError("MODEL_INVALID_OUTPUT", "bad json"),
      new ModelError("MODEL_HTTP_ERROR", "forbidden", 403),
    ]) {
      const base = vi.fn().mockRejectedValue(err);
      const classify = makeClassifier({ primary: "a", fallback: "b" }, base);
      await expect(classify("text")).rejects.toBe(err);
      expect(base).toHaveBeenCalledTimes(1);
    }
  });

  it("throws the fallback error when both models fail", async () => {
    const second = new ModelError("MODEL_TIMEOUT", "again");
    const base = vi
      .fn()
      .mockRejectedValueOnce(new ModelError("MODEL_TIMEOUT", "first"))
      .mockRejectedValueOnce(second);
    const classify = makeClassifier({ primary: "a", fallback: "b" }, base);
    await expect(classify("text")).rejects.toBe(second);
  });
});
