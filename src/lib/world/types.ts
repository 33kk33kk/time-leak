export type TerritoryAction =
  | { type: "createFaction"; name: string; joinMode: "open" | "application" }
  | { type: "join"; factionId: string; displayName: string }
  | {
      type: "resolveApp";
      factionId: string;
      applicantId: string;
      accept: boolean;
    }
  | { type: "settings"; factionId: string; joinMode: "open" | "application" }
  | { type: "claim"; hexId: string }
  | { type: "collectIncome" }
  | { type: "advanceSeason" }
  | { type: "forceReset" };
