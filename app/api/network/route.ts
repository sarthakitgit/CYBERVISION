import { network } from "../../../worker/network.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // Vercel overwrites the forwarded address at its edge. Don't trust this
  // header on other hosts or in local development.
  const clientIp =
    process.env.VERCEL === "1"
      ? request.headers.get("x-forwarded-for") || ""
      : "";
  return network(request, {
    clientIp,
    hosting: "vercel",
    localDevelopment: process.env.NODE_ENV === "development",
    ipLocateKey: process.env.IPLOCATE_API_KEY,
  });
}
