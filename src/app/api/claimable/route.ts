import { handle } from "@/server/http";
import { claimableFor } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  return handle(() => claimableFor(new URL(req.url).searchParams.get("address") ?? ""));
}
