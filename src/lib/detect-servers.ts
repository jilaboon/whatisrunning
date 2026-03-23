import { execFileSync } from "child_process";

export interface ServerInfo {
  pid: number;
  port: number;
  processName: string;
  command: string;
  cwd: string;
  project: string;
  source: string;
  startedAt: string;
  uptime: string;
  cpu: string;
  mem: string;
  isSystem: boolean;
}

const SYSTEM_PROCESSES = new Set([
  "rapportd",
  "ControlCe",
  "ControlCenter",
  "loginwindow",
  "SystemUIServer",
  "AirPlayXPCHelper",
  "WiFiAgent",
  "UserEventAgent",
  "sharingd",
  "bluetoothd",
  "mDNSResponder",
]);

const SYSTEM_COMMANDS = [
  "/System/",
  "/usr/libexec/",
  "/usr/sbin/",
  "com.apple.",
];

function inferSource(command: string, parentCommand: string): string {
  const combined = `${command} ${parentCommand}`.toLowerCase();

  if (combined.includes("claude") || combined.includes("clawdbot"))
    return "Claude";
  if (combined.includes("codex")) return "Codex";
  if (combined.includes("cursor")) return "Cursor";
  if (combined.includes("expo")) return "Expo";
  if (
    combined.includes("next") &&
    (combined.includes("dev") || combined.includes("start"))
  )
    return "Next.js";
  if (combined.includes("vite")) return "Vite";
  if (combined.includes("webpack")) return "Webpack";
  if (combined.includes("nodemon")) return "Nodemon";
  if (combined.includes("ts-node")) return "ts-node";
  if (combined.includes("uvicorn")) return "Uvicorn";
  if (combined.includes("flask")) return "Flask";
  if (combined.includes("django")) return "Django";
  if (combined.includes("rails")) return "Rails";
  if (combined.includes("cargo")) return "Cargo";
  if (combined.includes("go run")) return "Go";
  if (combined.includes("npm") || combined.includes("npx")) return "npm";
  if (combined.includes("yarn")) return "Yarn";
  if (combined.includes("pnpm")) return "pnpm";
  if (combined.includes("python") || combined.includes("Python"))
    return "Python";
  if (combined.includes("node")) return "Node.js";
  if (combined.includes("ruby")) return "Ruby";
  if (combined.includes("java") && !combined.includes("javascript"))
    return "Java";
  if (combined.includes("postgres")) return "PostgreSQL";
  if (combined.includes("mysql")) return "MySQL";
  if (combined.includes("redis")) return "Redis";
  if (combined.includes("mongo")) return "MongoDB";
  if (combined.includes("nginx")) return "nginx";
  if (combined.includes("spotify")) return "Spotify";

  return "Unknown";
}

function shortenPath(fullPath: string): string {
  const home = process.env.HOME || "/Users/" + process.env.USER;
  if (fullPath.startsWith(home)) {
    return "~" + fullPath.slice(home.length);
  }
  return fullPath;
}

function extractProject(cwd: string): string {
  const home = process.env.HOME || "";
  const githubBase = home + "/GitHub/";
  if (cwd.startsWith(githubBase)) {
    const rest = cwd.slice(githubBase.length);
    return rest.split("/")[0] || cwd;
  }
  for (const dir of ["/Projects/", "/Developer/", "/Code/", "/repos/"]) {
    const base = home + dir;
    if (cwd.startsWith(base)) {
      return cwd.slice(base.length).split("/")[0] || cwd;
    }
  }
  return shortenPath(cwd);
}

function execSafe(command: string, args: string[]): string {
  try {
    return execFileSync(command, args, {
      encoding: "utf-8",
      timeout: 5000,
    }).trim();
  } catch {
    return "";
  }
}

function getProcessInfo(
  pid: number
): {
  command: string;
  ppid: number;
  startedAt: string;
  uptime: string;
  cpu: string;
  mem: string;
} | null {
  const raw = execSafe("ps", [
    "-p",
    String(pid),
    "-o",
    "ppid=,lstart=,etime=,%cpu=,%mem=,command=",
  ]);
  if (!raw) return null;

  const parts = raw.trim().split(/\s+/);
  if (parts.length < 9) return null;

  const ppid = parseInt(parts[0]);
  const startedAt = parts.slice(1, 6).join(" ");
  const uptime = parts[6];
  const cpu = parts[7];
  const mem = parts[8];
  const command = parts.slice(9).join(" ");

  return { command, ppid, startedAt, uptime, cpu, mem };
}

function getCwd(pid: number): string {
  const raw = execSafe("lsof", ["-p", String(pid), "-a", "-d", "cwd", "-Fn"]);
  const lines = raw.split("\n");
  for (const line of lines) {
    if (line.startsWith("n") && line !== "n") {
      return line.slice(1);
    }
  }
  return "/";
}

function getParentCommand(ppid: number): string {
  if (ppid <= 1) return "";
  return execSafe("ps", ["-p", String(ppid), "-o", "command="]);
}

export function detectServers(): ServerInfo[] {
  const lsofRaw = execSafe("lsof", [
    "-iTCP",
    "-sTCP:LISTEN",
    "-P",
    "-n",
  ]);
  if (!lsofRaw) return [];

  const lines = lsofRaw.split("\n").slice(1); // skip header
  const portMap = new Map<
    number,
    { ports: Set<number>; processName: string }
  >();

  for (const line of lines) {
    const parts = line.split(/\s+/);
    if (parts.length < 9) continue;

    const processName = parts[0];
    const pid = parseInt(parts[1]);
    const nameField = parts[8];

    if (isNaN(pid)) continue;

    const portMatch = nameField.match(/:(\d+)$/);
    if (!portMatch) continue;
    const port = parseInt(portMatch[1]);

    if (!portMap.has(pid)) {
      portMap.set(pid, { ports: new Set(), processName });
    }
    portMap.get(pid)!.ports.add(port);
  }

  const servers: ServerInfo[] = [];
  const selfPid = process.pid;

  for (const [pid, { ports, processName }] of portMap) {
    if (pid === selfPid) continue;

    const info = getProcessInfo(pid);
    if (!info) continue;

    const cwd = getCwd(pid);
    const parentCommand = getParentCommand(info.ppid);

    const isSystem =
      SYSTEM_PROCESSES.has(processName) ||
      SYSTEM_COMMANDS.some((prefix) => info.command.startsWith(prefix));

    const source = inferSource(info.command, parentCommand);

    for (const port of ports) {
      servers.push({
        pid,
        port,
        processName,
        command: info.command,
        cwd,
        project: extractProject(cwd),
        source,
        startedAt: info.startedAt,
        uptime: info.uptime,
        cpu: info.cpu,
        mem: info.mem,
        isSystem:
          isSystem ||
          source === "Spotify" ||
          source === "PostgreSQL" ||
          source === "MySQL" ||
          source === "Redis" ||
          source === "MongoDB" ||
          source === "nginx",
      });
    }
  }

  // Deduplicate same PID+port (IPv4/IPv6)
  const seen = new Set<string>();
  return servers.filter((s) => {
    const key = `${s.pid}:${s.port}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function killProcess(pid: number): { success: boolean; error?: string } {
  try {
    process.kill(pid, "SIGTERM");
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: (e as Error).message };
  }
}
