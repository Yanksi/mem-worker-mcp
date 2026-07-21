import { describe, expect, it } from "vitest";

import {
  buildEndpoint,
  buildMemoryUrl,
  normalizeBaseUrl,
} from "../../src/mem0/endpoints.js";

describe("normalizeBaseUrl", () => {
  it.each([
    ["https://mem0.example.com", "https://mem0.example.com/v1/"],
    ["https://mem0.example.com/", "https://mem0.example.com/v1/"],
    ["https://mem0.example.com/v1", "https://mem0.example.com/v1/"],
    ["https://mem0.example.com/v1/", "https://mem0.example.com/v1/"],
    ["https://mem0.example.com/v1/v1", "https://mem0.example.com/v1/"],
    ["https://mem0.example.com/api", "https://mem0.example.com/api/v1/"],
  ])("normalizes %s without duplicating v1", (input, expected) => {
    expect(normalizeBaseUrl(input).href).toBe(expected);
  });

  it.each([
    "http://mem0.example.com",
    "ftp://mem0.example.com",
    "mem0.example.com",
    "https://user:password@mem0.example.com",
    "https://mem0.example.com?tenant=x",
    "https://mem0.example.com#fragment",
  ])("rejects unsafe base URL %s", (input) => {
    expect(() => normalizeBaseUrl(input)).toThrow();
  });

  it.each([
    "http://localhost:8787",
    "http://127.0.0.1:8787/v1",
    "http://127.12.34.56:8787",
    "http://[::1]:8787",
  ])("allows loopback HTTP for %s", (input) => {
    expect(normalizeBaseUrl(input).protocol).toBe("http:");
  });
});

describe("endpoint construction", () => {
  const baseUrl = new URL("https://mem0.example.com/v1/");

  it("appends endpoint paths under the normalized API root", () => {
    expect(buildEndpoint(baseUrl, "reflect").href).toBe(
      "https://mem0.example.com/v1/reflect",
    );
    expect(buildEndpoint(baseUrl, "/memories/search").href).toBe(
      "https://mem0.example.com/v1/memories/search",
    );
  });

  it("URL-encodes memory IDs and user identity query values", () => {
    expect(buildMemoryUrl(baseUrl, "a/b?c", "owner project").href).toBe(
      "https://mem0.example.com/v1/memories/a%2Fb%3Fc?user_id=owner+project",
    );
  });
});
