import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BuyButton } from "../src/components/BuyButton";
import { createIdempotencyKey } from "@/lib/idempotency";

vi.mock("@/lib/idempotency", () => ({
  createIdempotencyKey: vi.fn(),
}));

const mockedCreateKey = vi.mocked(createIdempotencyKey);

describe("BuyButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedCreateKey.mockReturnValue("test-idempotency-key");
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("sends checkout request and redirects when checkout succeeds", async () => {
    const mockedWindow = Object.create(window);
    Object.defineProperty(mockedWindow, "location", {
      configurable: true,
      value: { href: "" },
    });
    vi.stubGlobal("window", mockedWindow);

    vi.mocked(fetch).mockResolvedValue({
      json: async () => ({ url: "https://example.com/checkout" }),
    } as Response);

    render(<BuyButton productId="product-123" />);

    fireEvent.click(screen.getByRole("button", { name: /buy now/i }));

    await waitFor(() => {
      expect(window.location.href).toBe("https://example.com/checkout");
    });

    expect(fetch).toHaveBeenCalledWith(
      "/api/checkout",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "test-idempotency-key",
        },
        body: JSON.stringify({ productId: "product-123", quantity: 1 }),
      })
    );

    expect(mockedCreateKey).toHaveBeenCalledTimes(1);
  });

  it("displays the API error when checkout fails", async () => {
    vi.mocked(fetch).mockResolvedValue({
      json: async () => ({ error: "Product unavailable" }),
    } as Response);

    render(<BuyButton productId="product-123" />);

    fireEvent.click(screen.getByRole("button", { name: /buy now/i }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Product unavailable"
    );
  });

  it("displays the fallback error when the API provides no error", async () => {
    vi.mocked(fetch).mockResolvedValue({
      json: async () => ({}),
    } as Response);

    render(<BuyButton productId="product-123" />);

    fireEvent.click(screen.getByRole("button", { name: /buy now/i }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Checkout failed"
    );
  });

  it("displays a network error when the request throws", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("Network failure"));

    render(<BuyButton productId="product-123" />);

    fireEvent.click(screen.getByRole("button", { name: /buy now/i }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Network error, try again"
    );
  });

  it("reuses the same idempotency key when retrying", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        json: async () => ({ error: "Temporary failure" }),
      } as Response)
      .mockResolvedValueOnce({
        json: async () => ({ error: "Another failure" }),
      } as Response);

    render(<BuyButton productId="product-123" />);

    const button = screen.getByRole("button", { name: /buy now/i });

    fireEvent.click(button);
    await screen.findByText("Temporary failure");

    fireEvent.click(button);
    await screen.findByText("Another failure");

    expect(mockedCreateKey).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);

    const firstRequest = vi.mocked(fetch).mock.calls[0][1];
    const secondRequest = vi.mocked(fetch).mock.calls[1][1];

    expect(firstRequest?.headers).toEqual(secondRequest?.headers);
  });

  it("shows sold out and prevents checkout when disabled", () => {
    render(<BuyButton productId="product-123" disabled />);

    const button = screen.getByRole("button", { name: "Sold out" });

    expect((button as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(button);

    expect(fetch).not.toHaveBeenCalled();
  });
});
