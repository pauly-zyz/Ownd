import { handle } from "@/server/http";
import { fomoRegistrationChallenge, submitFomoRegistration } from "@/server/services";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const u = new URL(req.url);
  return handle(() => fomoRegistrationChallenge(u.searchParams.get("handle") ?? "", u.searchParams.get("address") ?? ""));
}
export async function POST(req: Request) {
  return handle(async () => submitFomoRegistration(await req.json()));
}
