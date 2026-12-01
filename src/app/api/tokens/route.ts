import { handle } from "@/server/http";
import { listTokens } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET() {
  return handle(() => listTokens());
}
