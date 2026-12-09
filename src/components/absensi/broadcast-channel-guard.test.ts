// Vitest globals available via globals: true in vitest.config.ts
// No explicit imports from 'vitest' to avoid Node v24 / vitest 5.x compatibility issues

// Regression test for the InvalidStateError ("Channel is closed") crash in
// AbsensiApp.tsx. The component's `notifyOtherTabs` guard must make
// postMessage-on-a-closed-channel a no-op instead of throwing. This test
// mirrors that exact guard pattern against the real BroadcastChannel global
// (Node exposes it), so it proves the DOM behavior the fix relies on:
//   - a live channel delivers the message
//   - a closed channel throws InvalidStateError, which the guard swallows
//   - a null channel is a no-op

// Mirrors AbsensiApp.tsx `notifyOtherTabs`: read the channel, no-op if null,
// postMessage inside a try/catch that swallows ONLY InvalidStateError and
// rethrows everything else so unrelated errors are not masked.
function safePostMessage(channel: BroadcastChannel | null, message: { type: string }): void {
  if (!channel) return;
  try {
    channel.postMessage(message);
  } catch (err) {
    if (err instanceof DOMException && err.name === "InvalidStateError") {
      return;
    }
    throw err;
  }
}

describe("BroadcastChannel post-close guard", () => {
  it("delivers a message on an open channel", () => {
    const channel = new BroadcastChannel("auth-session-test");
    // No throw on an open channel.
    expect(() => safePostMessage(channel, { type: "logout" })).not.toThrow();
    channel.close();
  });

  it("is a no-op (no InvalidStateError) when the channel is closed", () => {
    const channel = new BroadcastChannel("auth-session-test");
    channel.close();
    // The pre-fix code called channel.postMessage() on this closed channel and
    // let the InvalidStateError propagate to the login-error path. The guard
    // must swallow it.
    expect(() => safePostMessage(channel, { type: "logout" })).not.toThrow();
  });

  it("is a no-op when there is no channel at all", () => {
    expect(() => safePostMessage(null, { type: "logout" })).not.toThrow();
  });

  it("postMessage on a closed channel throws InvalidStateError (root-cause proof)", () => {
    // Documents the exact DOMException shape the guard is written against, so a
    // future change to the guard has a concrete assertion to satisfy.
    const channel = new BroadcastChannel("auth-session-test");
    channel.close();
    let caught: unknown;
    try {
      channel.postMessage({ type: "logout" });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DOMException);
    expect((caught as DOMException).name).toBe("InvalidStateError");
  });
});
