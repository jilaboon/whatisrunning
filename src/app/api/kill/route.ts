import { NextResponse } from "next/server";
import { killProcess } from "@/lib/detect-servers";

export async function POST(request: Request) {
  const { pids } = (await request.json()) as { pids: number[] };

  if (!Array.isArray(pids) || pids.length === 0) {
    return NextResponse.json({ error: "pids array required" }, { status: 400 });
  }

  // Don't allow killing PID 1 or our own process
  const safePids = pids.filter((p) => p > 1 && p !== process.pid);

  const results = safePids.map((pid) => ({
    pid,
    ...killProcess(pid),
  }));

  return NextResponse.json({ results });
}
