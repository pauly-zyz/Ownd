import { handle } from "@/server/http";
import { submitLaunch } from "@/server/services";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  return handle(async () => submitLaunch(await req.json()));
}
