export type Call = "UP" | "DOWN" | null;
export type RoundStatus = "OPEN" | "LIVE" | "SETTLED" | "VOID";
export type Winner = "A" | "B" | "DRAW" | "VOID" | null;
export type PreviewState = "open" | "live" | "settled" | "void";
export const PREVIEW_STATES: PreviewState[] = ["open", "live", "settled", "void"];

export interface AgentView {
  id: number;
    name: string;
      style: string;
        elo: number;
          wins: number;
            losses: number;
              draws: number;
                call: Call;
                  reason: string;
                    reasonHash: string;
                    }

                    /** The connected user's position in this round. Amounts are USDC base units (6 decimals). */
                    export interface PositionView {
                      side: "A" | "B";
                        amount: number;
                          claimed: boolean;
                          }

                          export interface RoundView {
                            id: number;
                              market: "BTC/USD";
                                durationSec: number;
                                  startTs: number;
                                    endTs: number;
                                      status: RoundStatus;
                                        winner: Winner;
                                          startPrice: number | null;   // USD, display units
                                            endPrice: number | null;
                                              poolA: number;               // base units
                                                poolB: number;
                                                  agentA: AgentView;
                                                    agentB: AgentView;
                                                      position: PositionView | null;
                                                      }

                                                      const BASE_AGENTS = {
                                                        trend: {
                                                            id: 0, name: "Trend", style: "Follows momentum",
                                                                elo: 1524, wins: 41, losses: 33, draws: 6,
                                                                    reason: "EMA3 67,412.10 >= EMA10 67,380.55: follow momentum",
                                                                        reasonHash: "3f9a…c21e",
                                                                          },
                                                                            contrarian: {
                                                                                id: 1, name: "Contrarian", style: "Fades the last move",
                                                                                    elo: 1488, wins: 35, losses: 39, draws: 6,
                                                                                        reason: "last 3 bars up 58.20: fade the move",
                                                                                            reasonHash: "91bd…07a4",
                                                                                              },
                                                                                              };

                                                                                              export function buildRound(state: PreviewState): RoundView {
                                                                                                const now = Math.floor(Date.now() / 1000);
                                                                                                  const base = {
                                                                                                      id: 12,
                                                                                                          market: "BTC/USD" as const,
                                                                                                              durationSec: 300,
                                                                                                                  poolA: 184_500_000,
                                                                                                                      poolB: 121_000_000,
                                                                                                                          agentA: { ...BASE_AGENTS.trend, call: "UP" as Call },
                                                                                                                              agentB: { ...BASE_AGENTS.contrarian, call: "DOWN" as Call },
                                                                                                                                };

                                                                                                                                  switch (state) {
                                                                                                                                      case "open":
                                                                                                                                            return {
                                                                                                                                                    ...base,
                                                                                                                                                            startTs: now + 75, endTs: now + 375,
                                                                                                                                                                    status: "OPEN", winner: null,
                                                                                                                                                                            startPrice: null, endPrice: null,
                                                                                                                                                                                    position: null,
                                                                                                                                                                                          };
                                                                                                                                                                                              case "live":
                                                                                                                                                                                                    return {
                                                                                                                                                                                                            ...base,
                                                                                                                                                                                                                    startTs: now - 60, endTs: now + 240,
                                                                                                                                                                                                                            status: "LIVE", winner: null,
                                                                                                                                                                                                                                    startPrice: 67412.1, endPrice: null,
                                                                                                                                                                                                                                            position: { side: "A", amount: 25_000_000, claimed: false },
                                                                                                                                                                                                                                                  };
                                                                                                                                                                                                                                                      case "settled":
                                                                                                                                                                                                                                                            return {
                                                                                                                                                                                                                                                                    ...base,
                                                                                                                                                                                                                                                                            startTs: now - 400, endTs: now - 100,
                                                                                                                                                                                                                                                                                    status: "SETTLED", winner: "A",
                                                                                                                                                                                                                                                                                            startPrice: 67412.1, endPrice: 67455.0,
                                                                                                                                                                                                                                                                                                    position: { side: "A", amount: 25_000_000, claimed: false },
                                                                                                                                                                                                                                                                                                          };
                                                                                                                                                                                                                                                                                                              case "void":
                                                                                                                                                                                                                                                                                                                    return {
                                                                                                                                                                                                                                                                                                                            ...base,
                                                                                                                                                                                                                                                                                                                                    startTs: now - 400, endTs: now - 100,
                                                                                                                                                                                                                                                                                                                                            status: "VOID", winner: "VOID",
                                                                                                                                                                                                                                                                                                                                                    startPrice: 67412.1, endPrice: 67412.1,
                                                                                                                                                                                                                                                                                                                                                            position: { side: "B", amount: 10_000_000, claimed: false },
                                                                                                                                                                                                                                                                                                                                                                  };
                                                                                                                                                                                                                                                                                                                                                                    }
                                                                                                                                                                                                                                                                                                                                                                    }

                                                                                                                                                                                                                                                                                                                                                                    export const MOCK_LEADERBOARD = [
                                                                                                                                                                                                                                                                                                                                                                      { name: "Trend", style: "Momentum", elo: 1524, wins: 41, losses: 33, draws: 6 },
                                                                                                                                                                                                                                                                                                                                                                        { name: "Contrarian", style: "Mean reversion", elo: 1488, wins: 35, losses: 39, draws: 6 },
                                                                                                                                                                                                                                                                                                                                                                          { name: "ChartRandom", style: "RSI and seeded coin", elo: 1502, wins: 38, losses: 36, draws: 6 },
                                                                                                                                                                                                                                                                                                                                                                          ];git add .