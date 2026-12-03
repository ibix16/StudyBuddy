import { connection } from "next/server";
import { toProgramSummary } from "@/lib/onboarding";
import { enforceRateLimit } from "@/lib/server/rateLimit";
import { services } from "@/lib/server/services";

// programs imported so far, for the picker (onboarding polls this every 4s while it waits)
export async function GET(request: Request) {
  await connection(); // imported programs change at runtime; never prerender
  const { store, limiter } = services();
  const limited = await enforceRateLimit(request, "catalogRead", limiter);
  if (limited) return limited;
  const roadmaps = await store.listRoadmaps();
  return Response.json(roadmaps.map(toProgramSummary));
}
