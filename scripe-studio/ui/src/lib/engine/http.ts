// ─── Engine HTTP Client Core ──────────────────────────────────────
// Shared auth token management and HTTP request helper.
// Used by all domain-specific clients.

const ENGINE_URL = process.env.NEXT_PUBLIC_ENGINE_URL ?? "http://localhost:4201";

export function getEnginePort(): string {
  try {
    return new URL(ENGINE_URL).port || "4201";
  } catch {
    return "4201";
  }
}

// ─── Auth Token Cache ─────────────────────────────────────────────
let cachedToken: string | null = null;

async function fetchToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  try {
    const res = await fetch(`/api/token`);
    if (res.ok) {
      const data = await res.json();
      cachedToken = data.token;
      return cachedToken!;
    }
  } catch {}
  return "";
}

function clearToken() {
  cachedToken = null;
}

// ─── HTTP Request Helper ──────────────────────────────────────────
export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await fetchToken();
  const res = await fetch(`${ENGINE_URL}/api${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options?.headers,
    },
    ...options,
  });

  if (res.status === 401) {
    clearToken();
    throw new Error("Engine authentication failed — restart the engine");
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Engine API error: ${res.status} ${res.statusText} ${body}`);
  }
  return res.json();
}

// ─── Raw fetch (for binary responses like DOCX export) ────────────
export async function rawFetch(path: string, options?: RequestInit): Promise<Response> {
  const token = await fetchToken();
  return fetch(`${ENGINE_URL}/api${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options?.headers,
    },
    ...options,
  });
}
