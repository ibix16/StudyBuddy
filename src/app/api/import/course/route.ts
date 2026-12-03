import { services } from "@/lib/server/services";
import { clientIpHash, CourseBody, importErrorResponse, readJson } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rateLimit";

/**
 * Body: { html, catoid, coid } of a course page; the ids are the ones the page was requested
 * with. Accepted only if an imported program or course links to it. Returns the course id and
 * linked courses still missing. A course that is already stored is never overwritten.
 */
export async function POST(request: Request) {
  const { importer, limiter } = services();
  const limited = await enforceRateLimit(request, "importCourse", limiter);
  if (limited) return limited;
  const body = await readJson(request, CourseBody);
  if (body instanceof Response) return body;
  try {
    const ids = { catoid: body.catoid, coid: body.coid };
    return Response.json(await importer.importCourse(body.html, ids, { ipHash: clientIpHash(request) }));
  } catch (e) {
    return importErrorResponse(e, body.html, "course");
  }
}
