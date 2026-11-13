/** Territory + faction conquest — shared types (local mock MVP). */

export type HexId = string; // `${q},${r}`

export type JoinMode = "open" | "application";

export type Axial = { q: number; r: number };

export type HexCell = {
  id: HexId;
  q: number;
  r: number;
  /**
   * Geometric land area units (土地の広さ) from drawn polygon footprint.
   * Scales empty buy price (and thus income). Rankings / contrib use this.
   */
  area: number;
  /** Faction that holds title. */
  ownerFactionId: string | null;
  /** Player who paid for the latest buy/raid (personal income + contrib). */
  buyerPlayerId: string | null;
  /** Life seconds paid on last successful claim. */
  purchasePriceT: number;
  /** Raid compounding index n — next raid costs base×1.2^n after prior. */
  raidCount: number;
  /** Mid-season / wipe entry tile: only 0-land players may buy. */
  footholdReserved: boolean;
  /** Last personal income tick applied for this hex (buyer). */
  lastIncomeAtMs: number | null;
};

export type FactionApplication = {
  playerId: string;
  displayName: string;
  atMs: number;
};

export type Faction = {
  id: string;
  name: string;
  leaderId: string;
  joinMode: JoinMode;
  memberIds: string[];
  color: string;
  applications: FactionApplication[];
  createdAtMs: number;
};

export type SeasonContributionArchive = {
  playerId: string;
  displayName: string;
  /** Sum of geometric area from regions this player bought. */
  areaBought: number;
  contribT: number;
};

export type SeasonArchive = {
  seasonId: string;
  index: number;
  endedAtMs: number;
  winnerFactionId: string | null;
  winnerName: string | null;
  /** Winner faction total geometric area (総面積). */
  areaTotal: number;
  contributions: SeasonContributionArchive[];
};

export type SeasonState = {
  id: string;
  index: number;
  startedAtMs: number;
  endsAtMs: number;
  archives: SeasonArchive[];
};

export type TerritoryState = {
  /** Bump with map layout / geometry migrations. */
  version: 5;
  /** Matches MAP_LAYOUT_SEED used to carve the continent. */
  layoutSeed: number;
  season: SeasonState;
  hexes: Record<HexId, HexCell>;
  factions: Record<string, Faction>;
  /** playerId → factionId (or absent). */
  membership: Record<string, string>;
  /** Players who already used their one create. */
  createdFactionOnce: Record<string, true>;
  /** Cumulative personal income paid this season (display). */
  incomePaidT: Record<string, number>;
  /** Hexes currently attributed as bought by player (contrib). */
  buyerHexCount: Record<string, number>;
};

export type BuyRaidResult =
  | { ok: true; costT: number; kind: "buy" | "raid" }
  | {
      ok: false;
      reason:
        | "not_found"
        | "no_faction"
        | "need_foothold"
        | "not_adjacent"
        | "foothold_only"
        | "owned_by_self"
        | "insufficient_life"
        | "race_lost"
        | "empty_expected";
    };

export type FactionCreateResult =
  | { ok: true; factionId: string }
  | {
      ok: false;
      reason:
        | "already_in_faction"
        | "already_created"
        | "name_invalid"
        | "name_taken";
    };

export type FactionJoinResult =
  | { ok: true; status: "joined" | "applied" }
  | {
      ok: false;
      reason:
        | "not_found"
        | "already_in_faction"
        | "full"
        | "already_member"
        | "already_applied";
    };
