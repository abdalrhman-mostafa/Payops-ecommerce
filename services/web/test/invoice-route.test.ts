import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../src/app/api/invoice/route";

const request = (url = "http://localhost/api/invoice?orderId=order-123") =>
  new Request(url, {
    headers: {
      cookie: "session=test-session",
      authorization: "Bearer customer-token",
    },
  });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("GET /api/invoice", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("INTERNAL_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("PAYOPS_URL", "https://payops.example");
    vi.stubEnv("PAYOPS_API_KEY", "test-api-key");
    fetchMock.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 400 when orderId is missing", async () => {
    const response = await GET(request("http://localhost/api/invoice"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "orderId parameter is required",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards customer credentials when fetching the order", async () => {
    fetchMock.mockResolvedValueOnce(json({ orders: [] }));

    await GET(request());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/customer/orders",
      expect.objectContaining({
        headers: expect.objectContaining({
          cookie: "session=test-session",
          authorization: "Bearer customer-token",
        }),
        cache: "no-store",
      })
    );
  });

  it("returns 404 when the customer order does not exist", async () => {
    fetchMock.mockResolvedValueOnce(json({ orders: [] }));

    const response = await GET(request());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Order not found" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("forwards upstream authentication errors", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Not authenticated" }, 401));

    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Not authenticated" });
  });

  it("uses a fallback message for an upstream error without a body message", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 403));

    const response = await GET(request());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Failed to fetch orders",
    });
  });

  it("returns 502 for other upstream order-service errors", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Unavailable" }, 500));

    const response = await GET(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "Failed to fetch invoice PDF",
    });
  });

  it("returns 503 when PayOps configuration is missing", async () => {
    vi.stubEnv("PAYOPS_API_KEY", "");
    fetchMock.mockResolvedValueOnce(
      json({ orders: [{ id: "order-123" }] })
    );

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "PayOps invoice service is not configured.",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("returns 202 when the PayOps invoice is still pending", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ orders: [{ id: "order-123" }] }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));

    const response = await GET(request());

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "pending" });
  });

  it.each([404, 409])(
    "passes through PayOps status %i and its error message",
    async (status) => {
      fetchMock
        .mockResolvedValueOnce(json({ orders: [{ id: "order-123" }] }))
        .mockResolvedValueOnce(json({ error: "Invoice unavailable" }, status));

      const response = await GET(request());

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        error: "Invoice unavailable",
      });
    }
  );

  it("uses a fallback message for PayOps 404 responses without an error", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ orders: [{ id: "order-123" }] }))
      .mockResolvedValueOnce(json({}, 404));

    const response = await GET(request());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Invoice unavailable",
    });
  });

  it("returns 502 when PayOps responds with another error", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ orders: [{ id: "order-123" }] }))
      .mockResolvedValueOnce(json({}, 500));

    const response = await GET(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "PayOps invoice service error.",
    });
  });

  it("returns the PDF with a sanitized filename on success", async () => {
    const pdf = new Uint8Array([37, 80, 68, 70]);

    fetchMock
      .mockResolvedValueOnce(json({ orders: [{ id: "order/123" }] }))
      .mockResolvedValueOnce(
        new Response(pdf, {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        })
      );

    const response = await GET(
      request("http://localhost/api/invoice?orderId=order%2F123")
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="invoice-order_123.pdf"'
    );
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(
      Array.from(pdf)
    );
  });

  it("returns 502 when fetching the order service throws", async () => {
    fetchMock.mockRejectedValueOnce(new Error("Network failure"));

    const response = await GET(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "Failed to fetch invoice PDF",
    });
  });
});
