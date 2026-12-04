import { afterEach, describe, expect, it, vi } from "vitest";
import { adminEnabled, isAdmin } from "./admin";

const req = (authorization?: string) =>
  new Request("http://localhost/api/admin/catalog", { method: "DELETE", headers: authorization ? { authorization } : {} });
const TOKEN = "a".repeat(64);

afterEach(() => vi.unstubAllEnvs());

describe("admin access", () => {
  it("is disabled when ADMIN_TOKEN is unset or too short", () => {
    vi.stubEnv("ADMIN_TOKEN", "");
    expect(adminEnabled()).toBe(false);
    expect(isAdmin(req("Bearer "))).toBe(false);
    vi.stubEnv("ADMIN_TOKEN", "short-token");
    expect(adminEnabled()).toBe(false);
    expect(isAdmin(req("Bearer short-token"))).toBe(false);
  });

  it("accepts only the exact bearer token", () => {
    vi.stubEnv("ADMIN_TOKEN", TOKEN);
    expect(adminEnabled()).toBe(true);
    expect(isAdmin(req(`Bearer ${TOKEN}`))).toBe(true);
    expect(isAdmin(req(`bearer ${TOKEN}`))).toBe(true);
    expect(isAdmin(req(`Bearer ${TOKEN}x`))).toBe(false);
    expect(isAdmin(req(TOKEN))).toBe(false);
    expect(isAdmin(req())).toBe(false);
  });
});
