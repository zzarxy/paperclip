import { describe, expect, it } from "vitest";
import { classifyClaudeTerminalSessionFailure } from "./acp.js";
import { isClaudeProviderQuotaError } from "./parse.js";

// The Claude CLI reports the subscription session limit as "You've hit your
// 5-hour limit · resets 5:50pm (Asia/Bangkok)". Before the fix the hyphen kept
// it from matching, so the run failed as acpx_turn_failed and was retried at
// once instead of waiting for the reset.
const now = new Date("2026-12-08T10:40:00.000Z");

describe("Claude 5-hour limit", () => {
  it("is a provider quota error", () => {
    expect(isClaudeProviderQuotaError({ errorMessage: "You've hit your 5-hour limit · resets 5:50pm (Asia/Bangkok)" })).toBe(true);
  });

  it("classifies the typed ACP limit failure as provider_quota with the reset time", () => {
    const result = classifyClaudeTerminalSessionFailure(
      { category: "limit", title: "You've hit your 5-hour limit · resets 5:50pm (Asia/Bangkok)" },
      now,
    );
    expect(result?.errorCode).toBe("provider_quota");
    // 5:50pm in Bangkok (UTC+7) is 10:50 UTC on the same day.
    expect(result?.retryNotBefore).toBe("2026-12-08T10:50:00.000Z");
  });

  it("still ignores non-quota limits", () => {
    expect(classifyClaudeTerminalSessionFailure({ category: "limit", title: "Context window exceeded" }, now)).toBeNull();
  });
});
