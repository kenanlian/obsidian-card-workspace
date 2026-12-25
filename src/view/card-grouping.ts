import { resolveTimeBucket } from "./time-grouping";
import type { App } from "obsidian";
import type { GroupOrderBy, GroupSpec } from "../card-grouping-settings";
import type { UiStrings } from "../i18n";
import { resolveRuleLabel, type BoxGroupingRule } from "./box-rule-identity";
import { compileQuery, fromRules, queryNeedsMetadata } from "../query";
import type { GroupHeaderContent } from "./group-header-content";
import { getFileTagEntries } from "./metadata-utils";
import { buildPropertyGroupBuckets } from "./property-grouping";
import type { NoteCardRecord, Rule } from "./types";

/**
 * One resolved bucket. Every card resolves to exactly one of these.
 *
 * `sortKey` is a string for every dimension so a single comparator serves all
 * of them. The missing bucket and the box-rule manual bucket never reach that
 * comparator — they are partitioned to the end — so their `sortKey` carries no
 * meaning.
 */
export interface GroupBucket {
  readonly key: string;
  readonly label: string;
  readonly detail: string;
  readonly header: GroupHeaderContent;
  readonly sortKey: string;
  readonly isMissing: boolean;
}

/** Localized labels for the buckets that have no vault-derived name. */
export interface GroupLabels {
  readonly vaultRoot: string;
  readonly noTag: string;
  readonly noTask: string;
  readonly manual: string;
}

export interface CardGroupSegment {
  readonly key: string;
  readonly label: string;
  readonly detail: string;
  readonly header: GroupHeaderContent;
  /** Full membership, counted before collapse. */
  readonly count: number;
  /** `0` when collapsed, otherwise equal to `count`. */
  readonly visibleCount: number;
  /** Index into the post-collapse card array. */
  readonly startIndex: number;
  readonly collapsed: boolean;
  readonly isMissingBucket: boolean;
}

export interface GroupArrangement<T extends { readonly path: string } = NoteCardRecord> {
  readonly cards: T[];
  readonly groups?: readonly { key: string; label: string; cards: T[] }[];
  readonly segments: CardGroupSegment[];
}

/** The part of a group spec the arrangement reads; `"none"` means a flat stream. */
export type GroupOrderSpec = Pick<GroupSpec, "orderBy" | "orderDirection"> & { readonly dimension: string };

const TAG_MISSING_BUCKET_KEY = "tag:__none__";
/** Not a legal tag character, so distinct tag sets can never collide on a key. */
const TAG_SET_KEY_SEPARATOR = "\u001f";
const TAG_SET_TEXT_SEPARATOR = " ";
const MANUAL_RULE_BUCKET_KEY = "rule:__manual__";
const TASK_INCOMPLETE_BUCKET_KEY = "task:incomplete";
const TASK_COMPLETE_BUCKET_KEY = "task:complete";
const TASK_MISSING_BUCKET_KEY = "task:none";

/**
 * Stand-in for a card whose path is absent from the bucket map. That is a
 * programming error, so this keeps no localized label; it exists only so
 * cardinality cannot silently shrink.
 */
const FALLBACK_MISSING_BUCKET: GroupBucket = {
  key: "group:__missing__",
  label: "",
  detail: "",
  header: { kind: "text", text: "" },
  sortKey: "",
  isMissing: true,
};

function resolveFolderBucket(card: NoteCardRecord, labels: GroupLabels): GroupBucket {
  const separatorIndex = card.path.lastIndexOf("/");
  const parentPath = separatorIndex === -1 ? "" : card.path.slice(0, separatorIndex);
  const nameIndex = parentPath.lastIndexOf("/");
  const label = parentPath === "" ? labels.vaultRoot : parentPath.slice(nameIndex + 1);

  return {
    key: `folder:${parentPath}`,
    label,
    detail: parentPath,
    header: { kind: "folder", name: label, path: parentPath },
    sortKey: parentPath,
    isMissing: false,
  };
}

function resolveTagBucket(app: App, card: NoteCardRecord, labels: GroupLabels): GroupBucket {
  const entries = getFileTagEntries(app, card.file);
  if (entries.length === 0) {
    return {
      key: TAG_MISSING_BUCKET_KEY,
      label: labels.noTag,
      detail: "",
      header: { kind: "tags", tags: [] },
      sortKey: "",
      isMissing: true,
    };
  }

  // The bucket is the whole tag set, not one representative tag: `#A` and
  // `#A #B` are different groups. `getFileTagEntries` already deduplicates by
  // normalized path, and sorting here makes the set order-independent, so
  // `#A #B` and `#B #A` resolve to the same bucket. Paths stay literal — no
  // ancestor roll-up — so `#C/D` never joins `#C`.
  const sorted = [...entries].sort((left, right) => left.normalized.localeCompare(right.normalized));
  const normalized = sorted.map((entry) => entry.normalized);

  return {
    key: `tag:${normalized.join(TAG_SET_KEY_SEPARATOR)}`,
    label: sorted.map((entry) => `#${entry.display}`).join(TAG_SET_TEXT_SEPARATOR),
    detail: "",
    header: { kind: "tags", tags: sorted.map((entry) => entry.display) },
    sortKey: normalized.join(TAG_SET_TEXT_SEPARATOR),
    isMissing: false,
  };
}

