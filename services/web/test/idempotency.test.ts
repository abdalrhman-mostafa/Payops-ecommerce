import { describe, it, expect, afterEach, vi } from "vitest";
import { createIdempotencyKey } from "../src/lib/idempotency";

describe("createIdempotencyKey", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses crypto.randomUUID when available", () => {
    const randomUUID = vi.fn(() => "test-uuid-123");

    vi.stubGlobal("crypto", {
      randomUUID,
      getRandomValues: vi.fn(),
    });

    expect(createIdempotencyKey()).toBe("test-uuid-123");
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it("generates a UUID-shaped key using getRandomValues as fallback", () => {
    vi.stubGlobal("crypto", {
      randomUUID: undefined,
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(1);
        return bytes;
      },
    });

    const key = createIdempotencyKey();

    expect(key).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });
});
