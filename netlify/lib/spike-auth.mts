export function denied(req: Request): Response | null {
  const k = new URL(req.url).searchParams.get("k");
  if (!process.env.SPIKE_KEY || k !== process.env.SPIKE_KEY) return new Response("not found", { status: 404 });
  return null;
}
