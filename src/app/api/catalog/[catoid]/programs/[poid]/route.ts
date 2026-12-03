import type { NextRequest } from "next/server";
import { enforceRateLimit } from "@/lib/server/rateLimit";
import { services } from "@/lib/server/services";

/** Roadmap, derived requirements, and cached courses for one program. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/catalog/[catoid]/programs/[poid]">) {
  const { importer, limiter } = services();
  const limited = await enforceRateLimit(request, "catalogRead", limiter);
  if (limited) return limited;
  const { catoid, poid } = await ctx.params;
  const [c, p] = [Number(catoid), Number(poid)];
  if (!Number.isInteger(c) || !Number.isInteger(p)) return Response.json({ error: "Bad ids" }, { status: 400 });
  const bundle = await importer.programBundle(c, p);
  return bundle ? Response.json(bundle) : Response.json({ error: "Program not imported yet" }, { status: 404 });
}
