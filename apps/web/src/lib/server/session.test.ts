import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { checkCsrf, decodeSessionCookie, encodeSessionCookie } from "./session.js";

describe("web session cookie and CSRF helpers", () => {
  const secret = "test-session-secret-1234567890";

  it("signs, verifies, and rejects tampered or expired cookies", () => {
    const token = "raw-bearer-token-abc";
    const future = new Date(Date.now() + 60_000).toISOString();
    const encoded = encodeSessionCookie(token, future, secret);

    const decoded = decodeSessionCookie(encoded, secret);
    expect(decoded?.token).toBe(token);

    // Wrong secret rejected
    expect(decodeSessionCookie(encoded, "different-secret")).toBeNull();

    // Tampered payload rejected
    const [, sig] = encoded.split(".");
    const tampered = `${Buffer.from(JSON.stringify({ token: "evil", exp: Date.now() + 60_000 })).toString("base64url")}.${sig}`;
    expect(decodeSessionCookie(tampered, secret)).toBeNull();

    // Expired cookie rejected
    const expired = encodeSessionCookie(token, new Date(Date.now() - 1000).toISOString(), secret);
    expect(decodeSessionCookie(expired, secret)).toBeNull();
  });

  it("blocks cross-origin requests via CSRF check and allows same-origin", () => {
    const sameOrigin = new NextRequest("http://localhost:3000/api/profile", {
      method: "PUT",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    expect(checkCsrf(sameOrigin)).toBeNull();

    const crossOrigin = new NextRequest("http://localhost:3000/api/profile", {
      method: "PUT",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example.com",
      },
    });
    expect(checkCsrf(crossOrigin)?.status).toBe(403);

    const crossSite = new NextRequest("http://localhost:3000/api/profile", {
      method: "PUT",
      headers: {
        host: "localhost:3000",
        "sec-fetch-site": "cross-site",
      },
    });
    expect(checkCsrf(crossSite)?.status).toBe(403);
  });
});
