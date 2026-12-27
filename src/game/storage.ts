import type { CarModelId, CarUpgrades, GarageConfig, RecordsMap, TrackId } from './types';

const STORAGE_KEY = 'apex_circuit_records_v1';

const DEFAULT_RECORDS: RecordsMap = {
  coastal: { bestLapMs: null, bestRaceMs: null, wins: 0 },
  alpine: { bestLapMs: null, bestRaceMs: null, wins: 0 },
};

export function loadRecords(): RecordsMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RECORDS };
    const parsed = JSON.parse(raw) as Partial<RecordsMap>;
    return {
      coastal: { ...DEFAULT_RECORDS.coastal, ...(parsed.coastal ?? {}) },
      alpine: { ...DEFAULT_RECORDS.alpine, ...(parsed.alpine ?? {}) },
    };
  } catch {
    return { ...DEFAULT_RECORDS };
  }
}

export function saveRaceResult(
  trackId: TrackId,
  bestLapMs: number | null,
  raceTimeMs: number,
  won: boolean,
): { records: RecordsMap; newBestLap: boolean; newBestRace: boolean } {
  const records = loadRecords();
  const entry = { ...records[trackId] };
  let newBestLap = false;
  let newBestRace = false;

  if (bestLapMs !== null && (entry.bestLapMs === null || bestLapMs < entry.bestLapMs)) {
    entry.bestLapMs = bestLapMs;
    newBestLap = true;
  }
  if (entry.bestRaceMs === null || raceTimeMs < entry.bestRaceMs) {
    entry.bestRaceMs = raceTimeMs;
    newBestRace = true;
  }
  if (won) {
    entry.wins += 1;
  }

  records[trackId] = entry;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }

  return { records, newBestLap, newBestRace };
}

const GARAGE_STORAGE_KEY = 'apex_circuit_garage_v1';

export const DEFAULT_CAR_UPGRADES: CarUpgrades = {
  engine: 0,
  aero: 0,
  turbo: 0,
  suspension: 0,
};

export function createDefaultGarageConfig(): GarageConfig {
  return {
    modelOverride: null,
    paintHex: null,
    accentHex: null,
    rimFinish: 'gold',
    upgrades: {
      svj: { ...DEFAULT_CAR_UPGRADES },
      lt765: { ...DEFAULT_CAR_UPGRADES },
      sf90: { ...DEFAULT_CAR_UPGRADES },
      gt3: { ...DEFAULT_CAR_UPGRADES },
      gle: { ...DEFAULT_CAR_UPGRADES },
      gemini: { ...DEFAULT_CAR_UPGRADES },
      bugatti: { ...DEFAULT_CAR_UPGRADES },
      gtr: { ...DEFAULT_CAR_UPGRADES },
      pagani: { ...DEFAULT_CAR_UPGRADES },
    },
  };
}

export function loadGarageConfig(): GarageConfig {
  const base = createDefaultGarageConfig();
  try {
    const raw = localStorage.getItem(GARAGE_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<GarageConfig>;
    const mergedUpgrades: Record<CarModelId, CarUpgrades> = { ...base.upgrades };
    if (parsed.upgrades) {
      (['svj', 'lt765', 'sf90', 'gt3', 'gle', 'gemini', 'bugatti', 'gtr', 'pagani'] as CarModelId[]).forEach((m) => {
        mergedUpgrades[m] = { ...DEFAULT_CAR_UPGRADES, ...(parsed.upgrades?.[m] ?? {}) };
      });
    }
    return {
      modelOverride: parsed.modelOverride ?? null,
      paintHex: parsed.paintHex ?? null,
      accentHex: parsed.accentHex ?? null,
      rimFinish: parsed.rimFinish ?? 'gold',
      upgrades: mergedUpgrades,
    };
  } catch {
    return base;
  }
}

export function saveGarageConfig(cfg: GarageConfig): void {
  try {
    localStorage.setItem(GARAGE_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}
