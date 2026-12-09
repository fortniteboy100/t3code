import { describe, expect, it } from "vite-plus/test";

import { resolveThreadListStatus, type ThreadListStatusInput } from "./threadStatus.ts";

function failedThread(runtime: Partial<NonNullable<ThreadListStatusInput["runtime"]>>) {
  return {
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: undefined,
    pendingGuestMessageCount: 0,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    runtime: {
      status: "failed",
      activeRunId: null,
      providerInstanceId: "codex",
      providerName: null,
      lastError: "boom",
      ...runtime,
    },
  } as unknown as ThreadListStatusInput;
}

describe("resolveThreadListStatus for a failed run", () => {
  it("shows a real error as failed, a usage limit as limited and a stop as ready", () => {
    expect(resolveThreadListStatus(failedThread({ lastErrorClass: "provider_error" }))).toBe(
      "failed",
    );
    expect(resolveThreadListStatus(failedThread({}))).toBe("failed");
    expect(resolveThreadListStatus(failedThread({ lastErrorClass: "usage_limit" }))).toBe(
      "limited",
    );
    expect(resolveThreadListStatus(failedThread({ lastErrorCode: "rate_limited" }))).toBe(
      "limited",
    );
    expect(
      resolveThreadListStatus(failedThread({ lastErrorCode: "process_killed_by_signal" })),
    ).toBe("ready");
  });
});
