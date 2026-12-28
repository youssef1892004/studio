import type {
  EditOwnership,
  MotionElement,
  MotionGraphicsDocument,
  PendingAiFieldSuggestion,
  UserEditProtectionMetadata,
} from '../motion-graphics/types';
import type { TimelineItem, TimelineItemMetadata } from '../types';

export type {
  EditOwnership,
  PendingAiFieldSuggestion,
  UserEditProtectionMetadata,
  TimelineItemMetadata,
};

export type ProtectableTarget = MotionElement | TimelineItem;

export type ProtectedFieldCategory =
  | 'text'
  | 'timing'
  | 'style'
  | 'asset'
  | 'animation'
  | 'transform'
  | 'visibility'
  | 'other';

export interface StampUserModifiedOptions {
  /**
   * Optional explicit ownership override. Defaults to preserving 'user',
   * otherwise upgrading to 'hybrid' when fields are stamped.
   */
  ownership?: EditOwnership;
  /**
   * Optional generationSessionId to preserve/attach if not already present.
   */
  generationSessionId?: string;
  /**
   * When true (default), clears any existing pendingAiSuggestions for the newly
   * user-edited fields because the user's fresh edit supersedes them.
   */
  clearStaleSuggestions?: boolean;
  /**
   * When true (default), clearing stale suggestions also clears aliased keys.
   */
  expandFieldAliases?: boolean;
}

export interface UserProtectionCheckOptions {
  field?: string;
  userDeletedElementIds?: readonly string[];
  expandFieldAliases?: boolean;
}

export interface AiPatchMergeOptions {
  aiSourceRevision?: number;
  generationSessionId?: string;
  reason?: string;
  updatedAt?: string;
  /**
   * Optional list of element/slot IDs explicitly deleted by the user.
   * If target.id (or target.slotId / target.assetSlotId) appears here, the AI patch is skipped.
   */
  userDeletedElementIds?: readonly string[];
  /**
   * When true (default), conflicting AI values for user-modified (or locked AI) fields
   * are stored in `pendingAiSuggestions` for Accept/Keep UX.
   */
  queuePendingSuggestions?: boolean;
  /**
   * When true (default), field protection checks expand property aliases
   * (e.g. text <-> content, mediaUrl <-> src <-> url, start <-> startTime, color <-> textColor).
   */
  expandFieldAliases?: boolean;
}

export interface AiPatchMergeResult<T extends ProtectableTarget> {
  result: T;
  appliedFields: string[];
  skippedProtectedFields: string[];
  queuedSuggestionFields: string[];
  skippedWholeTarget: boolean;
  skipReason?: 'deleted_by_user' | 'ownership_user' | 'locked';
}

export interface MotionDocumentMergeResult {
  document: MotionGraphicsDocument;
  appliedElementIds: string[];
  skippedDeletedElementIds: string[];
  protectedElementIds: string[];
  queuedSuggestionCount: number;
}

export interface ResolvePendingSuggestionOptions {
  /**
   * When decision === 'accept', by default the accepted field is removed from
   * userModifiedFields so it returns to AI sync. Set true to keep it protected.
   */
  keepFieldProtected?: boolean;
  expandFieldAliases?: boolean;
}

const PROTECTION_BOOKKEEPING_KEYS = new Set<string>([
  'id',
  'ownership',
  'generationSessionId',
  'aiSourceRevision',
  'userModifiedFields',
  'pendingAiSuggestions',
  'userDeletedElementIds',
  'metadata',
  'compiledHtml',
  'compiledCss',
  'compiledJs',
  'baseline',
  'isGenerating',
  'uploadStatus',
]);

const NESTED_MERGEABLE_KEYS = new Set<string>([
  'textStyle',
  'transform',
  'animation',
  'adjustments',
  'crop',
  'panZoom',
  'motionGroup',
  'springConfig',
]);

const VALUE_SYNC_UNIVERSAL_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['start', 'startTime'],
  ['color', 'textColor'],
  ['fillColor', 'backgroundColor'],
  ['strokeColor', 'borderColor'],
  ['strokeWidth', 'borderWidth'],
  ['mediaFit', 'objectFit', 'fit'],
  ['isLocked', 'locked'],
];

const PROTECTION_ONLY_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['animation', 'animations', 'transformAnimation'],
];

const MEDIA_MOTION_TYPES = new Set<string>(['image', 'video']);
const VISUAL_TIMELINE_TYPES = new Set<string>(['image', 'video']);
const AUDIO_TIMELINE_TYPES = new Set<string>(['audio', 'voice', 'music', 'sfx']);
const TEXT_TIMELINE_TYPES = new Set<string>(['text', 'subtitle']);

