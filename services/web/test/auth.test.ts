import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: vi.fn(),
  cookies: vi.fn(),
}));

vi.mock("../src/lib/transaction", () => ({
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
}));

import { headers, cookies } from "next/headers";
import {
  tokenActor,
  sessionActor,
  makeSession,
  currentActor,
  requireRole,
  internalAuth,
  sameOrigin,
} from "../src/lib/auth";

const ADMIN_TOKEN = "admin-token-for-unit-tests-123456";
const SESSION_SECRET = "unit-test-session-secret-at-least-32-characters";

describe("Web authentication", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.ADMIN_TOKENS = JSON.stringify([
      { name: "Alice", role: "admin", token: ADMIN_TOKEN },
      { name: "Bob", role: "finance", token: "finance-token-for-unit-tests-123456" },
      { name: "Sam", role: "ops", token: "ops-token-for-unit-tests-123456" },
    ]);
    process.env.SESSION_SECRET = SESSION_SECRET;
    delete process.env.MAINTENANCE_TOKEN;
    delete process.env.APP_URL;
  });

  it("accepts a configured admin token", () => {
    expect(tokenActor(ADMIN_TOKEN)).toEqual({ name: "Alice", role: "admin" });
  });

  it("rejects unknown, short, malformed and invalid-role tokens", () => {
    expect(tokenActor("unknown-token")).toBeNull();
    expect(tokenActor("short")).toBeNull();

    process.env.ADMIN_TOKENS = "not-json";
    expect(tokenActor(ADMIN_TOKEN)).toBeNull();

    process.env.ADMIN_TOKENS = JSON.stringify({ name: "Alice" });
    expect(tokenActor(ADMIN_TOKEN)).toBeNull();

    process.env.ADMIN_TOKENS = JSON.stringify([
      { name: "Eve", role: "customer", token: ADMIN_TOKEN },
    ]);
    expect(tokenActor(ADMIN_TOKEN)).toBeNull();
  });

  it("creates and validates a signed session", () => {
    const session = makeSession(ADMIN_TOKEN);
    expect(sessionActor(session)).toEqual({ name: "Alice", role: "admin" });
  });

  it("rejects invalid sessions and requires a sufficiently long secret", () => {
    const session = makeSession(ADMIN_TOKEN);
    expect(sessionActor("invalid.session")).toBeNull();
    expect(sessionActor(`${session}tampered`)).toBeNull();

    delete process.env.SESSION_SECRET;
    expect(sessionActor(session)).toBeNull();
    expect(() => makeSession(ADMIN_TOKEN)).toThrow(
      "Configure SESSION_SECRET (32+ characters)",
    );
  });

  it("rejects expired sessions", () => {
    const { createHmac } = require("crypto");
    const payload = Buffer.from(JSON.stringify({
      name: "Alice",
      tokenHash: require("crypto").createHash("sha256").update(ADMIN_TOKEN).digest("hex"),
      exp: Date.now() - 1000,
    })).toString("base64url");

    const signature = createHmac("sha256", SESSION_SECRET)
      .update(payload)
      .digest("hex");

    expect(sessionActor(`${payload}.${signature}`)).toBeNull();
  });

  it("uses the bearer token before the session cookie", async () => {
    vi.mocked(headers).mockResolvedValue({
      get: () => `Bearer ${ADMIN_TOKEN}`,
    } as never);

    expect(await currentActor()).toEqual({ name: "Alice", role: "admin" });
  });

  it("falls back to the session cookie when no bearer token exists", async () => {
    const session = makeSession(ADMIN_TOKEN);

    vi.mocked(headers).mockResolvedValue({
      get: () => null,
    } as never);

    vi.mocked(cookies).mockResolvedValue({
      get: () => ({ value: session }),
    } as never);

    expect(await currentActor()).toEqual({ name: "Alice", role: "admin" });
  });

  it("allows admins and actors with the required role", async () => {
    vi.mocked(headers).mockResolvedValue({
      get: () => `Bearer ${ADMIN_TOKEN}`,
    } as never);

    expect(await requireRole(["finance"])).toEqual({
      name: "Alice",
      role: "admin",
    });

    vi.mocked(headers).mockResolvedValue({
      get: () => "Bearer finance-token-for-unit-tests-123456",
    } as never);

    expect(await requireRole(["finance"])).toEqual({
      name: "Bob",
      role: "finance",
    });
  });

  it("rejects unauthenticated and insufficiently privileged actors", async () => {
    vi.mocked(headers).mockResolvedValue({
      get: () => null,
    } as never);
    vi.mocked(cookies).mockResolvedValue({
      get: () => undefined,
    } as never);

    await expect(requireRole(["admin"])).rejects.toMatchObject({ status: 401 });

    vi.mocked(headers).mockResolvedValue({
      get: () => "Bearer ops-token-for-unit-tests-123456",
    } as never);

    await expect(requireRole(["finance"])).rejects.toMatchObject({ status: 403 });
  });

  it("validates internal worker authentication", () => {
    process.env.MAINTENANCE_TOKEN = "maintenance-token-for-unit-tests-123456";

    expect(() => internalAuth(new Request("http://localhost", {
      headers: { authorization: `Bearer ${process.env.MAINTENANCE_TOKEN}` },
    }))).not.toThrow();

    expect(() => internalAuth(new Request("http://localhost"))).toThrow();
    delete process.env.MAINTENANCE_TOKEN;
    expect(() => internalAuth(new Request("http://localhost"))).toThrow();
  });

  it("validates request origin when one is supplied", () => {
    process.env.APP_URL = "https://shop.example.com";

    expect(() => sameOrigin(new Request("https://shop.example.com", {
      headers: { origin: "https://shop.example.com" },
    }))).not.toThrow();

    expect(() => sameOrigin(new Request("https://shop.example.com", {
      headers: { origin: "https://attacker.example" },
    }))).toThrow();

    expect(() => sameOrigin(new Request("https://shop.example.com"))).not.toThrow();
  });
});
