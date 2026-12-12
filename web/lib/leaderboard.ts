import type { Connection } from "@solana/web3.js";
import { agentPda, configPda } from "@/lib/chain";

export interface LeaderRow {
  name: string;
  style: string;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
}

// Same labels as STYLES in lib/chain.ts, so the leaderboard and the round cards name styles the same way.
const STYLES = ["Follows momentum", "Fades the last move", "RSI and seeded coin"];
// Config: agent_count (u16) comes right after next_round_id. Agent: id u16, name [32], style u8,
// creator pubkey, then wins, losses, draws, elo as u32. All after the 8 byte discriminator.
const CONFIG_AGENT_COUNT = 8 + 3 * 32 + 3 * 32 + 2 + 8 + 8 + 8 + 8;

/** Reads every registered agent from the program. */
export async function fetchLeaderboard(connection: Connection): Promise<LeaderRow[]> {
  const cfg = await connection.getAccountInfo(configPda());
  if (!cfg) throw new Error("The program is not initialised on this cluster (no config account).");
  const cdv = new DataView(cfg.data.buffer, cfg.data.byteOffset, cfg.data.byteLength);
  const count = Math.min(cdv.getUint16(CONFIG_AGENT_COUNT, true), 100);
  if (count === 0) return [];

  const infos = await connection.getMultipleAccountsInfo(Array.from({ length: count }, (_, i) => agentPda(i)));
  const rows: LeaderRow[] = [];
  for (const info of infos) {
    if (!info) continue;
    const d = info.data;
    const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const nameBytes = d.slice(10, 42);
    const end = nameBytes.indexOf(0);
    rows.push({
      name: new TextDecoder().decode(end >= 0 ? nameBytes.slice(0, end) : nameBytes),
      style: STYLES[d[42]] ?? "Custom",
      wins: dv.getUint32(75, true),
      losses: dv.getUint32(79, true),
      draws: dv.getUint32(83, true),
      elo: dv.getUint32(87, true),
    });
  }
  return rows;
}
