function containsControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 31 || codePoint === 127);
  });
}

function isLoopback(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (
    normalized === "localhost" ||
    normalized === "[::1]" ||
    normalized === "::1"
  ) {
    return true;
  }

  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(
    normalized,
  );
  if (match === null) {
    return false;
  }

  const octets = match.slice(1).map(Number);
  return (
    octets.every((octet) => octet >= 0 && octet <= 255) && octets[0] === 127
  );
}

export function normalizeBaseUrl(input: string): URL {
  if (containsControlCharacter(input)) {
    throw new Error("MEM0_BASE_URL must not contain control characters");
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("MEM0_BASE_URL must be an absolute HTTP or HTTPS URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("MEM0_BASE_URL must use HTTP or HTTPS");
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new Error("MEM0_BASE_URL must not contain credentials");
  }
  if (url.search.length > 0 || url.hash.length > 0) {
    throw new Error(
      "MEM0_BASE_URL must not contain a query string or fragment",
    );
  }
  if (url.protocol === "http:" && !isLoopback(url.hostname)) {
    throw new Error(
      "MEM0_BASE_URL must use HTTPS unless the hostname is loopback",
    );
  }

  let pathname = url.pathname.replace(/\/+$/u, "");
  pathname = pathname.replace(/(?:\/v1){2,}$/u, "/v1");
  if (!pathname.endsWith("/v1")) {
    pathname = `${pathname}/v1`;
  }
  url.pathname = `${pathname}/`;
  return url;
}

export function buildEndpoint(baseUrl: URL, path: string): URL {
  return new URL(path.replace(/^\/+/, ""), baseUrl);
}

export function buildMemoryUrl(baseUrl: URL, id: string, userId: string): URL {
  const url = buildEndpoint(baseUrl, `memories/${encodeURIComponent(id)}`);
  url.searchParams.set("user_id", userId);
  return url;
}
