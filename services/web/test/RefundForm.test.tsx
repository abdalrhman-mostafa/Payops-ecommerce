import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RefundForm } from "../src/components/RefundForm";

describe("RefundForm", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("submits the order ID and refund reason", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Refund unavailable" }),
    });

    render(<RefundForm orderId="order-123" />);

    fireEvent.change(screen.getByPlaceholderText("Refund reason"), {
      target: { value: "Item arrived damaged" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Full refund" }));

    await screen.findByText("Refund unavailable");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/refunds",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
          "Idempotency-Key": expect.any(String),
        }),
        body: JSON.stringify({
          orderId: "order-123",
          why: "Item arrived damaged",
        }),
      })
    );
  });

  it("displays the API error when the refund is rejected", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Refund already processed" }),
    });

    render(<RefundForm orderId="order-456" />);

    fireEvent.change(screen.getByPlaceholderText("Refund reason"), {
      target: { value: "Duplicate purchase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Full refund" }));

    expect(await screen.findByText("Refund already processed")).toBeTruthy();
  });

  it("displays a network error when the request fails", async () => {
    fetchMock.mockRejectedValueOnce(new Error("Network failure"));

    render(<RefundForm orderId="order-789" />);

    fireEvent.change(screen.getByPlaceholderText("Refund reason"), {
      target: { value: "Damaged item" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Full refund" }));

    expect(
      await screen.findByText("Network error. Retry uses the same key.")
    ).toBeTruthy();
  });

  it("reuses the same idempotency key when retrying", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("Network failure"))
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ error: "Refund unavailable" }),
      });

    render(<RefundForm orderId="order-123" />);

    fireEvent.change(screen.getByPlaceholderText("Refund reason"), {
      target: { value: "Damaged item" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Full refund" }));

    await screen.findByText("Network error. Retry uses the same key.");

    fireEvent.click(screen.getByRole("button", { name: "Full refund" }));

    await screen.findByText("Refund unavailable");

    const firstHeaders = fetchMock.mock.calls[0][1].headers;
    const secondHeaders = fetchMock.mock.calls[1][1].headers;

    expect(firstHeaders["Idempotency-Key"]).toBe(
      secondHeaders["Idempotency-Key"]
    );
  });
});
