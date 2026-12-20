// JSON requests to the server.

export async function api(path, method = "GET", body) {
  const resp = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(typeof payload.detail === "string" ? payload.detail : `Request failed (HTTP ${resp.status}).`);
  }
  return payload;
}
