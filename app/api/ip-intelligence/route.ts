import { network } from "../../../worker/network.ts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return network(request, {
    hosting: "vercel",
    clientIp:
      process.env.VERCEL === "1"
        ? request.headers.get("x-forwarded-for") || ""
        : "",
    localDevelopment: process.env.NODE_ENV === "development",
    ipLocateKey: process.env.IPLOCATE_API_KEY,
    forceAdvanced: true,
  });
}
