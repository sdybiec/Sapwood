import { isFeatureMapEntry, type EList, type EStructuralFeature, type FeatureMapEntry } from "@emf-sapwood/core";

/** One step of a script that turns one list into another. */
export type ListEdit<T> =
  | { readonly kind: "ADD"; readonly index: number; readonly values: readonly T[] }
  | { readonly kind: "REMOVE"; readonly index: number }
  | { readonly kind: "MOVE"; readonly index: number; readonly moveToIndex: number };

/** Each element with which of its equal elements it is, counted from the front. */
function occurrences<T>(list: readonly T[]): { value: T; nth: number }[] {
  const seen = new Map<T, number>();
  return list.map((value) => {
    const nth = (seen.get(value) ?? 0) + 1;
    seen.set(value, nth);
    return { value, nth };
  });
}

/**
 * The positions of a longest increasing run in `ranks`. Where several runs are as long, the one
 * found by keeping the smallest end for each length, which is what the recordings show.
 */
function longestIncreasing(ranks: readonly number[]): Set<number> {
  const ends: number[] = [];
  const previous: number[] = [];
  ranks.forEach((rank, i) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((ranks[ends[middle] as number] as number) < rank) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    previous[i] = low > 0 ? (ends[low - 1] as number) : -1;
    ends[low] = i;
  });
  const kept = new Set<number>();
  for (let i = ends.length > 0 ? (ends[ends.length - 1] as number) : -1; i !== -1; i = previous[i] as number) {
    kept.add(i);
  }
  return kept;
}

/**
 * The edits that turn `from` into `to`, in the order and form Java EMF's change recorder gives
 * them: removals first, front to back, then moves of the elements outside the longest run that
 * is already in order, then additions front to back, one value each. Equal values pair up in
 * order of appearance. The rule is fitted to the `change/list-changes*` recordings.
 */
export function listEdits<T>(from: readonly T[], to: readonly T[]): ListEdit<T>[] {
  const edits: ListEdit<T>[] = [];
  const key = (o: { value: T; nth: number }): string => `${o.nth}`;
  const target = new Map<T, Map<string, number>>();
  occurrences(to).forEach((o, rank) => {
    const byNth = target.get(o.value) ?? new Map<string, number>();
    byNth.set(key(o), rank);
    target.set(o.value, byNth);
  });
  // The rank each remaining element has in the target, in the list's current order.
  const ranks: number[] = [];
  let at = 0;
  for (const o of occurrences(from)) {
    const rank = target.get(o.value)?.get(key(o));
    if (rank === undefined) {
      edits.push({ kind: "REMOVE", index: at });
    } else {
      ranks.push(rank);
      at++;
    }
  }
  const kept = longestIncreasing(ranks);
  const placed = new Set<number>([...kept].map((i) => ranks[i] as number));
  const moving = ranks.filter((_, i) => !kept.has(i));
  const current = [...ranks];
  for (const rank of moving) {
    const index = current.indexOf(rank);
    current.splice(index, 1);
    // After the last element already in place that comes before it in the target.
    let moveToIndex = 0;
    current.forEach((other, i) => {
      if (placed.has(other) && other < rank) {
        moveToIndex = i + 1;
      }
    });
    current.splice(moveToIndex, 0, rank);
    placed.add(rank);
    if (index !== moveToIndex) {
      edits.push({ kind: "MOVE", index, moveToIndex });
    }
  }
  const present = new Set(ranks);
  to.forEach((value, index) => {
    if (!present.has(index)) {
      edits.push({ kind: "ADD", index, values: [value] });
    }
  });
  return edits;
}

/** What `equalize` needs of a list: the core's `EList` has it. */
export interface EditableList<T> {
  readonly size: number;
  get(index: number): T;
  indexOf(value: T): number;
  addAt(index: number, value: T): void;
  remove(value: T): boolean;
  move(newPosition: number, oldPosition: number): T;
}

/**
 * Makes a list of unique elements hold exactly `to`, in order, with the moves, additions and
 * removals Java EMF makes when it applies a change to a containment list, a list with an
 * opposite or a resource's contents. The rule is fitted to the `change/list-changes-containment`
 * and `change/list-changes-opposites` recordings.
 */
export function equalize<T>(list: EditableList<T>, to: readonly T[]): void {
  let i = 0;
  while (i < to.length) {
    const wanted = to[i] as T;
    if (i < list.size && list.get(i) === wanted) {
      i++;
      continue;
    }
    const found = list.indexOf(wanted);
    if (found === -1) {
      list.addAt(i, wanted);
      i++;
      continue;
    }
    const here = list.get(i);
    const belongs = to.indexOf(here);
    if (belongs === -1) {
      list.remove(here);
    } else if (belongs > found) {
      list.move(belongs, i);
    } else {
      list.move(i, found);
      i++;
    }
  }
  while (list.size > to.length) {
    list.remove(list.get(list.size - 1));
  }
}

/**
 * Gives the equal entries of feature maps the same object, so that lists of them can be compared:
 * an entry is made anew when its value leaves the map and comes back. Other elements stay.
 */
export function canonicalEntries(): (list: readonly unknown[]) => unknown[] {
  const known = new Map<EStructuralFeature, Map<unknown, unknown>>();
  return (list) =>
    list.map((element) => {
      if (!isFeatureMapEntry(element)) {
        return element;
      }
      const byValue = known.get(element.eStructuralFeature) ?? new Map<unknown, unknown>();
      known.set(element.eStructuralFeature, byValue);
      if (!byValue.has(element.value)) {
        byValue.set(element.value, element);
      }
      return byValue.get(element.value);
    });
}

/**
 * Makes a feature map hold the entries of `to`, in order. Unlike {@link equalize} it takes equal
 * entries, of text or of a member that isn't unique, and adds before it removes what is left
 * over, as recorded (`change/apply-feature-maps`). Everything before position `i` is in place, so
 * entries are only looked for after it. `single` tells the members that have at most one entry.
 */
export function equalizeMap(map: EList<unknown>, to: readonly unknown[], single: (feature: EStructuralFeature) => boolean): void {
  const canonical = canonicalEntries();
  const wanted = canonical(to) as FeatureMapEntry[];
  let now = canonical(map.toArray()) as FeatureMapEntry[];
  let i = 0;
  while (i < wanted.length) {
    const entry = wanted[i] as FeatureMapEntry;
    const here = now[i];
    if (here === entry) {
      i++;
      continue;
    }
    const found = now.indexOf(entry, i + 1);
    if (here === undefined || found === -1) {
      // The one value of a single-valued member has to go before another can come.
      const current = !single(entry.eStructuralFeature) ? -1 : now.findIndex((each) => each.eStructuralFeature === entry.eStructuralFeature);
      if (current !== -1) {
        map.removeAt(current);
        now.splice(current, 1);
      }
      map.addAt(i, to[i]);
      now.splice(i, 0, entry);
      if (map.size !== now.length) {
        // Adding a contained object also takes it out of another member of this map.
        now = canonical(map.toArray()) as FeatureMapEntry[];
      }
    } else {
      const belongs = wanted.indexOf(here, i + 1);
      if (belongs === -1) {
        map.removeAt(i);
        now.splice(i, 1);
      } else {
        const [from, target] = belongs > found ? [i, Math.min(belongs, now.length - 1)] : [found, i];
        map.move(target, from);
        now.splice(target, 0, ...now.splice(from, 1));
      }
    }
  }
  while (map.size > to.length) {
    map.removeAt(map.size - 1);
  }
}
