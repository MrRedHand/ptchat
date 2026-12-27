export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "include",
      headers,
    });
  } catch {
    throw new ApiError(0, "Cannot reach the API. Start the backend (port 3002).");
  }

  return parseResponse<T>(res);
}

async function parseResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  let data: { error?: string; message?: string } | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as { error?: string; message?: string };
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data?.message ??
      data?.error ??
      (res.status === 404
        ? "API route not found. Is the ptchat backend running on port 3002?"
        : res.statusText);
    throw new ApiError(res.status, message);
  }
  return data as T;
}
