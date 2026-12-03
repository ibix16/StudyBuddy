import { z } from "zod";
import { adminEnabled, isAdmin } from "@/lib/server/admin";
import { readJson } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rateLimit";
import { services } from "@/lib/server/services";

/**
 * Admin-only: deletes a bad roadmap or course so it can be imported again (imports never overwrite)
 * Disabled (404) unless ADMIN_TOKEN is set...Example:
 *
 *   curl -X DELETE https://<app>/api/admin/catalog \
 *     -H "Authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
 *     -d '{"kind":"roadmap","catoid":10,"poid":8855}'
 */
const id = z.number().int().positive();
const DeleteBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("roadmap"), catoid: id, poid: id }),
  z.object({ kind: z.literal("course"), catoid: id, coid: id }),
]);

export async function DELETE(request: Request) {
  if (!adminEnabled()) return Response.json({ error: "Not found" }, { status: 404 });
  const { store, limiter } = services();
  // Limited before the token check, which also slows down token guessing.
  const limited = await enforceRateLimit(request, "admin", limiter);
  if (limited) return limited;
  if (!isAdmin(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = await readJson(request, DeleteBody);
  if (body instanceof Response) return body;
  const deleted =
    body.kind === "roadmap" ? await store.deleteRoadmap(body.catoid, body.poid) : await store.deleteCourse(body.catoid, body.coid);
  return Response.json({ deleted });
}
