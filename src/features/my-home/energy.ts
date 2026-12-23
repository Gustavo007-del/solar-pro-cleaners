// Boundary for timestamped meter samples. Installed capacity is profile metadata
// and is never interpreted as instantaneous power.
export type Reading = {
  measuredAt?: string;
  online?: boolean;
  night?: boolean;
  solarKw?: number;
  homeKw?: number;
  batteryPercent?: number;
  batteryKw?: number; // positive into storage, negative out
  gridImportKw?: number;
  gridExportKw?: number;
  inverterToHomeKw?: number;
  solarTodayKwh?: number;
  homeTodayKwh?: number;
  chargedTodayKwh?: number;
  importedTodayKwh?: number;
  exportedTodayKwh?: number;
  remainingKwh?: number;
  independencePercent?: number;
  hasEV?: boolean;
  history?: { at: string; solarKw: number }[];
};

const freshness = 5 * 60_000;
function numeric(value: unknown, min = 0, max = Infinity) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : null;
}

export function adaptEnergy(input?: Reading | null, now = Date.now()) {
  const timestamp = Date.parse(input?.measuredAt ?? '');
  const dated = Number.isFinite(timestamp) && timestamp <= now + 30_000;
  const fresh = dated && now - timestamp <= freshness && input?.online !== false;
  const value = (key: keyof Reading, min = 0, max = Infinity) =>
    fresh ? numeric(input?.[key], min, max) : null;
  const solar = value('solarKw'),
    home = value('homeKw');
  const charge = value('batteryKw', -Infinity),
    percent = value('batteryPercent', 0, 100);
  const imported = value('gridImportKw'),
    exported = value('gridExportKw');
  const grid = imported !== null && exported !== null ? imported - exported : null;
  const inverter = value('inverterToHomeKw');
  const hasReadings = [solar, home, charge, percent, imported, exported, inverter].some(
    (v) => v !== null,
  );
  const status: 'live' | 'stale' | 'offline' =
    fresh && hasReadings ? 'live' : dated && !fresh && input?.online !== false ? 'stale' : 'offline';
  // Use measured branch power when supplied. Grid may also charge storage,
  // so a partial or ambiguous reading must not activate an inferred branch.
  const distribution = inverter ?? (home !== null && grid !== null && grid <= 0 ? home : null);
  const flow = {
    Solar: solar ?? 0,
    Home: distribution ?? 0,
    Battery: charge ?? 0,
    Grid: grid ?? 0,
  };
  const today = new Date(now).toDateString();
  const daily = (key: keyof Reading) =>
    dated && new Date(timestamp).toDateString() === today ? numeric(input?.[key]) : null;
  const history = Array.isArray(input?.history)
    ? input.history
        .slice(-1440)
        .flatMap((point) => {
          const time = Date.parse(point?.at);
          const kw = numeric(point?.solarKw);
          return kw !== null && time <= now && new Date(time).toDateString() === today
            ? [{ time, kw }]
            : [];
        })
        .sort((a, b) => a.time - b.time)
    : [];
  return {
    solar,
    home,
    charge,
    percent,
    imported,
    exported,
    grid,
    distribution,
    flow,
    status,
    history,
    night: status === 'live' && input?.night === true,
    ev: input?.hasEV === true,
    remaining: value('remainingKwh'),
    production: daily('solarTodayKwh'),
    usage: daily('homeTodayKwh'),
    charged: daily('chargedTodayKwh'),
    purchased: daily('importedTodayKwh'),
    sold: daily('exportedTodayKwh'),
    independence:
      daily('independencePercent') !== null ? numeric(input?.independencePercent, 0, 100) : null,
  };
}
export type Energy = ReturnType<typeof adaptEnergy>;
export function display(value: number | null, unit: string) {
  return value === null ? '—' : value.toFixed(unit === '%' ? 0 : 2) + (unit === '%' ? '%' : ' ' + unit);
}
