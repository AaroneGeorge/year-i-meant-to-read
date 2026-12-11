export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export async function readJson(req: Request, maxBytes = 64_000): Promise<any> {
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("too large");
  return text ? JSON.parse(text) : {};
}

export const NOT_FOUND = () => json({ error: "not found" }, 404);
