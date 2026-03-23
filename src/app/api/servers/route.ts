import { NextResponse } from "next/server";
import { detectServers } from "@/lib/detect-servers";

export const dynamic = "force-dynamic";

export async function GET() {
  const servers = detectServers();
  return NextResponse.json({ servers, timestamp: Date.now() });
}