/** Compile once per projection and use one cache read across all branches. */
function createBoxRuleResolver(
  app: App,
  rules: readonly BoxGroupingRule[],
  labels: GroupLabels,
  strings: UiStrings,
  now: number,
): (card: NoteCardRecord) => GroupBucket {
  const manual: GroupBucket = {
    key: MANUAL_RULE_BUCKET_KEY,
    label: labels.manual,
    detail: "",
    header: { kind: "box-rule", text: labels.manual },
    sortKey: "",
    isMissing: false,
  };
  const date = new Date(now);
  let needsMetadata = false;
  const buckets = rules.map((rule, index) => {
    const tree = rule.query ?? fromRules([rule]);
    needsMetadata ||= queryNeedsMetadata(tree);
    const label = resolveRuleLabel(strings, rule);
    const bucket: GroupBucket = {
      key: `rule:${rule.id}`,
      label,
      detail: "",
      header: { kind: "box-rule", text: label },
      sortKey: String(index).padStart(6, "0"),
      isMissing: false,
    };
    return { bucket, matches: compileQuery(tree, date) };
  });
  // A manual member may match a subgroup while failing the enclosing AND.
  const whole = rules.at(-1)?.query ? buckets.pop() : undefined;
  return ({ file }) => {
    const cache = needsMetadata ? app.metadataCache.getFileCache(file) : null;
    if (whole && !whole.matches(file, cache)) return manual;
    return buckets.find(entry => entry.matches(file, cache))?.bucket ?? whole?.bucket ?? manual;
  };
}

function resolveTaskBucket(
  card: NoteCardRecord,
  labels: GroupLabels,
  strings: UiStrings,
): GroupBucket {
  const summary = card.taskSummary;
  if (summary === null) {
    return {
      key: TASK_MISSING_BUCKET_KEY,
      label: labels.noTask,
      detail: "",
      header: { kind: "task", text: labels.noTask },
      sortKey: "2",
      isMissing: true,
    };
  }

  if (summary.incomplete > 0) {
    return {
      key: TASK_INCOMPLETE_BUCKET_KEY,
      label: strings.sortGroup.bucketTaskIncomplete,
      detail: "",
      header: { kind: "task", text: strings.sortGroup.bucketTaskIncomplete },
      sortKey: "0",
      isMissing: false,
    };
  }

  return {
    key: TASK_COMPLETE_BUCKET_KEY,
    label: strings.sortGroup.bucketTaskComplete,
    detail: "",
    header: { kind: "task", text: strings.sortGroup.bucketTaskComplete },
    sortKey: "1",
    isMissing: false,
  };
}

/**
 * Resolve one bucket per card, keyed by card path.
 *
 * This is the half that reads vault metadata; it is deterministic given the
 * vault. `dimension: "none"` returns an empty map.
 */
/**
 * Two notes can share a normalized tag while spelling it differently, and the
 * arrangement keeps whichever bucket its first member produced — so without a
 * canonical choice the header casing would follow card order. Settle it with
 * the same lexicographic rule `getFileTagEntries` already uses to resolve the
 * identical collision inside one file.
 */
function canonicalizeTagLabels(buckets: Map<string, GroupBucket>): void {
  const canonicalByKey = new Map<string, GroupBucket>();
  for (const bucket of buckets.values()) {
    const current = canonicalByKey.get(bucket.key);
    if (current === undefined || bucket.label < current.label) {
      canonicalByKey.set(bucket.key, bucket);
    }
  }

  for (const [path, bucket] of buckets) {
    const canonical = canonicalByKey.get(bucket.key);
    if (canonical !== undefined && canonical.label !== bucket.label) {
      buckets.set(path, { ...bucket, label: canonical.label, header: canonical.header });
    }
  }
}

export function buildGroupBuckets(
  app: App,
  cards: readonly NoteCardRecord[],
  spec: GroupSpec,
  rules: readonly Rule[],
  labels: GroupLabels,
  strings: UiStrings,
  now: number = Date.now(),
): Map<string, GroupBucket> {
  const buckets = new Map<string, GroupBucket>();
  if (spec.dimension === "none") {
    return buckets;
  }
  if (spec.dimension === "property") {
    return buildPropertyGroupBuckets(app, cards, spec.propertyKey ?? "", strings);
  }

  const resolveBoxRule = spec.dimension === "box-rule" ? createBoxRuleResolver(app, rules, labels, strings, now) : null;
  for (const card of cards) {
    switch (spec.dimension) {
      case "ctime":
      case "mtime":
        buckets.set(card.path, resolveTimeBucket(card[spec.dimension], spec.dimension, spec.timeGranularity ?? "day", strings.sortGroup, now));
        break;
      case "folder":
        buckets.set(card.path, resolveFolderBucket(card, labels));
        break;
      case "tag":
        buckets.set(card.path, resolveTagBucket(app, card, labels));
        break;
      case "box-rule":
        buckets.set(card.path, resolveBoxRule!(card));
        break;
      case "task":
        buckets.set(card.path, resolveTaskBucket(card, labels, strings));
        break;
      default: {
        const exhaustive: never = spec.dimension;
        throw new Error(`Unhandled group dimension: ${String(exhaustive)}`);
      }
    }
  }

  if (spec.dimension === "tag") {
    canonicalizeTagLabels(buckets);
  }

  return buckets;
}

