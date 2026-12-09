import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { classifyRunFailure, failureClearVisitTime, isFailureAcknowledged } from "./runFailure.ts";

describe("classifyRunFailure", () => {
  it("calls a usage limit a pause, by class or by a listed code", () => {
    expect(classifyRunFailure({ lastErrorClass: "usage_limit" })).toBe("paused");
    expect(classifyRunFailure({ lastErrorClass: "usage_limit", lastErrorCode: "x" })).toBe(
      "paused",
    );
    for (const code of ["usage_limit", "rate_limited", "api_error_429"]) {
      expect(classifyRunFailure({ lastErrorClass: null, lastErrorCode: code })).toBe("paused");
      expect(classifyRunFailure({ lastErrorCode: code })).toBe("paused");
    }
  });

  it("calls a stop the user asked for, or a killed provider process, a stop", () => {
    expect(classifyRunFailure({ stopRequested: true, lastErrorClass: "provider_error" })).toBe(
      "stopped",
    );
    expect(classifyRunFailure({ lastErrorCode: "process_killed_by_signal" })).toBe("stopped");
    expect(
      classifyRunFailure({
        lastErrorClass: "transport_error",
        lastErrorCode: "process_killed_by_signal",
      }),
    ).toBe("stopped");
  });

  it("keeps real errors failed, and never reads the wording", () => {
    expect(classifyRunFailure({})).toBe("failed");
    expect(
      classifyRunFailure({ lastErrorClass: "provider_error", lastErrorCode: "api_error_500" }),
    ).toBe("failed");
    expect(
      classifyRunFailure({ lastErrorClass: "unknown", lastErrorCode: "process_exited_nonzero" }),
    ).toBe("failed");
    // A provider's own class wins over a code that merely looks like a limit.
    expect(
      classifyRunFailure({ lastErrorClass: "provider_error", lastErrorCode: "rate_limited" }),
    ).toBe("failed");
    expect(classifyRunFailure({ stopRequested: false })).toBe("failed");
  });

  it("reads a /compact the limit stopped as a pause, and any other failed compaction as a failure", () => {
    // The adapter records a limited /compact as class usage_limit with code compaction_failed.
    expect(
      classifyRunFailure({ lastErrorClass: "usage_limit", lastErrorCode: "compaction_failed" }),
    ).toBe("paused");
    // A compaction can fail for real reasons, so the code alone is never a pause.
    expect(classifyRunFailure({ lastErrorCode: "compaction_failed" })).toBe("failed");
    expect(
      classifyRunFailure({ lastErrorClass: "provider_error", lastErrorCode: "compaction_failed" }),
    ).toBe("failed");
  });

  it("a limit beats a stop request: the run ended because of the limit", () => {
    expect(classifyRunFailure({ lastErrorClass: "usage_limit", stopRequested: true })).toBe(
      "paused",
    );
  });
});

describe("acknowledging a failure", () => {
  const failedAt = "2026-12-09T05:00:00.000Z";

  it("is acknowledged once the thread was visited or cleared at or after the failure", () => {
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: null })).toBe(false);
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: undefined })).toBe(false);
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: "2026-12-09T04:59:59.999Z" })).toBe(
      false,
    );
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: failedAt })).toBe(true);
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: "2026-12-09T06:00:00Z" })).toBe(true);
  });

  it("never hides a failure it cannot date", () => {
    expect(isFailureAcknowledged({ failedAt: null, lastVisitedAt: "2026-12-09T06:00:00Z" })).toBe(
      false,
    );
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: "garbage" })).toBe(false);
  });

  it("a cleared failure stays cleared, and a newer failure shows again", () => {
    const failedAtMs = Date.parse(failedAt);
    const clearedAt = failureClearVisitTime(failedAt, failedAtMs + 60_000);
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: clearedAt })).toBe(true);
    // Reloading, or looking again later, changes nothing.
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: clearedAt })).toBe(true);
    const nextFailure = DateTime.formatIso(DateTime.makeUnsafe(failedAtMs + 3 * 60_000));
    expect(isFailureAcknowledged({ failedAt: nextFailure, lastVisitedAt: clearedAt })).toBe(false);
  });

  it("clears with a time that is never before the failure, even on a slow clock", () => {
    const failedAtMs = Date.parse(failedAt);
    const slow = failureClearVisitTime(failedAt, failedAtMs - 5 * 60_000);
    expect(Date.parse(slow)).toBe(failedAtMs + 1);
    expect(isFailureAcknowledged({ failedAt, lastVisitedAt: slow })).toBe(true);
    expect(failureClearVisitTime(null, 1_000)).toBe(DateTime.formatIso(DateTime.makeUnsafe(1_000)));
  });
});
