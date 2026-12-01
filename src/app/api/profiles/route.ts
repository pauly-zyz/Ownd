import { handle } from "@/server/http";
import { exploreProfiles, parsePlatform } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const u = new URL(req.url);
  return handle(() => exploreProfiles(parsePlatform(u.searchParams.get("platform") ?? "pumpfun"), Math.max(0, Number(u.searchParams.get("offset") ?? 0) | 0)));
}
