import { handle } from "@/server/http";
import { HttpError, optOutChallenge, parsePlatform, submitOptOut } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const u = new URL(req.url);
  return handle(async () => {
    const id = u.searchParams.get("id");
    if (!id) throw new HttpError(400, "id wajib");
    return optOutChallenge(parsePlatform(u.searchParams.get("platform")), id);
  });
}
export async function POST(req: Request) {
  return handle(async () => submitOptOut(await req.json()));
}
