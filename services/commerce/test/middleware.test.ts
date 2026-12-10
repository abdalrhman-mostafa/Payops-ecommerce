import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../src/middleware";

describe("Commerce middleware", () => {
  beforeEach(() => {
    delete process.env.COMMERCE_SERVICE_TOKEN;
  });

  it("allows the PayOps webhook without the service token", () => {
    const request = new NextRequest(
      "http://localhost/api/webhooks/payops",
    );

    const response = middleware(request);
    expect(response.status).toBe(200);
  });

  it("rejects requests when the service token is missing", () => {
    const request = new NextRequest("http://localhost/api/orders");
    const response = middleware(request);

    expect(response.status).toBe(401);
  });

  it("rejects a configured token shorter than 32 characters", () => {
    process.env.COMMERCE_SERVICE_TOKEN = "short-token";

    const request = new NextRequest("http://localhost/api/orders", {
      headers: { "x-service-token": "short-token" },
    });

    expect(middleware(request).status).toBe(401);
  });

  it("rejects an incorrect service token", () => {
    process.env.COMMERCE_SERVICE_TOKEN =
      "commerce-service-token-for-unit-tests-123456";

    const request = new NextRequest("http://localhost/api/orders", {
      headers: { "x-service-token": "incorrect-token" },
    });

    expect(middleware(request).status).toBe(401);
  });

  it("allows a request with the correct service token", () => {
    const token = "commerce-service-token-for-unit-tests-123456";
    process.env.COMMERCE_SERVICE_TOKEN = token;

    const request = new NextRequest("http://localhost/api/orders", {
      headers: { "x-service-token": token },
    });

    expect(middleware(request).status).toBe(200);
  });
});
