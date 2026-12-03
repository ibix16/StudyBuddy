import { services } from "@/lib/server/services";
import { clientIpHash, CourseBody, importErrorResponse, readJson } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rateLimit";

// body: { html, catoid, coid } of a course page, the ids are the ones the page was requested with.
// only accepted if an imported program or course links to it. gives back the course id and the
// linked courses that are still missing. a course that's already stored never gets overwritten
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
