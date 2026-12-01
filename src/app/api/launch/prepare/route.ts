import { handle } from "@/server/http";
import { prepareLaunch } from "@/server/services";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  return handle(async () => prepareLaunch(await req.json()));
}
