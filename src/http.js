// Small pieces shared by the API's routes.

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const HEADERS = { "Cache-Control": "no-store" };

export const json = (body, status = 200, cookies = []) => {
  const response = Response.json(body, { status, headers: HEADERS });
  for (const c of cookies) response.headers.append("Set-Cookie", c);
  return response;
};

/** The request's JSON object, refusing anything longer than `max` characters. */
export async function readJson(request, max) {
  const text = await request.text();
  if (text.length > max) throw new HttpError(413, "Too much at once.");
  try {
    const body = JSON.parse(text);
    if (body && typeof body === "object") return body;
  } catch { /* handled below */ }
  throw new HttpError(400, "Expected JSON.");
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
export const randomToken = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (text) =>
  base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
