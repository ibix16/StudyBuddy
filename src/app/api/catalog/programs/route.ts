import { connection } from "next/server";
import { enforceRateLimit } from "@/lib/server/rateLimit";
import { services } from "@/lib/server/services";

/** Programs imported so far, for the program picker (onboarding polls this every 4 s while waiting). */
export async function GET(request: Request) {
  await connection(); // imported programs change at runtime; never prerender
  const { store, limiter } = services();
  const limited = await enforceRateLimit(request, "catalogRead", limiter);
  if (limited) return limited;
  const roadmaps = await store.listRoadmaps();
  return Response.json(
    roadmaps.map((r) => ({ catoid: r.catoid, poid: r.poid, title: r.title, name: r.name, degree: r.degree, catalogYear: r.catalogYear })),
  );
}
