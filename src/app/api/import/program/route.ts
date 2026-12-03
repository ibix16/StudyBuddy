import { services } from "@/lib/server/services";
import { clientIpHash, HtmlBody, importErrorResponse, readJson } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rateLimit";

/**
 * Body: { html } of a MyRoadmaps program page. Returns the program's courses and which are missing.
 * A program that is already stored is never overwritten; the stored copy is returned (alreadyImported: true).
 */
export async function POST(request: Request) {
  const { importer, limiter } = services();
  const limited = await enforceRateLimit(request, "importProgram", limiter);
  if (limited) return limited;
  const body = await readJson(request, HtmlBody);
  if (body instanceof Response) return body;
  try {
    return Response.json(await importer.importProgram(body.html, { ipHash: clientIpHash(request) }));
  } catch (e) {
    return importErrorResponse(e, body.html, "program");
  }
}
