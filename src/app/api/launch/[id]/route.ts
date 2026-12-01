import { handle } from "@/server/http";
import { refreshLaunch } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return handle(() => refreshLaunch(Number(id)));
}
