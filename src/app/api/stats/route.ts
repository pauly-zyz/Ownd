import { handle } from "@/server/http";
import { stats } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET() {
  return handle(() => stats());
}