function isPlainObject(value: unknown): value is Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function cloneValue<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const copy: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      copy[k] = cloneValue(v);
    }
    return copy as T;
  }
  return value;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const aKeys = Object.keys(a).filter((k) => a[k] !== undefined);
    const bKeys = Object.keys(b).filter((k) => b[k] !== undefined);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!deepEqual(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

export function isTimelineItemTarget(target: unknown): target is TimelineItem {
  if (!target || typeof target !== 'object') return false;
  const obj = target as Record<string, any>;
  // MotionGraphicsDocument always has an `elements` array — never a TimelineItem
  if (Array.isArray(obj.elements)) return false;
  // MotionElement always carries numeric top-level geometry x/y/width/height
  const hasMotionGeometry =
    typeof obj.x === 'number' &&
    typeof obj.y === 'number' &&
    typeof obj.width === 'number' &&
    typeof obj.height === 'number';
  if (hasMotionGeometry) return false;

  if (typeof obj.start === 'number') return true;
  if (obj.metadata && typeof obj.metadata === 'object') return true;
  if (
    'layerId' in obj ||
    'textStyle' in obj ||
    'motionGraphics' in obj ||
    'audioUrl' in obj ||
    'adjustments' in obj ||
    'locked' in obj
  ) {
    return true;
  }
  return false;
}

function readProtectionMeta(target: ProtectableTarget): UserEditProtectionMetadata {
  if (isTimelineItemTarget(target)) {
    const m = target.metadata;
    return {
      ownership: m?.ownership,
      generationSessionId: m?.generationSessionId,
      aiSourceRevision: m?.aiSourceRevision,
      userModifiedFields: Array.isArray(m?.userModifiedFields)
        ? [...m.userModifiedFields]
        : undefined,
      pendingAiSuggestions: isPlainObject(m?.pendingAiSuggestions)
        ? { ...m.pendingAiSuggestions }
        : undefined,
    };
  }
  const el = target as MotionElement;
  return {
    ownership: el.ownership,
    generationSessionId: el.generationSessionId,
    aiSourceRevision: el.aiSourceRevision,
    userModifiedFields: Array.isArray(el.userModifiedFields)
      ? [...el.userModifiedFields]
      : undefined,
    pendingAiSuggestions: isPlainObject(el.pendingAiSuggestions)
      ? { ...el.pendingAiSuggestions }
      : undefined,
  };
}

function writeProtectionMeta<T extends ProtectableTarget>(
  target: T,
  meta: UserEditProtectionMetadata
): T {
  const cleanedModifiedFields =
    meta.userModifiedFields && meta.userModifiedFields.length > 0
      ? dedupeFields(meta.userModifiedFields)
      : undefined;
  const cleanedPending =
    meta.pendingAiSuggestions && Object.keys(meta.pendingAiSuggestions).length > 0
      ? { ...meta.pendingAiSuggestions }
      : undefined;

  if (isTimelineItemTarget(target)) {
    const nextMetadata: TimelineItemMetadata = {
      ...(target.metadata || {}),
    };
    if (meta.ownership !== undefined) nextMetadata.ownership = meta.ownership;
    else delete nextMetadata.ownership;

    if (meta.generationSessionId !== undefined) {
      nextMetadata.generationSessionId = meta.generationSessionId;
    }
    if (meta.aiSourceRevision !== undefined) {
      nextMetadata.aiSourceRevision = meta.aiSourceRevision;
    }
    if (cleanedModifiedFields) {
      nextMetadata.userModifiedFields = cleanedModifiedFields;
    } else {
      delete nextMetadata.userModifiedFields;
    }
    if (cleanedPending) {
      nextMetadata.pendingAiSuggestions = cleanedPending;
    } else {
      delete nextMetadata.pendingAiSuggestions;
    }

    return {
      ...target,
      metadata: nextMetadata,
    } as T;
  }

  const nextElement: Record<string, any> = { ...target };
  if (meta.ownership !== undefined) nextElement.ownership = meta.ownership;
  else delete nextElement.ownership;

  if (meta.generationSessionId !== undefined) {
    nextElement.generationSessionId = meta.generationSessionId;
  }
  if (meta.aiSourceRevision !== undefined) {
    nextElement.aiSourceRevision = meta.aiSourceRevision;
  }
  if (cleanedModifiedFields) {
    nextElement.userModifiedFields = cleanedModifiedFields;
  } else {
    delete nextElement.userModifiedFields;
  }
  if (cleanedPending) {
    nextElement.pendingAiSuggestions = cleanedPending;
  } else {
    delete nextElement.pendingAiSuggestions;
  }

  return nextElement as T;
}

function dedupeFields(fields: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of fields) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function getAliasGroupsForTarget(
  target?: ProtectableTarget,
  includeProtectionOnly = true
): (readonly string[])[] {
  const groups: (readonly string[])[] = [
    ...VALUE_SYNC_UNIVERSAL_ALIAS_GROUPS,
    ...(includeProtectionOnly ? PROTECTION_ONLY_ALIAS_GROUPS : []),
  ];
  if (!target) {
    groups.push(['text', 'content'], ['mediaUrl', 'src', 'url'], ['audioUrl', 'url']);
    return groups;
  }

  if (isTimelineItemTarget(target)) {
    if (VISUAL_TIMELINE_TYPES.has(target.type)) {
      groups.push(['url', 'content', 'src', 'mediaUrl']);
    } else if (AUDIO_TIMELINE_TYPES.has(target.type)) {
      groups.push(['audioUrl', 'url', 'src']);
    } else if (TEXT_TIMELINE_TYPES.has(target.type)) {
      groups.push(['content', 'text']);
    } else {
      groups.push(['url', 'src', 'mediaUrl'], ['audioUrl', 'url']);
    }
    return groups;
  }

  if (MEDIA_MOTION_TYPES.has(target.type)) {
    groups.push(['mediaUrl', 'src', 'url', 'content']);
  } else {
    groups.push(['text', 'content'], ['mediaUrl', 'src', 'url']);
  }
  return groups;
}

export function normalizeProtectedFieldName(field: string): string {
  return field.trim();
}

export function expandProtectedFieldAliases(
  fields: string | readonly string[],
  target?: ProtectableTarget,
  includeProtectionOnly = true
): string[] {
  const input = typeof fields === 'string' ? [fields] : fields;
  const groups = getAliasGroupsForTarget(target, includeProtectionOnly);
  const expanded = new Set<string>();

  for (const raw of input) {
    const field = normalizeProtectedFieldName(raw);
    if (!field) continue;
    expanded.add(field);

    const dotIdx = field.indexOf('.');
    const root = dotIdx >= 0 ? field.slice(0, dotIdx) : field;
    const suffix = dotIdx >= 0 ? field.slice(dotIdx) : '';

    for (const group of groups) {
      if (group.includes(root)) {
        for (const alias of group) {
          expanded.add(suffix ? `${alias}${suffix}` : alias);
        }
      }
    }
  }

  return Array.from(expanded);
}

export function classifyProtectedField(field: string): ProtectedFieldCategory {
  const root = field.split('.')[0];
  if (['text', 'content', 'highlightWords', 'name', 'words', 'transcript'].includes(root)) {
    return 'text';
  }
  if (
    ['start', 'startTime', 'duration', 'trimStart', 'trimEnd', 'mediaStartOffset', 'playbackRate'].includes(
      root
    )
  ) {
    return 'timing';
  }
  if (
    [
      'color',
      'textColor',
      'fillColor',
      'backgroundColor',
      'strokeColor',
      'borderColor',
      'strokeWidth',
      'borderWidth',
      'borderRadius',
      'fontFamily',
      'fontSize',
      'fontWeight',
      'textAlign',
      'direction',
      'letterSpacing',
      'lineHeight',
      'textShadow',
      'highlightColor',
      'boxShadow',
      'backdropBlur',
      'filter',
      'glowColor',
      'glowBlur',
      'textStyle',
      'adjustments',
    ].includes(root)
  ) {
    return 'style';
  }
  if (['url', 'src', 'mediaUrl', 'audioUrl', 'mediaFit', 'objectFit', 'fit', 'crop'].includes(root)) {
    return 'asset';
  }
  if (
    [
      'animation',
      'animations',
      'transformAnimation',
      'keyframes',
      'panZoom',
      'transition',
      'transitionIn',
      'transitionOut',
      'springConfig',
    ].includes(root)
  ) {
    return 'animation';
  }
  if (
    ['x', 'y', 'width', 'height', 'scale', 'scaleX', 'scaleY', 'rotation', 'transform', 'zIndex'].includes(
      root
    )
  ) {
    return 'transform';
  }
  if (['opacity', 'hidden', 'visible', 'isLocked', 'locked', 'isMuted', 'volume'].includes(root)) {
    return 'visibility';
  }
  return 'other';
}

function getNestedValue(obj: Record<string, any>, dotPath: string): unknown {
  if (!dotPath.includes('.')) return obj[dotPath];
  const parts = dotPath.split('.');
  let curr: any = obj;
  for (const part of parts) {
    if (!curr || typeof curr !== 'object') return undefined;
    curr = curr[part];
  }
  return curr;
}

function setNestedValueImmutable<T extends Record<string, any>>(
  obj: T,
  dotPath: string,
  value: unknown
): T {
  const parts = dotPath.split('.');
  if (parts.length === 1) {
    return {
      ...obj,
      [parts[0]]: cloneValue(value),
    };
  }
  const [head, ...rest] = parts;
  const existingChild = isPlainObject(obj[head]) ? obj[head] : {};
  return {
    ...obj,
    [head]: setNestedValueImmutable(existingChild, rest.join('.'), value),
  };
}

function isFieldCoveredByModifiedList(
  modifiedFields: readonly string[],
  candidateField: string,
  target: ProtectableTarget,
  expandAliases: boolean
): boolean {
  if (!modifiedFields || modifiedFields.length === 0) return false;

  const candidateSet = expandAliases
    ? expandProtectedFieldAliases([candidateField], target)
    : [normalizeProtectedFieldName(candidateField)];

  const normalizedModified = expandAliases
    ? expandProtectedFieldAliases(modifiedFields, target)
    : dedupeFields(modifiedFields);

  for (const mod of normalizedModified) {
    for (const cand of candidateSet) {
      if (cand === mod) return true;
      // Parent field in userModifiedFields (e.g. 'textStyle') protects nested path ('textStyle.color')
      if (cand.startsWith(`${mod}.`)) return true;
    }
  }
  return false;
}

function hasAnyModifiedSubfield(
  modifiedFields: readonly string[],
  parentKey: string,
  target: ProtectableTarget,
  expandAliases: boolean
): boolean {
  if (!modifiedFields || modifiedFields.length === 0) return false;
  const parentAliases = expandAliases
    ? expandProtectedFieldAliases([parentKey], target)
    : [parentKey];
  const normalizedModified = expandAliases
    ? expandProtectedFieldAliases(modifiedFields, target)
    : dedupeFields(modifiedFields);

  return normalizedModified.some((mod) =>
    parentAliases.some((alias) => mod.startsWith(`${alias}.`))
  );
}

function isTargetLocked(target: ProtectableTarget): boolean {
  if (isTimelineItemTarget(target)) {
    return Boolean(target.locked);
  }
  return Boolean((target as MotionElement).isLocked);
}

function collectTargetIdentifiers(target: ProtectableTarget | string): string[] {
  if (typeof target === 'string') return target ? [target] : [];
  const ids: string[] = [];
  if (typeof target.id === 'string' && target.id) ids.push(target.id);
  const slotId = (target as any).slotId;
  if (typeof slotId === 'string' && slotId) ids.push(slotId);
  const assetSlotId = (target as any).assetSlotId;
  if (typeof assetSlotId === 'string' && assetSlotId) ids.push(assetSlotId);
  return ids;
}

export function createAiDraftProtectionMeta(
  generationSessionId: string,
  aiSourceRevision = 1
): UserEditProtectionMetadata {
  return {
    ownership: 'ai_draft',
    generationSessionId,
    aiSourceRevision,
  };
}

export function getUserModifiedFields(target: ProtectableTarget): string[] {
  return readProtectionMeta(target).userModifiedFields ?? [];
}

export function getPendingAiSuggestions(
  target: ProtectableTarget
): Record<string, PendingAiFieldSuggestion> {
  return readProtectionMeta(target).pendingAiSuggestions ?? {};
}

export function hasPendingAiSuggestions(target: ProtectableTarget): boolean {
  const pending = getPendingAiSuggestions(target);
  return Object.keys(pending).length > 0;
}

export function countPendingAiSuggestions(
  target: ProtectableTarget | MotionGraphicsDocument | readonly ProtectableTarget[]
): number {
  if (Array.isArray(target)) {
    return target.reduce((sum, item) => sum + Object.keys(getPendingAiSuggestions(item)).length, 0);
  }
  if (target && typeof target === 'object' && Array.isArray((target as MotionGraphicsDocument).elements)) {
    return (target as MotionGraphicsDocument).elements.reduce(
      (sum, el) => sum + Object.keys(getPendingAiSuggestions(el)).length,
      0
    );
  }
  return Object.keys(getPendingAiSuggestions(target as ProtectableTarget)).length;
}

export function isElementDeletedByUser(
  targetOrId: ProtectableTarget | string,
  deletedIdsOrContainer?: readonly string[] | MotionGraphicsDocument | TimelineItem | null
): boolean {
  if (!deletedIdsOrContainer) return false;
  let deletedIds: readonly string[] | undefined;
  if (Array.isArray(deletedIdsOrContainer)) {
    deletedIds = deletedIdsOrContainer;
  } else if (
    typeof deletedIdsOrContainer === 'object' &&
    'metadata' in deletedIdsOrContainer &&
    Array.isArray(deletedIdsOrContainer.metadata?.userDeletedElementIds)
  ) {
    deletedIds = deletedIdsOrContainer.metadata.userDeletedElementIds;
  }

  if (!deletedIds || deletedIds.length === 0) return false;
  const deletedSet = new Set(deletedIds);
  const ids = collectTargetIdentifiers(targetOrId);
  return ids.some((id) => deletedSet.has(id));
}

export function isElementUserProtected(
  target: ProtectableTarget,
  fieldOrOptions?: string | UserProtectionCheckOptions,
  extraOptions?: Omit<UserProtectionCheckOptions, 'field'>
): boolean {
  const opts: UserProtectionCheckOptions =
    typeof fieldOrOptions === 'string'
      ? { field: fieldOrOptions, ...(extraOptions || {}) }
      : fieldOrOptions || {};

  const expandAliases = opts.expandFieldAliases !== false;
  const meta = readProtectionMeta(target);

  if (opts.userDeletedElementIds && isElementDeletedByUser(target, opts.userDeletedElementIds)) {
    return true;
  }
  if (
    isTimelineItemTarget(target) &&
    isElementDeletedByUser(target, target.metadata?.userDeletedElementIds)
  ) {
    return true;
  }
  if (meta.ownership === 'user') return true;
  if (isTargetLocked(target)) return true;

  const modifiedFields = meta.userModifiedFields ?? [];
  if (!opts.field) {
    return modifiedFields.length > 0;
  }

  return (
    isFieldCoveredByModifiedList(modifiedFields, opts.field, target, expandAliases) ||
    hasAnyModifiedSubfield(modifiedFields, opts.field, target, expandAliases)
  );
}

export function stampUserModifiedFields<T extends ProtectableTarget>(
  target: T,
  fields: string | readonly string[],
  options?: StampUserModifiedOptions
): T {
  const incoming = dedupeFields(typeof fields === 'string' ? [fields] : fields);
  const meta = readProtectionMeta(target);

  if (incoming.length === 0 && !options?.ownership) {
    return target;
  }

  const mergedFields = dedupeFields([...(meta.userModifiedFields ?? []), ...incoming]);
  const nextOwnership: EditOwnership =
    options?.ownership ??
    (meta.ownership === 'user' ? 'user' : mergedFields.length > 0 ? 'hybrid' : meta.ownership ?? 'ai_draft');

  let nextPending = meta.pendingAiSuggestions ? { ...meta.pendingAiSuggestions } : undefined;
  const shouldClearStale = options?.clearStaleSuggestions !== false;
  const expandAliases = options?.expandFieldAliases !== false;

  if (shouldClearStale && nextPending && incoming.length > 0) {
    const editedSet = new Set(
      expandAliases ? expandProtectedFieldAliases(incoming, target) : incoming
    );
    for (const pendingKey of Object.keys(nextPending)) {
      if (
        editedSet.has(pendingKey) ||
        Array.from(editedSet).some((edited) => pendingKey.startsWith(`${edited}.`))
      ) {
        delete nextPending[pendingKey];
      }
    }
  }

  return writeProtectionMeta(target, {
    ...meta,
    ownership: nextOwnership,
    generationSessionId: meta.generationSessionId ?? options?.generationSessionId,
    userModifiedFields: mergedFields,
    pendingAiSuggestions: nextPending,
  });
}

export function markAiElementDeleted(
  target: MotionGraphicsDocument,
  elementIds: string | readonly string[]
): MotionGraphicsDocument;
export function markAiElementDeleted(
  target: TimelineItem,
  elementIds: string | readonly string[]
): TimelineItem;
export function markAiElementDeleted(
  target: readonly string[],
  elementIds: string | readonly string[]
): string[];
export function markAiElementDeleted(
  target: MotionGraphicsDocument | TimelineItem | readonly string[],
  elementIds: string | readonly string[]
): MotionGraphicsDocument | TimelineItem | string[] {
  const toDelete = dedupeFields(typeof elementIds === 'string' ? [elementIds] : elementIds);
  if (Array.isArray(target)) {
    return toDelete.length === 0 ? [...target] : dedupeFields([...target, ...toDelete]);
  }
  if (toDelete.length === 0) {
    return target as MotionGraphicsDocument | TimelineItem;
  }
  const deleteSet = new Set(toDelete);

  if (Array.isArray((target as MotionGraphicsDocument).elements)) {
    const doc = target as MotionGraphicsDocument;
    const existingDeleted = doc.metadata?.userDeletedElementIds ?? [];
    const nextDeleted = dedupeFields([...existingDeleted, ...toDelete]);
    const nextElements = doc.elements.filter((el) => !deleteSet.has(el.id));

    return {
      ...doc,
      elements: nextElements,
      metadata: {
        ...(doc.metadata || {}),
        userDeletedElementIds: nextDeleted,
      },
    };
  }

  const item = target as TimelineItem;
  const existingDeleted = item.metadata?.userDeletedElementIds ?? [];
  const nextDeleted = dedupeFields([...existingDeleted, ...toDelete]);
  const nextMotionDoc = item.motionGraphics
    ? markAiElementDeleted(item.motionGraphics, toDelete)
    : undefined;

  return {
    ...item,
    ...(nextMotionDoc ? { motionGraphics: nextMotionDoc } : {}),
    metadata: {
      ...(item.metadata || {}),
      userDeletedElementIds: nextDeleted,
    },
  };
}

export function mergeAiPatchRespectingUserEdits<T extends ProtectableTarget>(
  target: T,
  aiPatch: Partial<T> & Record<string, any>,
  options?: AiPatchMergeOptions
): AiPatchMergeResult<T> {
  const expandAliases = options?.expandFieldAliases !== false;
  const queuePending = options?.queuePendingSuggestions !== false;
  const updatedAt = options?.updatedAt ?? new Date().toISOString();
  const meta = readProtectionMeta(target);
  const nextRevision =
    options?.aiSourceRevision ??
    (typeof meta.aiSourceRevision === 'number' ? meta.aiSourceRevision + 1 : 1);

  const patchEntries = Object.entries(aiPatch || {}).filter(
    ([key, val]) => val !== undefined && !PROTECTION_BOOKKEEPING_KEYS.has(key)
  );
  const patchKeys = patchEntries.map(([k]) => k);

  // 1. Tombstone check
  const combinedDeletedIds = dedupeFields([
    ...(options?.userDeletedElementIds ?? []),
    ...(isTimelineItemTarget(target) ? target.metadata?.userDeletedElementIds ?? [] : []),
  ]);
  if (combinedDeletedIds.length > 0 && isElementDeletedByUser(target, combinedDeletedIds)) {
    return {
      result: target,
      appliedFields: [],
      skippedProtectedFields: patchKeys,
      queuedSuggestionFields: [],
      skippedWholeTarget: true,
      skipReason: 'deleted_by_user',
    };
  }

  // 2. Full user ownership check: never mutate user-owned elements/items
  if (meta.ownership === 'user') {
    return {
      result: target,
      appliedFields: [],
      skippedProtectedFields: patchKeys,
      queuedSuggestionFields: [],
      skippedWholeTarget: true,
      skipReason: 'ownership_user',
    };
  }

  // 3. Locked AI/hybrid element check: never overwrite fields; queue differing suggestions if enabled
  if (isTargetLocked(target)) {
    const queuedSuggestionFields: string[] = [];
    const nextPending: Record<string, PendingAiFieldSuggestion> = {
      ...(meta.pendingAiSuggestions || {}),
    };

    if (queuePending) {
      for (const [key, incomingVal] of patchEntries) {
        if (!deepEqual((target as Record<string, any>)[key], incomingVal)) {
          nextPending[key] = {
            value: cloneValue(incomingVal),
            aiSourceRevision: nextRevision,
            updatedAt,
            reason: options?.reason ?? 'element_locked',
          };
          queuedSuggestionFields.push(key);
        }
      }
    }

    const updatedTarget =
      queuedSuggestionFields.length > 0
        ? writeProtectionMeta(target, {
            ...meta,
            pendingAiSuggestions: nextPending,
          })
        : target;

    return {
      result: updatedTarget,
      appliedFields: [],
      skippedProtectedFields: patchKeys,
      queuedSuggestionFields,
      skippedWholeTarget: true,
      skipReason: 'locked',
    };
  }

  // 4. Property-level merge respecting userModifiedFields (including nested dot-paths)
  const modifiedFields = meta.userModifiedFields ?? [];
  const nextObj: Record<string, any> = { ...target };
  const nextPending: Record<string, PendingAiFieldSuggestion> = {
    ...(meta.pendingAiSuggestions || {}),
  };
  const appliedFields: string[] = [];
  const skippedProtectedFields: string[] = [];
  const queuedSuggestionFields: string[] = [];

  for (const [key, incomingVal] of patchEntries) {
    // Embedded MotionGraphicsDocument on TimelineItem: merge per-element instead of clobbering
    if (
      key === 'motionGraphics' &&
      isTimelineItemTarget(target) &&
      target.motionGraphics &&
      isPlainObject(incomingVal) &&
      Array.isArray(incomingVal.elements)
    ) {
      if (isFieldCoveredByModifiedList(modifiedFields, 'motionGraphics', target, expandAliases)) {
        skippedProtectedFields.push('motionGraphics');
        if (queuePending && !deepEqual(target.motionGraphics, incomingVal)) {
          nextPending.motionGraphics = {
            value: cloneValue(incomingVal),
            aiSourceRevision: nextRevision,
            updatedAt,
            reason: options?.reason,
          };
          queuedSuggestionFields.push('motionGraphics');
        }
        continue;
      }

      const mergedDoc = mergeAiMotionDocumentRespectingUserEdits(
        target.motionGraphics,
        incomingVal as MotionGraphicsDocument,
        {
          ...options,
          userDeletedElementIds: combinedDeletedIds,
        }
      );
      nextObj.motionGraphics = mergedDoc.document;
      if (mergedDoc.appliedElementIds.length > 0) {
        appliedFields.push('motionGraphics');
      }
      continue;
    }

    // Whole field protected directly (or via alias)
    if (isFieldCoveredByModifiedList(modifiedFields, key, target, expandAliases)) {
      skippedProtectedFields.push(key);
      if (queuePending && !deepEqual((target as Record<string, any>)[key], incomingVal)) {
        nextPending[key] = {
          value: cloneValue(incomingVal),
          aiSourceRevision: nextRevision,
          updatedAt,
          reason: options?.reason,
        };
        queuedSuggestionFields.push(key);
      }
      continue;
    }

    // Nested structured object with partial sub-field protection (e.g. textStyle.color, transform.x)
    if (
      NESTED_MERGEABLE_KEYS.has(key) &&
      isPlainObject(incomingVal) &&
      isPlainObject((target as Record<string, any>)[key]) &&
      hasAnyModifiedSubfield(modifiedFields, key, target, expandAliases)
    ) {
      const currentNested = (target as Record<string, any>)[key] as Record<string, any>;
      const mergedNested: Record<string, any> = { ...currentNested };

      for (const [subKey, subVal] of Object.entries(incomingVal)) {
        if (subVal === undefined) continue;
        const dotPath = `${key}.${subKey}`;
        if (isFieldCoveredByModifiedList(modifiedFields, dotPath, target, expandAliases)) {
          skippedProtectedFields.push(dotPath);
          if (queuePending && !deepEqual(currentNested[subKey], subVal)) {
            nextPending[dotPath] = {
              value: cloneValue(subVal),
              aiSourceRevision: nextRevision,
              updatedAt,
              reason: options?.reason,
            };
            queuedSuggestionFields.push(dotPath);
          }
        } else {
          mergedNested[subKey] = cloneValue(subVal);
          appliedFields.push(dotPath);
        }
      }

      nextObj[key] = mergedNested;
      continue;
    }

    // Unprotected field: apply cleanly
    nextObj[key] = cloneValue(incomingVal);
    appliedFields.push(key);
  }

  // Preserve non-protection metadata keys if aiPatch supplied TimelineItem.metadata
  if (isTimelineItemTarget(target) && isPlainObject(aiPatch?.metadata)) {
    const safeMetaPatch: Record<string, any> = {};
    for (const [mKey, mVal] of Object.entries(aiPatch.metadata)) {
      if (
        mVal === undefined ||
        mKey === 'ownership' ||
        mKey === 'userModifiedFields' ||
        mKey === 'pendingAiSuggestions' ||
        mKey === 'userDeletedElementIds'
      ) {
        continue;
      }
      safeMetaPatch[mKey] = cloneValue(mVal);
    }
    nextObj.metadata = {
      ...(target.metadata || {}),
      ...safeMetaPatch,
    };
  }

  const nextOwnership: EditOwnership =
    meta.ownership ?? (modifiedFields.length > 0 ? 'hybrid' : 'ai_draft');

  const finalTarget = writeProtectionMeta(nextObj as T, {
    ownership: nextOwnership,
    generationSessionId:
      meta.generationSessionId ??
      options?.generationSessionId ??
      (isPlainObject(aiPatch?.metadata) ? aiPatch.metadata.generationSessionId : undefined),
    aiSourceRevision:
      typeof meta.aiSourceRevision === 'number'
        ? Math.max(meta.aiSourceRevision, nextRevision)
        : nextRevision,
    userModifiedFields: modifiedFields,
    pendingAiSuggestions: nextPending,
  });

  return {
    result: finalTarget,
    appliedFields,
    skippedProtectedFields,
    queuedSuggestionFields,
    skippedWholeTarget: false,
  };
}

export function mergeAiMotionDocumentRespectingUserEdits(
  existingDoc: MotionGraphicsDocument,
  incomingDoc: MotionGraphicsDocument,
  options?: AiPatchMergeOptions
): MotionDocumentMergeResult {
  const deletedIds = dedupeFields([
    ...(existingDoc.metadata?.userDeletedElementIds ?? []),
    ...(options?.userDeletedElementIds ?? []),
  ]);
  const deletedSet = new Set(deletedIds);

  const existingById = new Map<string, MotionElement>();
  for (const el of existingDoc.elements || []) {
    existingById.set(el.id, el);
  }

  const mergedElements: MotionElement[] = [];
  const handledIds = new Set<string>();
  const appliedElementIds: string[] = [];
  const skippedDeletedElementIds: string[] = [];
  const protectedElementIds: string[] = [];
  let queuedSuggestionCount = 0;

  for (const incomingEl of incomingDoc.elements || []) {
    if (isElementDeletedByUser(incomingEl, deletedIds)) {
      skippedDeletedElementIds.push(incomingEl.id);
      continue;
    }

    const existingEl = existingById.get(incomingEl.id);
    handledIds.add(incomingEl.id);

    if (!existingEl) {
      const stampedIncoming: MotionElement = {
        ...cloneValue(incomingEl),
        ownership: incomingEl.ownership ?? 'ai_draft',
        generationSessionId:
          incomingEl.generationSessionId ??
          options?.generationSessionId ??
          existingDoc.metadata?.generationSessionId,
        aiSourceRevision: incomingEl.aiSourceRevision ?? options?.aiSourceRevision ?? 1,
      };
      mergedElements.push(stampedIncoming);
      appliedElementIds.push(incomingEl.id);
      continue;
    }

    const mergeRes = mergeAiPatchRespectingUserEdits(existingEl, incomingEl, {
      ...options,
      userDeletedElementIds: deletedIds,
    });
    mergedElements.push(mergeRes.result);

    if (mergeRes.appliedFields.length > 0) {
      appliedElementIds.push(incomingEl.id);
    }
    if (mergeRes.skippedProtectedFields.length > 0 || mergeRes.skippedWholeTarget) {
      protectedElementIds.push(incomingEl.id);
    }
    queuedSuggestionCount += mergeRes.queuedSuggestionFields.length;
  }

  // Preserve user-created elements or user-modified elements not present in incoming AI doc
  for (const existingEl of existingDoc.elements || []) {
    if (handledIds.has(existingEl.id) || deletedSet.has(existingEl.id)) continue;
    if (isElementUserProtected(existingEl)) {
      mergedElements.push(existingEl);
      protectedElementIds.push(existingEl.id);
    }
  }

  const nextRevision =
    options?.aiSourceRevision ??
    Math.max(
      existingDoc.metadata?.aiSourceRevision ?? 0,
      incomingDoc.metadata?.aiSourceRevision ?? 0
    ) + 1;

  const nextDoc: MotionGraphicsDocument = {
    ...incomingDoc,
    id: existingDoc.id || incomingDoc.id,
    elements: mergedElements,
    baseline: existingDoc.baseline ?? incomingDoc.baseline,
    metadata: {
      ...(existingDoc.metadata || {}),
      ...(incomingDoc.metadata || {}),
      generationSessionId:
        existingDoc.metadata?.generationSessionId ??
        options?.generationSessionId ??
        incomingDoc.metadata?.generationSessionId,
      aiSourceRevision: nextRevision,
      ...(deletedIds.length > 0 ? { userDeletedElementIds: deletedIds } : {}),
    },
  };

  return {
    document: nextDoc,
    appliedElementIds,
    skippedDeletedElementIds,
    protectedElementIds,
    queuedSuggestionCount,
  };
}

export function resolvePendingAiSuggestion<T extends ProtectableTarget>(
  target: T,
  field: string,
  decision: 'accept' | 'keep',
  options?: ResolvePendingSuggestionOptions
): T {
  const meta = readProtectionMeta(target);
  const pending = meta.pendingAiSuggestions;
  if (!pending || !Object.prototype.hasOwnProperty.call(pending, field)) {
    return target;
  }

  const suggestion = pending[field];
  const nextPending: Record<string, PendingAiFieldSuggestion> = { ...pending };
  delete nextPending[field];

  const expandAliases = options?.expandFieldAliases !== false;
  const existingModified = meta.userModifiedFields ?? [];

  if (decision === 'keep') {
    const nextModified = dedupeFields([...existingModified, field]);
    const nextOwnership: EditOwnership = meta.ownership === 'user' ? 'user' : 'hybrid';
    return writeProtectionMeta(target, {
      ...meta,
      ownership: nextOwnership,
      userModifiedFields: nextModified,
      pendingAiSuggestions: nextPending,
    });
  }

  // decision === 'accept'
  let nextObj: Record<string, any> = setNestedValueImmutable(
    target as Record<string, any>,
    field,
    suggestion.value
  );

  // Sync any already-present value-compatible shadowing aliases on the same target
  // (e.g. src/mediaUrl, textColor/color), excluding structural-only groups like animation/animations.
  if (expandAliases && !field.includes('.')) {
    const syncAliases = expandProtectedFieldAliases([field], target, false);
    for (const alias of syncAliases) {
      if (alias === field) continue;
      if (Object.prototype.hasOwnProperty.call(nextObj, alias) && nextObj[alias] !== undefined) {
        nextObj = {
          ...nextObj,
          [alias]: cloneValue(suggestion.value),
        };
      }
    }
  }

  let nextModified = existingModified;
  if (!options?.keepFieldProtected) {
    const removeSet = new Set(
      expandAliases ? expandProtectedFieldAliases([field], target) : [field]
    );
    nextModified = existingModified.filter((f) => !removeSet.has(f));
  }

  const nextOwnership: EditOwnership =
    meta.ownership === 'user'
      ? 'user'
      : nextModified.length > 0
      ? 'hybrid'
      : 'ai_draft';

  const nextRevision =
    typeof meta.aiSourceRevision === 'number'
      ? Math.max(meta.aiSourceRevision, suggestion.aiSourceRevision)
      : suggestion.aiSourceRevision;

  return writeProtectionMeta(nextObj as T, {
    ...meta,
    ownership: nextOwnership,
    aiSourceRevision: nextRevision,
    userModifiedFields: nextModified,
    pendingAiSuggestions: nextPending,
  });
}

export function resolveAllPendingAiSuggestions<T extends ProtectableTarget>(
  target: T,
  decision: 'accept' | 'keep',
  options?: ResolvePendingSuggestionOptions
): T {
  const pendingKeys = Object.keys(getPendingAiSuggestions(target));
  if (pendingKeys.length === 0) return target;
  let current = target;
  for (const key of pendingKeys) {
    current = resolvePendingAiSuggestion(current, key, decision, options);
  }
  return current;
}

export function diffModifiedFields<T extends ProtectableTarget>(
  previous: T,
  next: T,
  candidateFields?: readonly string[]
): string[] {
  const prevRec = previous as Record<string, any>;
  const nextRec = next as Record<string, any>;
  const keys = candidateFields
    ? dedupeFields(candidateFields)
    : dedupeFields([...Object.keys(prevRec || {}), ...Object.keys(nextRec || {})]);

  const modified: string[] = [];

  for (const key of keys) {
    if (PROTECTION_BOOKKEEPING_KEYS.has(key)) continue;
    const prevVal = prevRec[key];
    const nextVal = nextRec[key];
    if (deepEqual(prevVal, nextVal)) continue;

    if (NESTED_MERGEABLE_KEYS.has(key) && isPlainObject(prevVal) && isPlainObject(nextVal)) {
      const subKeys = dedupeFields([...Object.keys(prevVal), ...Object.keys(nextVal)]);
      for (const subKey of subKeys) {
        if (!deepEqual(prevVal[subKey], nextVal[subKey])) {
          modified.push(`${key}.${subKey}`);
        }
      }
    } else {
      modified.push(key);
    }
  }

  return dedupeFields(modified);
}

/**
 * Convenience lookup used by Accept-or-Keep UI to compare the user's current value
 * against a pending AI suggestion for any field or nested dot-path.
 */
export function getTargetFieldValue(target: ProtectableTarget, field: string): unknown {
  return getNestedValue(target as Record<string, any>, field);
}
