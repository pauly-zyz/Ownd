import { handle } from "@/server/http";
import { tokenDetails } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  return handle(() => tokenDetails(address));
}
