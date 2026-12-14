import { SapwoodError } from "./errors.js";

/**
 * Options for reading and writing data type literals. Only `EDate` uses them.
 *
 * `timeZone` is the zone date literals are written in, and the zone a literal without an offset
 * is read in: `UTC` (the default), a fixed offset such as `+01:00`, `-0330`, `+05` or `GMT+05:30`
 * (Java's name for it), or an IANA name such as `Europe/Berlin`. Java EMF uses the time zone of the
 * machine it runs on; giving that zone here makes Sapwood write the same text (ADR 0028).
 */
export interface ConversionOptions {
  readonly timeZone?: string;
}

/** A time zone as date literals need it, with offsets in milliseconds. */
export interface Zone {
  readonly utc: boolean;
  /** The offset from UTC at an instant, to the second. */
  offsetAt(instant: number): number;
  /** The instant a local time stands for, read as an instant in UTC. */
  instantOf(local: number): number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/**
 * 1900-01-01T00:00:00Z. Before it Java EMF writes and reads every zone at its standard offset,
 * without daylight saving or local mean time (`datatypes/dates-time-zones`).
 */
const HISTORY_START = -2_208_988_800_000;

const fixed = (offset: number): Zone => ({
  utc: offset === 0,
  offsetAt: () => offset,
  instantOf: (local) => local - offset,
});

const UTC: Zone = fixed(0);
const zones = new Map<string, Zone>([["UTC", UTC]]);

/** The zone a name stands for; `undefined` is UTC. Throws `IllegalArgument` for an unknown name. */
export function zoneOf(name: string | undefined): Zone {
  if (name === undefined) {
    return UTC;
  }
  let zone = zones.get(name);
  if (zone === undefined) {
    zone = parseZone(name);
    zones.set(name, zone);
  }
  return zone;
}

function parseZone(name: string): Zone {
  if (name === "Z" || name === "GMT") {
    return UTC;
  }
  const offset = /^(?:UTC|GMT)?([+-])([0-9]{2})(?::?([0-9]{2}))?$/.exec(name);
  if (offset !== null) {
    const hours = Number(offset[2]);
    const minutes = Number(offset[3] ?? "0");
    if (hours > 23 || minutes > 59) {
      throw new SapwoodError("IllegalArgument", `'${name}' is not a time zone offset`);
    }
    return fixed((offset[1] === "-" ? -1 : 1) * (hours * HOUR + minutes * 60_000));
  }
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: name,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  } catch {
    throw new SapwoodError("IllegalArgument", `'${name}' is not a time zone`);
  }
  return named(format);
}

/** A zone of the IANA database, as the platform's `Intl` holds it. */
function named(format: Intl.DateTimeFormat): Zone {
  const history = (instant: number): number => {
    const second = Math.floor(instant / 1000) * 1000;
    const parts: Record<string, number> = {};
    for (const part of format.formatToParts(new Date(second))) {
      parts[part.type] = Number(part.value);
    }
    const wall = new Date(0);
    wall.setUTCFullYear(parts["year"] as number, (parts["month"] as number) - 1, parts["day"] as number);
    wall.setUTCHours(parts["hour"] as number, parts["minute"] as number, parts["second"] as number);
    return wall.getTime() - second;
  };
  // Java EMF's standard offset fits the smaller of a zone's offsets in January and July 2100,
  // which leaves out daylight saving in either hemisphere (`datatypes/dates-time-zones`).
  const standard = Math.min(history(Date.UTC(2100, 0, 1)), history(Date.UTC(2100, 6, 1)));
  const offsetAt = (instant: number): number => (instant < HISTORY_START ? standard : history(instant));
  return {
    utc: false,
    offsetAt,
    instantOf(local) {
      // The offsets a day before and after are the ones a change of offset near this time is
      // between. A local time that two instants have, after clocks go back, is the later one; a
      // local time no instant has, when clocks go forward, is read at the offset from before.
      const before = offsetAt(local - DAY);
      const after = offsetAt(local + DAY);
      const fits = [before, after].filter((offset) => offsetAt(local - offset) === offset);
      return fits.length > 0 ? Math.max(...fits.map((offset) => local - offset)) : local - before;
    },
  };
}

/**
 * An offset as Java writes it in a date literal, such as `+0100` or `-0330`: to the minute, with
 * seconds of a historical offset dropped.
 */
export function offsetLiteral(offset: number): string {
  const magnitude = Math.abs(offset);
  const hours = Math.floor(magnitude / HOUR);
  const minutes = Math.floor(magnitude / 60_000) % 60;
  return `${offset < 0 ? "-" : "+"}${String(hours).padStart(2, "0")}${String(minutes).padStart(2, "0")}`;
}
