import { BASE } from "@/lib/site";

let cachedCsrfToken: string | null = null;
let installed = false;

export function setCsrfToken(token: string | null): void {
  cachedCsrfToken = token;
}

export async function ensureCsrfToken(): Promise<string | null> {
  if (cachedCsrfToken) return cachedCsrfToken;
  try {
    const res = await window.fetch(`${BASE}/api/auth/me`, {
      credentials: "same-origin",
    });
    if (res.ok) {
      const json = (await res.json()) as { csrfToken?: string };
      if (json.csrfToken) {
        cachedCsrfToken = json.csrfToken;
      }
    }
  } catch {
    // ignore
  }
  return cachedCsrfToken;
}

export function installSessionCsrfFetchInterceptor(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const method = (init?.method || "GET").toUpperCase();
    const isApiWrite =
      url.includes("/api/") &&
      method !== "GET" &&
      method !== "HEAD" &&
      method !== "OPTIONS";

    if (isApiWrite) {
      const headers = new Headers(init?.headers || {});
      if (!headers.has("X-CSRF-Token")) {
        const token = cachedCsrfToken || (await ensureCsrfToken());
        if (token) headers.set("X-CSRF-Token", token);
      }
      return originalFetch(input, {
        ...init,
        credentials: "same-origin",
        headers,
      });
    }

    return originalFetch(input, {
      ...init,
      credentials: init?.credentials ?? "same-origin",
    });
  };
}
