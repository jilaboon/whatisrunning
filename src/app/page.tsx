"use client";

import { useState, useEffect, useCallback, useRef } from "react";

interface ServerInfo {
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

type SortKey = "port" | "source" | "project" | "uptime" | "cpu" | "mem";
type SortDir = "asc" | "desc";

const SOURCE_COLORS: Record<string, { bg: string; text: string; glow: string }> = {
  "Claude":     { bg: "bg-orange-500/15", text: "text-orange-400", glow: "shadow-orange-500/10" },
  "Codex":      { bg: "bg-emerald-500/15", text: "text-emerald-400", glow: "shadow-emerald-500/10" },
  "Cursor":     { bg: "bg-blue-500/15", text: "text-blue-400", glow: "shadow-blue-500/10" },
  "Next.js":    { bg: "bg-white/10", text: "text-white", glow: "shadow-white/5" },
  "Expo":       { bg: "bg-violet-500/15", text: "text-violet-400", glow: "shadow-violet-500/10" },
  "Vite":       { bg: "bg-yellow-500/15", text: "text-yellow-400", glow: "shadow-yellow-500/10" },
  "Node.js":    { bg: "bg-green-500/15", text: "text-green-400", glow: "shadow-green-500/10" },
  "Python":     { bg: "bg-sky-500/15", text: "text-sky-400", glow: "shadow-sky-500/10" },
  "Uvicorn":    { bg: "bg-teal-500/15", text: "text-teal-400", glow: "shadow-teal-500/10" },
  "Flask":      { bg: "bg-slate-500/15", text: "text-slate-300", glow: "shadow-slate-500/10" },
  "Django":     { bg: "bg-green-700/15", text: "text-green-300", glow: "shadow-green-500/10" },
  "PostgreSQL": { bg: "bg-blue-800/15", text: "text-blue-300", glow: "shadow-blue-500/10" },
  "npm":        { bg: "bg-red-500/15", text: "text-red-400", glow: "shadow-red-500/10" },
  "Spotify":    { bg: "bg-green-500/10", text: "text-green-500/60", glow: "" },
};

const DEFAULT_SOURCE_COLOR = { bg: "bg-[#3a3f4b]/30", text: "text-[#6b7084]", glow: "" };

function parseUptimeSeconds(uptime: string): number {
  // Format: [[dd-]hh:]mm:ss
  const parts = uptime.split(/[-:]/).map(Number);
  if (parts.length === 4) return parts[0] * 86400 + parts[1] * 3600 + parts[2] * 60 + parts[3];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function formatUptime(uptime: string): string {
  const secs = parseUptimeSeconds(uptime);
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m`;
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  return `${days}d ${hours}h`;
}

function isLongRunning(uptime: string): boolean {
  return parseUptimeSeconds(uptime) > 86400;
}

function truncateCommand(cmd: string, max: number = 60): string {
  if (cmd.length <= max) return cmd;
  return cmd.slice(0, max) + "\u2026";
}

function sortServers(servers: ServerInfo[], key: SortKey, dir: SortDir): ServerInfo[] {
  return [...servers].sort((a, b) => {
    let cmp = 0;
    switch (key) {
      case "port":
        cmp = a.port - b.port;
        break;
      case "source":
        cmp = a.source.localeCompare(b.source);
        break;
      case "project":
        cmp = a.project.localeCompare(b.project);
        break;
      case "uptime":
        cmp = parseUptimeSeconds(a.uptime) - parseUptimeSeconds(b.uptime);
        break;
      case "cpu":
        cmp = parseFloat(a.cpu) - parseFloat(b.cpu);
        break;
      case "mem":
        cmp = parseFloat(a.mem) - parseFloat(b.mem);
        break;
    }
    return dir === "asc" ? cmp : -cmp;
  });
}

export default function Dashboard() {
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [showSystem, setShowSystem] = useState(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("port");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [killModal, setKillModal] = useState<{ pids: number[]; names: string[] } | null>(null);
  const [killing, setKilling] = useState<Set<number>>(new Set());
  const [lastRefresh, setLastRefresh] = useState<number>(Date.now());
  const [now, setNow] = useState<number>(Date.now());
  const intervalRef = useRef<ReturnType<typeof setInterval>>(null);

  const fetchServers = useCallback(async () => {
    try {
      const res = await fetch("/api/servers");
      const data = await res.json();
      setServers(data.servers);
      setLastRefresh(data.timestamp);
    } catch {
      // silently fail, retry on next poll
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchServers();
    intervalRef.current = setInterval(fetchServers, 3000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      clearInterval(tick);
    };
  }, [fetchServers]);

  const handleKill = async (pids: number[]) => {
    setKilling(new Set(pids));
    setKillModal(null);
    try {
      await fetch("/api/kill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pids }),
      });
      setTimeout(() => {
        fetchServers();
        setKilling(new Set());
        setSelected((prev) => {
          const next = new Set(prev);
          pids.forEach((p) => next.delete(p));
          return next;
        });
      }, 500);
    } catch {
      setKilling(new Set());
    }
  };

  const filtered = servers
    .filter((s) => showSystem || !s.isSystem)
    .filter((s) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        s.port.toString().includes(q) ||
        s.source.toLowerCase().includes(q) ||
        s.project.toLowerCase().includes(q) ||
        s.command.toLowerCase().includes(q) ||
        s.processName.toLowerCase().includes(q)
      );
    });

  const sorted = sortServers(filtered, sortKey, sortDir);
  const devCount = servers.filter((s) => !s.isSystem).length;
  const sysCount = servers.filter((s) => s.isSystem).length;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const allFilteredSelected = sorted.length > 0 && sorted.every((s) => selected.has(s.pid));
  const someSelected = selected.size > 0;

  const toggleAll = () => {
    if (allFilteredSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(sorted.map((s) => s.pid)));
    }
  };

  const toggleOne = (pid: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };

  const SortIcon = ({ col }: { col: SortKey }) => (
    <span className="ml-1 opacity-40 group-hover:opacity-70 transition-opacity">
      {sortKey === col ? (sortDir === "asc" ? "\u2191" : "\u2193") : "\u2195"}
    </span>
  );

  const timeSinceRefresh = Math.round((now - lastRefresh) / 1000);

  return (
    <div className="scanlines flex flex-col h-screen overflow-hidden">
      {/* Header */}
      <header className="shrink-0 border-b border-[#1e2130] bg-[#0c0d12]/80 backdrop-blur-md px-5 py-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4">
            <h1 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[#e2e5ed] tracking-tight flex items-center gap-2.5">
              <span className="inline-block w-2 h-2 rounded-full bg-[#39ff85]" style={{ animation: "pulse-dot 2s ease-in-out infinite" }} />
              What Is Running
            </h1>
            <div className="flex items-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded-full bg-[#39ff85]/10 text-[#39ff85] font-medium tabular-nums">
                {devCount} dev
              </span>
              {sysCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#3a3f4b]/30 text-[#6b7084] font-medium tabular-nums">
                  {sysCount} sys
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative">
              <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#3d4155]" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
              </svg>
              <input
                type="text"
                placeholder="Filter..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-48 pl-8 pr-3 py-1.5 rounded-md bg-[#12141c] border border-[#1e2130] text-xs text-[#e2e5ed] placeholder:text-[#3d4155] focus:outline-none focus:border-[#39ff85]/40 focus:ring-1 focus:ring-[#39ff85]/20 transition-all"
              />
            </div>

            <button
              onClick={() => setShowSystem(!showSystem)}
              className={`text-xs px-3 py-1.5 rounded-md border transition-all cursor-pointer ${
                showSystem
                  ? "border-[#00d4ff]/30 bg-[#00d4ff]/10 text-[#00d4ff]"
                  : "border-[#1e2130] bg-[#12141c] text-[#6b7084] hover:text-[#e2e5ed] hover:border-[#1e2130]"
              }`}
            >
              {showSystem ? "Hide" : "Show"} System
            </button>

            <button
              onClick={fetchServers}
              className="text-xs px-3 py-1.5 rounded-md border border-[#1e2130] bg-[#12141c] text-[#6b7084] hover:text-[#e2e5ed] hover:border-[#39ff85]/30 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.992 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182M2.985 19.644l3.181-3.183" />
              </svg>
              Refresh
            </button>

            {someSelected && (
              <button
                onClick={() => {
                  const pids = Array.from(selected);
                  const names = sorted
                    .filter((s) => selected.has(s.pid))
                    .map((s) => `${s.source} :${s.port}`);
                  setKillModal({ pids, names });
                }}
                className="text-xs px-3 py-1.5 rounded-md bg-[#ff4757]/15 border border-[#ff4757]/30 text-[#ff4757] hover:bg-[#ff4757]/25 transition-all font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
                Kill {selected.size} Selected
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Table */}
      <main className="flex-1 overflow-auto">
        {loading ? (
          <div className="flex items-center justify-center h-64">
            <div className="text-[#3d4155] text-sm">Scanning processes\u2026</div>
          </div>
        ) : sorted.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 gap-2">
            <div className="text-[#3d4155] text-lg">No servers found</div>
            <div className="text-[#3d4155]/50 text-xs">
              {search ? "Try a different filter" : showSystem ? "Nothing is listening" : "Toggle \u2018Show System\u2019 to see system processes"}
            </div>
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#0c0d12] border-b border-[#1e2130] text-[#6b7084] uppercase tracking-wider text-[10px]">
                <th className="w-10 px-4 py-2.5 text-left">
                  <input type="checkbox" checked={allFilteredSelected} onChange={toggleAll} />
                </th>
                <th className="px-3 py-2.5 text-left cursor-pointer group select-none" onClick={() => toggleSort("port")}>
                  Port<SortIcon col="port" />
                </th>
                <th className="px-3 py-2.5 text-left cursor-pointer group select-none" onClick={() => toggleSort("source")}>
                  Source<SortIcon col="source" />
                </th>
                <th className="px-3 py-2.5 text-left cursor-pointer group select-none" onClick={() => toggleSort("project")}>
                  Project<SortIcon col="project" />
                </th>
                <th className="px-3 py-2.5 text-left">Command</th>
                <th className="px-3 py-2.5 text-right cursor-pointer group select-none" onClick={() => toggleSort("uptime")}>
                  Uptime<SortIcon col="uptime" />
                </th>
                <th className="px-3 py-2.5 text-right cursor-pointer group select-none" onClick={() => toggleSort("cpu")}>
                  CPU<SortIcon col="cpu" />
                </th>
                <th className="px-3 py-2.5 text-right cursor-pointer group select-none" onClick={() => toggleSort("mem")}>
                  Mem<SortIcon col="mem" />
                </th>
                <th className="w-12 px-3 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((server, i) => {
                const isKilling = killing.has(server.pid);
                const longRunning = isLongRunning(server.uptime);
                const colors = SOURCE_COLORS[server.source] || DEFAULT_SOURCE_COLOR;

                return (
                  <tr
                    key={`${server.pid}-${server.port}`}
                    className={`row-enter border-b border-[#1e2130]/50 transition-colors ${
                      isKilling
                        ? "opacity-40"
                        : longRunning
                          ? "bg-[#ff4757]/[0.03] hover:bg-[#ff4757]/[0.06]"
                          : server.isSystem
                            ? "hover:bg-[#181b26]/50 opacity-60"
                            : "hover:bg-[#181b26]"
                    } ${selected.has(server.pid) ? "!bg-[#39ff85]/[0.04]" : ""}`}
                    style={{ animationDelay: `${i * 30}ms` }}
                  >
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={selected.has(server.pid)}
                        onChange={() => toggleOne(server.pid)}
                      />
                    </td>
                    <td className="px-3 py-2.5 tabular-nums font-medium text-[#e2e5ed]">
                      :{server.port}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium ${colors.bg} ${colors.text} ${colors.glow ? `shadow-sm ${colors.glow}` : ""}`}>
                        {server.source}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[#e2e5ed] font-medium max-w-[180px] truncate" title={server.cwd}>
                      {server.project}
                    </td>
                    <td className="px-3 py-2.5 text-[#6b7084] max-w-[300px]">
                      <span className="block truncate" title={server.command}>
                        {truncateCommand(server.command)}
                      </span>
                    </td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${longRunning ? "text-[#ff4757] font-medium" : "text-[#6b7084]"}`}>
                      {formatUptime(server.uptime)}
                      {longRunning && <span className="ml-1 text-[#ff4757]/60" title="Running for more than 24 hours">!</span>}
                    </td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${parseFloat(server.cpu) > 50 ? "text-[#ffbe0b]" : "text-[#6b7084]"}`}>
                      {server.cpu}%
                    </td>
                    <td className={`px-3 py-2.5 text-right tabular-nums ${parseFloat(server.mem) > 5 ? "text-[#ffbe0b]" : "text-[#6b7084]"}`}>
                      {server.mem}%
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <button
                        onClick={() =>
                          setKillModal({
                            pids: [server.pid],
                            names: [`${server.source} :${server.port}`],
                          })
                        }
                        disabled={isKilling}
                        className="p-1 rounded hover:bg-[#ff4757]/15 text-[#3d4155] hover:text-[#ff4757] transition-all disabled:opacity-30 cursor-pointer"
                        title={`Kill PID ${server.pid}`}
                      >
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </main>

      {/* Footer */}
      <footer className="shrink-0 border-t border-[#1e2130] bg-[#0c0d12]/80 px-5 py-1.5 flex items-center justify-between text-[10px] text-[#3d4155]">
        <span>
          {sorted.length} server{sorted.length !== 1 ? "s" : ""} shown
          {search && " (filtered)"}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#39ff85]/60" style={{ animation: "pulse-dot 2s ease-in-out infinite" }} />
          Auto-refresh 3s &middot; Last: {timeSinceRefresh}s ago
        </span>
      </footer>

      {/* Kill Confirmation Modal */}
      {killModal && (
        <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-[#12141c] border border-[#1e2130] rounded-lg p-5 max-w-sm w-full mx-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-[#e2e5ed] mb-3 flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#ff4757]/15">
                <svg className="w-3.5 h-3.5 text-[#ff4757]" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
              </span>
              Kill {killModal.pids.length > 1 ? `${killModal.pids.length} processes` : "process"}?
            </h3>
            <div className="mb-4 space-y-1">
              {killModal.names.slice(0, 8).map((name, i) => (
                <div key={i} className="text-xs text-[#6b7084] px-2 py-1 rounded bg-[#0c0d12]/60 font-mono">
                  {name}
                </div>
              ))}
              {killModal.names.length > 8 && (
                <div className="text-xs text-[#3d4155] px-2">
                  \u2026and {killModal.names.length - 8} more
                </div>
              )}
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setKillModal(null)}
                className="px-3 py-1.5 text-xs rounded-md border border-[#1e2130] text-[#6b7084] hover:text-[#e2e5ed] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleKill(killModal.pids)}
                className="px-3 py-1.5 text-xs rounded-md bg-[#ff4757]/20 border border-[#ff4757]/30 text-[#ff4757] hover:bg-[#ff4757]/30 transition-colors font-medium cursor-pointer"
              >
                Kill {killModal.pids.length > 1 ? `All ${killModal.pids.length}` : "Process"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