interface PendingGroup<T> {
  bucket: GroupBucket;
  cards: T[];
}

/**
 * Total comparator: `orderBy` first, then the dimension's default sort key,
 * then the bucket key, so ordering is stable across reloads.
 */
function compareGroups<T>(left: PendingGroup<T>, right: PendingGroup<T>, orderBy: GroupOrderBy): number {
  if (orderBy === "name") {
    const byLabel = left.bucket.label.localeCompare(right.bucket.label);
    if (byLabel !== 0) {
      return byLabel;
    }
  } else if (orderBy === "count") {
    const byCount = left.cards.length - right.cards.length;
    if (byCount !== 0) {
      return byCount;
    }
  }

  const bySortKey = left.bucket.sortKey.localeCompare(right.bucket.sortKey);
  if (bySortKey !== 0) {
    return bySortKey;
  }

  return left.bucket.key.localeCompare(right.bucket.key);
}

function partitionIntoGroups<T extends { readonly path: string }>(
  cards: readonly T[],
  buckets: ReadonlyMap<string, GroupBucket | readonly GroupBucket[]>,
): PendingGroup<T>[] {
  const groups: PendingGroup<T>[] = [];
  const groupsByKey = new Map<string, PendingGroup<T>>();

  for (const card of cards) {
    const membership = buckets.get(card.path) ?? FALLBACK_MISSING_BUCKET;
    for (const bucket of (Array.isArray(membership) ? membership : [membership]) as readonly GroupBucket[]) {
      let group = groupsByKey.get(bucket.key);
      if (!group) {
        group = { bucket, cards: [] };
        groupsByKey.set(bucket.key, group);
        groups.push(group);
      }
      group.cards.push(card);
    }
  }

  return groups;
}

/**
 * Order groups per C4: the manual and missing buckets are partitioned out of
 * the comparator entirely and pinned to the end in both directions — manual
 * first, then missing.
 */
function orderGroups<T>(groups: PendingGroup<T>[], spec: GroupOrderSpec): PendingGroup<T>[] {
  const ordered: PendingGroup<T>[] = [];
  const manual: PendingGroup<T>[] = [];
  const missing: PendingGroup<T>[] = [];

  for (const group of groups) {
    if (group.bucket.isMissing) {
      missing.push(group);
    } else if (group.bucket.key === MANUAL_RULE_BUCKET_KEY) {
      manual.push(group);
    } else {
      ordered.push(group);
    }
  }

  ordered.sort((left, right) => compareGroups(left, right, spec.orderBy));
  if (spec.orderDirection === "desc") {
    ordered.reverse();
  }

  return [...ordered, ...manual, ...missing];
}

/**
 * Pure projection from a flat card array to a grouped card array plus its
 * segment table.
 *
 * Input relative order is preserved inside every group, so the pin-first order
 * established by the preceding pipeline step survives grouping. Collapsed
 * groups drop their cards but keep their segment and full `count`.
 */
export function arrangeCardsByGroup<T extends { readonly path: string }>(
  cards: readonly T[],
  buckets: ReadonlyMap<string, GroupBucket | readonly GroupBucket[]>,
  spec: GroupOrderSpec,
  collapsedKeys: ReadonlySet<string>,
  captureGroups = false,
): GroupArrangement<T> {
  if (spec.dimension === "none") {
    return { cards: cards as T[], segments: [] };
  }

  const groups = orderGroups(partitionIntoGroups(cards, buckets), spec);
  const arrangedCards: T[] = [];
  const segments: CardGroupSegment[] = [];

  for (const group of groups) {
    const collapsed = collapsedKeys.has(group.bucket.key);
    const startIndex = arrangedCards.length;
    if (!collapsed) {
      for (const card of group.cards) {
        arrangedCards.push(card);
      }
    }

    segments.push({
      key: group.bucket.key,
      label: group.bucket.label,
      detail: group.bucket.detail,
      header: group.bucket.header,
      count: group.cards.length,
      visibleCount: collapsed ? 0 : group.cards.length,
      startIndex,
      collapsed,
      isMissingBucket: group.bucket.isMissing,
    });
  }

  return { cards: arrangedCards, segments, ...(captureGroups ? { groups: groups.map(group => ({ key: group.bucket.key, label: group.bucket.label, cards: group.cards })) } : {}) };
}
