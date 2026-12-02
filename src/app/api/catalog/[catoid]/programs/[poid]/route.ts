import type { NextRequest } from "next/server";
import { services } from "@/lib/server/services";

/** Roadmap, derived requirements, and cached courses for one program. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/catalog/[catoid]/programs/[poid]">) {
  const { catoid, poid } = await ctx.params;
  const [c, p] = [Number(catoid), Number(poid)];
  if (!Number.isInteger(c) || !Number.isInteger(p)) return Response.json({ error: "Bad ids" }, { status: 400 });
  const bundle = await services().importer.programBundle(c, p);
  return bundle ? Response.json(bundle) : Response.json({ error: "Program not imported yet" }, { status: 404 });
}
