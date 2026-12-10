import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CartProvider, CartView, useCart } from "../src/components/Cart";
import { DEMO_PRODUCTS } from "../src/lib/demo";

const { routerPush, pathname } = vi.hoisted(() => ({
  routerPush: vi.fn(),
  pathname: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
  usePathname: pathname,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("../src/components/ProductArt", () => ({
  ProductArt: ({ name }: { name: string }) => <div>{name}</div>,
}));

function CartProbe() {
  const cart = useCart();

  return (
    <div>
      <p data-testid="count">{cart.count}</p>
      <p data-testid="subtotal">{cart.subtotal}</p>
      <p data-testid="ready">{String(cart.ready)}</p>
      <p data-testid="uncertain">{String(cart.uncertain)}</p>
      <p data-testid="logged">{String(cart.logged)}</p>
      <p role="status">{cart.message}</p>
      <button onClick={() => cart.add(DEMO_PRODUCTS[0])}>Add hoodie</button>
      <button onClick={() => cart.setQuantity(DEMO_PRODUCTS[0].id, 20)}>Set quantity high</button>
      <button onClick={() => cart.setQuantity(DEMO_PRODUCTS[0].id, 0)}>Set quantity zero</button>
      <button onClick={() => cart.removeLine(DEMO_PRODUCTS[0].id)}>Remove hoodie</button>
      <input
        aria-label="Coupon code"
        value={cart.coupon}
        onChange={(e) => cart.setCoupon(e.target.value)}
      />
      <button onClick={() => cart.applyCoupon()}>Apply coupon</button>
      <button onClick={() => cart.checkout()}>Checkout</button>
    </div>
  );
}

function renderCart(view: "probe" | "view" = "probe") {
  return render(
    <CartProvider>
      {view === "probe" ? <CartProbe /> : <CartView />}
    </CartProvider>
  );
}

describe("Cart", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    fetchMock.mockReset();
    routerPush.mockReset();
    pathname.mockReturnValue("/cart");

    vi.stubGlobal("fetch", fetchMock);

    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      return { ok: true, json: async () => ({}) };
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("restores valid saved cart items and displays the cart", async () => {
    localStorage.setItem("payops-cart-v2", JSON.stringify([
      { product: DEMO_PRODUCTS[0], quantity: 15 },
      { product: { id: "invalid", priceCents: "wrong" }, quantity: 2 },
    ]));

    renderCart("view");

    expect(await screen.findByRole("link", { name: "Aurora Hoodie" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /your cart/i })).toBeTruthy();
    expect(screen.getByLabelText("Quantity for Aurora Hoodie")).toHaveProperty("value", "10");
  });

  it("adds products, increments existing items, and navigates to the cart", async () => {
    renderCart();

    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));

    fireEvent.click(screen.getByRole("button", { name: "Add hoodie" }));
    fireEvent.click(screen.getByRole("button", { name: "Add hoodie" }));

    expect(screen.getByTestId("count").textContent).toBe("2");
    expect(screen.getByTestId("subtotal").textContent).toBe("290000");
    expect(routerPush).toHaveBeenCalledWith("/cart");
  });

  it("clamps quantities and removes products", async () => {
    localStorage.setItem("payops-cart-v2", JSON.stringify([
      { product: DEMO_PRODUCTS[0], quantity: 2 },
    ]));

    renderCart();

    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("2"));

    fireEvent.click(screen.getByRole("button", { name: "Set quantity high" }));
    expect(screen.getByTestId("count").textContent).toBe("10");

    fireEvent.click(screen.getByRole("button", { name: "Set quantity zero" }));
    expect(screen.getByTestId("count").textContent).toBe("1");

    fireEvent.click(screen.getByRole("button", { name: "Remove hoodie" }));
    expect(screen.getByTestId("count").textContent).toBe("0");
  });

  it("applies a coupon and displays the verified discount", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      if (url === "/api/marketplace/coupon") {
        return { ok: true, json: async () => ({ discountCents: 2500, code: "SAVE25" }) };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));

    fireEvent.click(screen.getByRole("button", { name: "Add hoodie" }));
    fireEvent.change(screen.getByLabelText("Coupon code"), {
      target: { value: "SAVE25" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply coupon" }));
    });

    expect(await screen.findByText(/coupon applied/i)).toBeTruthy();
  });

  it("shows an error when coupon validation fails", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      if (url === "/api/marketplace/coupon") {
        return { ok: false, json: async () => ({ error: "Invalid coupon" }) };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));

    fireEvent.change(screen.getByLabelText("Coupon code"), {
      target: { value: "BADCODE" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Apply coupon" }));
    });

    expect(await screen.findByText("Invalid coupon")).toBeTruthy();
  });

  it("handles checkout input errors without marking the attempt uncertain", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      if (url === "/api/customer/cart") {
        return { ok: false, json: async () => ({ error: "Stock changed" }) };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Checkout" }));
    });

    expect(await screen.findByText(/Stock changed/)).toBeTruthy();
    expect(screen.getByTestId("uncertain").textContent).toBe("false");
  });

  it("marks a failed server checkout as uncertain", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      if (url === "/api/marketplace/checkout") {
        return {
          ok: false,
          status: 500,
          json: async () => ({ error: "Payment service unavailable" }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Checkout" }));
    });

    expect(await screen.findByText(/Payment service unavailable/)).toBeTruthy();
    expect(screen.getByTestId("uncertain").textContent).toBe("true");
    expect(sessionStorage.getItem("payops-checkout-attempt")).toBeTruthy();
  });

  it("merges locally saved items into an authenticated empty remote cart", async () => {
    localStorage.setItem("payops-cart-v2", JSON.stringify([
      { product: DEMO_PRODUCTS[0], quantity: 2 },
    ]));

    fetchMock.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({
          customer: { id: "customer-1", name: "Test Customer" },
        }) };
      }
      if (url === "/api/customer/cart" && (!options || !options.method || options.method === "GET")) {
        return { ok: true, json: async () => ({ lines: [] }) };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => {
      expect(screen.getByTestId("logged").textContent).toBe("true");
      expect(localStorage.getItem("payops-cart-owner")).toBe("customer-1");
    });

    await waitFor(() => {
      const mergeCall = fetchMock.mock.calls.find(
        ([url, options]) =>
          url === "/api/customer/cart" &&
          options?.method === "PUT" &&
          JSON.parse(String(options.body)).items?.[0]?.productId === DEMO_PRODUCTS[0].id
      );
      expect(mergeCall).toBeTruthy();
    });
  });

  it("restores a previously interrupted checkout attempt", async () => {
    const address = {
      name: "Test Customer",
      phone: "01000000000",
      street: "Test Street",
      city: "Cairo",
      country: "Egypt",
    };

    sessionStorage.setItem("payops-checkout-attempt", JSON.stringify({
      key: "existing-idempotency-key",
      body: JSON.stringify({
        items: [],
        coupon: "SAVE10",
        address,
      }),
    }));

    renderCart();

    await waitFor(() => {
      expect(screen.getByTestId("uncertain").textContent).toBe("true");
      expect(screen.getByText(/previous checkout needs a retry/i)).toBeTruthy();
    });
  });

  it("removes purchased quantities after finding a paid pending order", async () => {
    localStorage.setItem("payops-cart-v2", JSON.stringify([
      { product: DEMO_PRODUCTS[0], quantity: 3 },
    ]));

    sessionStorage.setItem("payops-checkout-items", JSON.stringify({
      orderId: "order-123",
      items: [{ productId: DEMO_PRODUCTS[0].id, quantity: 2 }],
    }));

    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      if (url === "/api/customer/orders") {
        return {
          ok: true,
          json: async () => ({
            orders: [{ id: "order-123", status: "PAID" }],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("1");
      expect(sessionStorage.getItem("payops-checkout-items")).toBeNull();
      expect(sessionStorage.getItem("payops-checkout-attempt")).toBeNull();
    });
  });


  it("polls the checkout success page and removes purchased items", async () => {
    pathname.mockReturnValue("/checkout/success");

    localStorage.setItem("payops-cart-v2", JSON.stringify([
      { product: DEMO_PRODUCTS[0], quantity: 3 },
    ]));

    sessionStorage.setItem("payops-checkout-items", JSON.stringify({
      orderId: "paid-order",
      items: [{ productId: DEMO_PRODUCTS[0].id, quantity: 2 }],
    }));

    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      if (url === "/api/customer/orders") {
        return {
          ok: true,
          json: async () => ({
            orders: [{ id: "paid-order", status: "PAID" }],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("1");
      expect(sessionStorage.getItem("payops-checkout-items")).toBeNull();
    });

    expect(
      fetchMock.mock.calls.some(
        ([url, options]) =>
          url === "/api/customer/orders" &&
          options?.cache === "no-store"
      )
    ).toBe(true);
  });

  it("saves successful checkout details and clears the retry attempt", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "/api/customer/auth") {
        return { ok: true, json: async () => ({ customer: null }) };
      }
      if (url === "/api/marketplace/checkout") {
        return {
          ok: true,
          json: async () => ({
            orderId: "new-order-456",
            url: "https://payments.example/checkout",
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    renderCart();

    await waitFor(() => {
      expect(screen.getByTestId("ready").textContent).toBe("true");
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Checkout" }));
    });

    await waitFor(() => {
      const pending = JSON.parse(
        sessionStorage.getItem("payops-checkout-items") || "null"
      );
      expect(pending?.orderId).toBe("new-order-456");
      expect(sessionStorage.getItem("payops-checkout-attempt")).toBeNull();
    });

    expect(
      fetchMock.mock.calls.some(
        ([url, options]) =>
          url === "/api/marketplace/checkout" &&
          options?.method === "POST" &&
          options.headers?.["Idempotency-Key"]
      )
    ).toBe(true);
  });

});
