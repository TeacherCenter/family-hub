import { get, set, ref, getStateRef, getFamilyRef, isFirebaseEnabled, getFamilyId, getFirebaseProjectTag } from '../firebase.js';
import { getEmojiForCategory } from '../utils/constants.js';
import { appendAuditEvent } from '../utils/debugAudit.js';
import { normalizeDashboardSettings } from '../utils/dashboardCustomization.js';

let firebaseReady = false;
let syncStatus = 'idle';
let lastSyncTime = null;
let savePending = false;
let saveTimeout = null;
let lastSavedSnapshot = null;

const DEBOUNCE_MS = 2000;
const STORAGE_KEY_PREFIX = 'family-hub-backup';
const ID_ARRAY_KEYS = ['profiles', 'tasks', 'events', 'lists', 'notifications', 'recipes', 'chores', 'rewards', 'routines', 'bills'];
const GRANULAR_COLLECTION_KEYS = ['tasks', 'events', 'lists'];
const SECTION_COLLECTION_KEYS = ['groceries', 'budget', 'meals'];
const META_FIELDS = new Set(['_updatedAt', '_fieldUpdatedAt']);

function cloneJson(v) {
  return JSON.parse(JSON.stringify(v));
}

function toIsoDate(value) {
  if (!value) return new Date().toISOString();
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function buildSavableSnapshot(state) {
  const s = {
    ...state,
    currentDate: toIsoDate(state.currentDate),
    budgetViewMonth: toIsoDate(state.budgetViewMonth),
  };
  delete s.editingMealIdx;
  delete s.selectedRecipeId;
  delete s.syncConflicts;
  return cloneJson(s);
}

function getItemKey(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.id != null && item.id !== '') return String(item.id);
  return null;
}

function stripCompareMeta(item) {
  if (!item || typeof item !== 'object') return item;
  const { _updatedAt, _fieldUpdatedAt, ...rest } = item;
  return rest;
}

function getDataKeys(item) {
  if (!item || typeof item !== 'object') return [];
  return Object.keys(item).filter((key) => !META_FIELDS.has(key));
}

function normalizeFieldTimestampMap(fieldMap, fallbackTs = 0) {
  const out = {};
  if (fieldMap && typeof fieldMap === 'object') {
    for (const [key, ts] of Object.entries(fieldMap)) {
      const n = Number(ts);
      if (Number.isFinite(n) && n > 0) out[key] = n;
    }
  }

  if (fallbackTs > 0) {
    for (const key of Object.keys(out)) {
      if (!out[key]) out[key] = fallbackTs;
    }
  }

  return out;
}

function withNormalizedMeta(item) {
  if (!item || typeof item !== 'object') return item;
  const updatedAt = Number(item._updatedAt) || 0;
  const fieldUpdatedAt = normalizeFieldTimestampMap(item._fieldUpdatedAt, updatedAt);

  // Ensure every data field has a timestamp so field-level merges are deterministic.
  for (const key of getDataKeys(item)) {
    if (!fieldUpdatedAt[key]) fieldUpdatedAt[key] = updatedAt;
  }

  return {
    ...item,
    _updatedAt: updatedAt,
    _fieldUpdatedAt: fieldUpdatedAt,
  };
}

function buildFieldTimestampMap(prev, next, nowTs) {
  const previous = prev && typeof prev === 'object' ? prev : {};
  const current = next && typeof next === 'object' ? next : {};
  const existing = normalizeFieldTimestampMap(previous._fieldUpdatedAt, Number(previous._updatedAt) || 0);
  const keys = new Set([...getDataKeys(previous), ...getDataKeys(current)]);

  for (const key of keys) {
    const prevVal = previous[key];
    const nextVal = current[key];
    const changed = JSON.stringify(prevVal) !== JSON.stringify(nextVal);
    if (changed) {
      existing[key] = nowTs;
    } else if (!existing[key]) {
      existing[key] = Number(previous._updatedAt) || nowTs;
    }
  }

  return existing;
}

function getItemLatestTimestamp(item) {
  const updatedAt = Number(item?._updatedAt) || 0;
  const fieldTimes = Object.values(item?._fieldUpdatedAt || {}).map(v => Number(v) || 0);
  return Math.max(updatedAt, ...fieldTimes, 0);
}

function cloneValue(value) {
  if (value && typeof value === 'object') return cloneJson(value);
  return value;
}

function valuesEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function createConflictRecord(collectionKey, itemId, field, remoteItem, localItem, winner, previousItem) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    signature: [collectionKey, itemId, field, Number(localItem?._fieldUpdatedAt?.[field]) || 0, Number(remoteItem?._fieldUpdatedAt?.[field]) || 0].join('|'),
    collection: collectionKey,
    itemId: String(itemId),
    field,
    winner,
    localValue: cloneValue(localItem?.[field]),
    remoteValue: cloneValue(remoteItem?.[field]),
    previousValue: cloneValue(previousItem?.[field]),
    detectedAt: new Date().toISOString(),
    read: false,
  };
}

function detectFieldConflicts(collectionKey, itemId, remoteItem, localItem, previousItem) {
  if (!previousItem || typeof previousItem !== 'object') return [];

  const remote = withNormalizedMeta(remoteItem) || {};
  const local = withNormalizedMeta(localItem) || {};
  const prev = withNormalizedMeta(previousItem) || {};
  const keys = new Set([...getDataKeys(remote), ...getDataKeys(local)]);
  const conflicts = [];

  for (const key of keys) {
    const localVal = local[key];
    const remoteVal = remote[key];
    const prevVal = prev[key];
    const localChanged = !valuesEqual(localVal, prevVal);
    const remoteChanged = !valuesEqual(remoteVal, prevVal);
    if (!localChanged || !remoteChanged) continue;
    if (valuesEqual(localVal, remoteVal)) continue;

    const localTs = Number(local._fieldUpdatedAt?.[key]) || Number(local._updatedAt) || 0;
    const remoteTs = Number(remote._fieldUpdatedAt?.[key]) || Number(remote._updatedAt) || 0;
    const winner = localTs >= remoteTs ? 'local' : 'remote';
    conflicts.push(createConflictRecord(collectionKey, itemId, key, remote, local, winner, prev));
  }

  return conflicts;
}

function mergeItemsByField(remoteItem, localItem) {
  const remote = withNormalizedMeta(remoteItem) || {};
  const local = withNormalizedMeta(localItem) || {};
  const merged = {};
  const mergedFieldTs = {};
  const keys = new Set([...getDataKeys(remote), ...getDataKeys(local)]);

  for (const key of keys) {
    const localTs = Number(local._fieldUpdatedAt?.[key]) || Number(local._updatedAt) || 0;
    const remoteTs = Number(remote._fieldUpdatedAt?.[key]) || Number(remote._updatedAt) || 0;
    const useLocal = localTs >= remoteTs;

    if (useLocal) {
      if (local[key] !== undefined) merged[key] = cloneValue(local[key]);
      mergedFieldTs[key] = localTs;
    } else {
      if (remote[key] !== undefined) merged[key] = cloneValue(remote[key]);
      mergedFieldTs[key] = remoteTs;
    }
  }

  merged._fieldUpdatedAt = mergedFieldTs;
  merged._updatedAt = Math.max(Number(local._updatedAt) || 0, Number(remote._updatedAt) || 0, ...Object.values(mergedFieldTs), 0);
  return merged;
}

function stampArrayAndDetectChanges(localArr, previousArr, nowTs) {
  const prevById = new Map((Array.isArray(previousArr) ? previousArr : [])
    .map(item => [getItemKey(item), item])
    .filter(([k]) => k));

  const changedIds = new Set();
  const deletedIds = new Map();
  const stamped = (Array.isArray(localArr) ? localArr : []).map((item) => {
    const id = getItemKey(item);
    if (!id) return item;

    const prev = prevById.get(id);
    const changed = !prev ||
      JSON.stringify(stripCompareMeta(item)) !== JSON.stringify(stripCompareMeta(prev));

    if (!prev || changed) {
      changedIds.add(id);
      return {
        ...item,
        _updatedAt: nowTs,
        _fieldUpdatedAt: buildFieldTimestampMap(prev, item, nowTs),
      };
    }

    const mergedTs = Number(item._updatedAt) || Number(prev._updatedAt) || nowTs;
    return {
      ...item,
      _updatedAt: mergedTs,
      _fieldUpdatedAt: buildFieldTimestampMap(prev, item, mergedTs),
    };
  });

  const localIdSet = new Set(stamped.map(getItemKey).filter(Boolean));
  for (const [prevId] of prevById.entries()) {
    if (!localIdSet.has(prevId)) {
      deletedIds.set(prevId, nowTs);
    }
  }

  return { stamped, changedIds, deletedIds };
}

function stampLocalSnapshot(localSnapshot, previousSnapshot) {
  const nowTs = Date.now();
  const stamped = cloneJson(localSnapshot);
  const changes = {};

  for (const key of ID_ARRAY_KEYS) {
    const result = stampArrayAndDetectChanges(stamped[key], previousSnapshot?.[key], nowTs);
    stamped[key] = result.stamped;
    changes[key] = { changedIds: result.changedIds, deletedIds: result.deletedIds };
  }

  return { stamped, changes };
}

function mergeIdArray(collectionKey, remoteArr, localArr, changeSet, previousArr) {
  const remote = Array.isArray(remoteArr) ? remoteArr : [];
  const local = Array.isArray(localArr) ? localArr : [];
  const previous = Array.isArray(previousArr) ? previousArr : [];

  const mergedMap = new Map();
  const previousById = new Map(previous.map(item => [getItemKey(item), item]).filter(([id]) => id));
  const conflicts = [];
  for (const item of remote) {
    const id = getItemKey(item);
    if (!id) continue;
    mergedMap.set(id, withNormalizedMeta(item));
  }

  for (const item of local) {
    const id = getItemKey(item);
    if (!id) continue;

    const remoteItem = mergedMap.get(id);
    if (!remoteItem) {
      mergedMap.set(id, withNormalizedMeta(item));
      continue;
    }

    if (changeSet?.changedIds?.has(id)) {
      conflicts.push(...detectFieldConflicts(
        collectionKey,
        id,
        remoteItem,
        item,
        previousById.get(id),
      ));
    }

    mergedMap.set(id, mergeItemsByField(remoteItem, item));
  }

  if (changeSet?.deletedIds?.size) {
    for (const [deletedId, deletedAt] of changeSet.deletedIds.entries()) {
      const remoteItem = mergedMap.get(deletedId);
      if (!remoteItem) continue;
      const remoteTs = getItemLatestTimestamp(remoteItem);
      if (deletedAt >= remoteTs) mergedMap.delete(deletedId);
    }
  }

  const indexById = new Map(
    local.map((item, idx) => [getItemKey(item), idx]).filter(([id]) => id)
  );

  const mergedItems = Array.from(mergedMap.values()).sort((a, b) => {
    const ai = indexById.has(getItemKey(a)) ? indexById.get(getItemKey(a)) : Number.MAX_SAFE_INTEGER;
    const bi = indexById.has(getItemKey(b)) ? indexById.get(getItemKey(b)) : Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return (Number(a?._updatedAt) || 0) - (Number(b?._updatedAt) || 0);
  });

  return { mergedItems, conflicts };
}

function mergeSnapshots(remoteSnapshot, stampedLocal, changes, previousSnapshot) {
  const remote = remoteSnapshot && typeof remoteSnapshot === 'object' ? cloneJson(remoteSnapshot) : {};
  const merged = { ...remote, ...stampedLocal };
  const conflicts = [];

  for (const key of ID_ARRAY_KEYS) {
    const result = mergeIdArray(key, remote[key], stampedLocal[key], changes[key], previousSnapshot?.[key]);
    merged[key] = result.mergedItems;
    conflicts.push(...result.conflicts);
  }

  // For non-id collections, keep local only if the user changed them on this device.
  const nonIdKeys = ['meals', 'groceries', 'budget', 'dashboardNavOrder', 'dashboardIconLibrary', 'dashboardIconMap'];
  for (const key of nonIdKeys) {
    const localChanged = JSON.stringify(stampedLocal[key]) !== JSON.stringify(previousSnapshot?.[key]);
    merged[key] = localChanged ? stampedLocal[key] : (remote[key] ?? stampedLocal[key]);
  }

  return { merged, conflicts };
}

function mergeConflictLists(existing, incoming) {
  const current = Array.isArray(existing) ? existing : [];
  const next = Array.isArray(incoming) ? incoming : [];
  const bySignature = new Map(current.map(conflict => [conflict.signature, conflict]));

  for (const conflict of next) {
    const found = bySignature.get(conflict.signature);
    if (!found) {
      bySignature.set(conflict.signature, conflict);
    } else {
      bySignature.set(conflict.signature, {
        ...found,
        winner: conflict.winner,
        localValue: conflict.localValue,
        remoteValue: conflict.remoteValue,
        previousValue: conflict.previousValue,
        detectedAt: conflict.detectedAt,
        read: false,
      });
    }
  }

  return Array.from(bySignature.values())
    .sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime())
    .slice(0, 100);
}

function stripGranularCollections(snapshot) {
  const core = cloneJson(snapshot || {});
  for (const key of GRANULAR_COLLECTION_KEYS) delete core[key];
  for (const key of SECTION_COLLECTION_KEYS) delete core[key];
  return core;
}

function toArrayFromCollection(raw) {
  if (!raw || typeof raw !== 'object') return [];
  return Object.values(raw);
}

async function writeGranularCollections(familyRef, mergedSnapshot, changes) {
  if (!familyRef) return;

  for (const key of GRANULAR_COLLECTION_KEYS) {
    const collectionRef = ref(familyRef, `collections/${key}`);
    const arr = Array.isArray(mergedSnapshot[key]) ? mergedSnapshot[key] : [];
    const mergedIds = new Set(arr.map(getItemKey).filter(Boolean));

    for (const item of arr) {
      const id = getItemKey(item);
      if (!id) continue;
      await set(ref(collectionRef, id), item);
    }

    const deleted = changes?.[key]?.deletedIds;
    if (deleted && deleted.size) {
      for (const [deletedId] of deleted.entries()) {
        if (!mergedIds.has(deletedId)) {
          await set(ref(collectionRef, deletedId), null);
        }
      }
    }
  }

  for (const key of SECTION_COLLECTION_KEYS) {
    const sectionRef = ref(familyRef, `collections/${key}`);
    await set(sectionRef, mergedSnapshot[key] ?? null);
  }
}

function getStorageKey() {
  const familyId = getFamilyId() || 'local';
  const projectTag = getFirebaseProjectTag();
  return `${STORAGE_KEY_PREFIX}-${projectTag}-${familyId}`;
}

function getFallbackBackupKey(preferredKey) {
  if (typeof localStorage === 'undefined') return null;

  if (preferredKey && localStorage.getItem(preferredKey)) return preferredKey;

  // Backward compatibility with old storage format: family-hub-backup-<familyId>
  const familyId = getFamilyId() || 'local';
  const legacyKey = `${STORAGE_KEY_PREFIX}-${familyId}`;
  if (localStorage.getItem(legacyKey)) return legacyKey;

  const keys = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.startsWith(`${STORAGE_KEY_PREFIX}-`)) keys.push(key);
  }

  if (!keys.length) return null;
  return keys[0];
}

function loadBackupSnapshot(preferredKey = getStorageKey()) {
  const key = getFallbackBackupKey(preferredKey);
  if (!key) return null;

  const raw = localStorage.getItem(key);
  if (!raw) return null;

  try {
    return { key, snapshot: JSON.parse(raw) };
  } catch (err) {
    console.warn('localStorage backup parse failed:', err.message);
    return null;
  }
}

export function getFirebaseReady() {
  return firebaseReady;
}

export function getSyncStatus() {
  return syncStatus;
}

export function getLastSyncTime() {
  return lastSyncTime;
}

export function saveToLocalStorage(state) {
  try {
    localStorage.setItem(getStorageKey(), JSON.stringify(buildSavableSnapshot(state)));
  } catch (e) {
    console.warn('localStorage save failed:', e.message);
  }
}

export function saveState(state) {
  if (!firebaseReady) return;

  saveToLocalStorage(state);

  if (!isFirebaseEnabled()) return;

  const stateRef = getStateRef();
  const familyRef = getFamilyRef();
  if (!stateRef) return;
  if (!familyRef) return;

  savePending = true;
  clearTimeout(saveTimeout);

  saveTimeout = setTimeout(async () => {
    if (!savePending) return;
    savePending = false;

    try {
      syncStatus = 'syncing';
      const localSnapshot = buildSavableSnapshot(state);
      const { stamped, changes } = stampLocalSnapshot(localSnapshot, lastSavedSnapshot);

      const [stateSnapshot, tasksSnapshot, eventsSnapshot, listsSnapshot, groceriesSnapshot, budgetSnapshot, mealsSnapshot] = await Promise.all([
        get(stateRef),
        get(ref(familyRef, 'collections/tasks')),
        get(ref(familyRef, 'collections/events')),
        get(ref(familyRef, 'collections/lists')),
        get(ref(familyRef, 'collections/groceries')),
        get(ref(familyRef, 'collections/budget')),
        get(ref(familyRef, 'collections/meals')),
      ]);

      const remoteState = stateSnapshot.exists() ? stateSnapshot.val() : {};
      const remoteSnapshot = {
        ...remoteState,
        tasks: tasksSnapshot.exists() ? toArrayFromCollection(tasksSnapshot.val()) : remoteState.tasks,
        events: eventsSnapshot.exists() ? toArrayFromCollection(eventsSnapshot.val()) : remoteState.events,
        lists: listsSnapshot.exists() ? toArrayFromCollection(listsSnapshot.val()) : remoteState.lists,
        groceries: groceriesSnapshot.exists() ? groceriesSnapshot.val() : remoteState.groceries,
        budget: budgetSnapshot.exists() ? budgetSnapshot.val() : remoteState.budget,
        meals: mealsSnapshot.exists() ? mealsSnapshot.val() : remoteState.meals,
      };

      const mergeResult = mergeSnapshots(remoteSnapshot, stamped, changes, lastSavedSnapshot);
      const mergedSnapshot = mergeResult.merged;

      await writeGranularCollections(familyRef, mergedSnapshot, changes);
      await set(stateRef, stripGranularCollections(mergedSnapshot));
      lastSavedSnapshot = cloneJson(mergedSnapshot);
      if (mergeResult.conflicts.length) {
        appendAuditEvent('sync.conflicts-detected', {
          count: mergeResult.conflicts.length,
          conflicts: mergeResult.conflicts.slice(0, 8).map((conflict) => ({
            collection: conflict.collection,
            itemId: conflict.itemId,
            field: conflict.field,
            winner: conflict.winner,
          })),
        });
      }
      state.syncConflicts = mergeConflictLists(state.syncConflicts, mergeResult.conflicts);
      syncStatus = 'idle';
      lastSyncTime = new Date();
    } catch (err) {
      console.error('Firebase sync failed:', err.message);
      syncStatus = 'error';
    }
  }, DEBOUNCE_MS);
}

export async function loadState(state) {
  if (!isFirebaseEnabled()) {
    firebaseReady = true;
    try {
      const backup = loadBackupSnapshot(getStorageKey());
      if (backup?.snapshot) {
        applyStateSnapshot(state, backup.snapshot);
        lastSavedSnapshot = buildSavableSnapshot(state);
      }
    } catch (storageErr) {
      console.error('localStorage load failed:', storageErr.message);
    }
    return;
  }

  const stateRef = getStateRef();
  const familyRef = getFamilyRef();
  if (!stateRef) {
    firebaseReady = true;
    return;
  }
  if (!familyRef) {
    firebaseReady = true;
    return;
  }

  try {
    const [stateSnapshot, tasksSnapshot, eventsSnapshot, listsSnapshot, groceriesSnapshot, budgetSnapshot, mealsSnapshot] = await Promise.all([
      get(stateRef),
      get(ref(familyRef, 'collections/tasks')),
      get(ref(familyRef, 'collections/events')),
      get(ref(familyRef, 'collections/lists')),
      get(ref(familyRef, 'collections/groceries')),
      get(ref(familyRef, 'collections/budget')),
      get(ref(familyRef, 'collections/meals')),
    ]);

    if (!stateSnapshot.exists() && !tasksSnapshot.exists() && !eventsSnapshot.exists() && !listsSnapshot.exists() && !groceriesSnapshot.exists() && !budgetSnapshot.exists() && !mealsSnapshot.exists()) {
      const backup = loadBackupSnapshot(getStorageKey());
      if (backup?.snapshot && !savePending) {
        applyStateSnapshot(state, backup.snapshot);
        lastSavedSnapshot = buildSavableSnapshot(state);
      }
      firebaseReady = true;
      return;
    }
    const saved = stateSnapshot.exists() ? stateSnapshot.val() : {};
    const savedWithCollections = {
      ...saved,
      tasks: tasksSnapshot.exists() ? toArrayFromCollection(tasksSnapshot.val()) : saved.tasks,
      events: eventsSnapshot.exists() ? toArrayFromCollection(eventsSnapshot.val()) : saved.events,
      lists: listsSnapshot.exists() ? toArrayFromCollection(listsSnapshot.val()) : saved.lists,
      groceries: groceriesSnapshot.exists() ? groceriesSnapshot.val() : saved.groceries,
      budget: budgetSnapshot.exists() ? budgetSnapshot.val() : saved.budget,
      meals: mealsSnapshot.exists() ? mealsSnapshot.val() : saved.meals,
    };
    // Don't overwrite unsaved changes - if there's a pending save, keep current state
    if (!savePending) {
      applyStateSnapshot(state, savedWithCollections);
    }
    lastSavedSnapshot = buildSavableSnapshot(state);
    saveToLocalStorage(state);
    lastSyncTime = new Date();
    firebaseReady = true;
  } catch (err) {
    console.error('Firebase load failed:', err.message);
    try {
      const backup = loadBackupSnapshot(getStorageKey());
      if (backup?.snapshot) {
        applyStateSnapshot(state, backup.snapshot);
        lastSavedSnapshot = buildSavableSnapshot(state);
        console.log('Recovered state from localStorage');
      }
    } catch (storageErr) {
      console.error('localStorage recovery failed:', storageErr.message);
    }
    firebaseReady = true;
  }
}

export function applyStateSnapshot(state, saved) {
  Object.assign(state, saved);
  state.currentDate = saved.currentDate ? new Date(saved.currentDate) : new Date();
  state.budgetViewMonth = saved.budgetViewMonth ? new Date(saved.budgetViewMonth) : new Date();
  state.editingMealIdx = null;
  state.selectedRecipeId = null;
  state.syncConflicts = Array.isArray(state.syncConflicts) ? state.syncConflicts : [];
  normalizeDashboardSettings(state);

  // Convert objects to arrays while preserving numeric key order
  // Handles Firebase's obj storage: {0: item, 1: item, 2: item}
  const toArr = v => {
    if (Array.isArray(v)) return v;
    if (!v || typeof v !== 'object') return [];
    // Sort numeric keys to preserve intended array order
    return Object.keys(v)
      .filter(k => !isNaN(k))
      .sort((a, b) => Number(a) - Number(b))
      .map(k => v[k]);
  };

  state.profiles = toArr(state.profiles).map(p => ({
    type: 'adult',
    points: 0,
    ...p,
    id: Number.isFinite(Number(p.id)) ? Number(p.id) : state.nextProfileId++,
  }));

  state.tasks = toArr(state.tasks).map(t => {
    const rawPersonId = t.personId === '' || t.personId == null ? null : Number(t.personId);
    const normalizedPersonId = Number.isFinite(rawPersonId) ? rawPersonId : null;
    const matchedProfile =
      state.profiles.find(p => p.id === normalizedPersonId) ||
      state.profiles.find(p => p.name === t.person);

    return {
      ...t,
      personId: matchedProfile?.id ?? normalizedPersonId,
      person: matchedProfile?.name ?? t.person ?? 'Family',
    };
  });

  state.events = toArr(state.events).map(e => ({
    ...e,
    category: e.category || 'other',
    emoji: e.emoji || getEmojiForCategory(e.category || 'other'),
    personId: e.personId || null
  }));
  state.groceries = toArr(state.groceries).map(c => ({ ...c, items: toArr(c.items) }));
  state.lists = toArr(state.lists).map(l => ({ ...l, items: toArr(l.items) }));
  state.notifications = toArr(state.notifications);
  state.recipes = toArr(state.recipes).map(r => ({ ...r, ingredients: toArr(r.ingredients) }));
  state.chores = toArr(state.chores).map(c => ({ ...c, days: toArr(c.days), completedDates: toArr(c.completedDates) }));

  state.chores = state.chores.map(c => {
    const rawAssignedToId = c.assignedToId === '' || c.assignedToId == null ? null : Number(c.assignedToId);
    const normalizedAssignedToId = Number.isFinite(rawAssignedToId) ? rawAssignedToId : null;
    const matchedProfile =
      state.profiles.find(p => p.id === normalizedAssignedToId) ||
      state.profiles.find(p => p.name === c.assignedTo);

    return {
      ...c,
      assignedToId: matchedProfile?.id ?? normalizedAssignedToId,
      assignedTo: matchedProfile?.name ?? c.assignedTo ?? 'Unassigned',
    };
  });
  state.rewards = toArr(state.rewards);
  state.routines = toArr(state.routines).map(r => ({ ...r, days: toArr(r.days), completedDates: toArr(r.completedDates) }));

  state.routines = state.routines.map(r => {
    const rawAssignedToId = r.assignedToId === '' || r.assignedToId == null ? null : Number(r.assignedToId);
    const normalizedAssignedToId = Number.isFinite(rawAssignedToId) ? rawAssignedToId : null;
    const matchedProfile =
      state.profiles.find(p => p.id === normalizedAssignedToId) ||
      state.profiles.find(p => p.name === r.assignedTo);

    return {
      ...r,
      assignedToId: matchedProfile?.id ?? normalizedAssignedToId,
      assignedTo: matchedProfile?.name ?? r.assignedTo ?? 'Everyone',
    };
  });
  state.bills = toArr(state.bills);

  const mealsArr = toArr(state.meals);
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  if (mealsArr.length > 0) {
    // Preserve day order; restore missing days
    const mealsByDay = {};
    mealsArr.forEach(m => { if (m && m.day) mealsByDay[m.day] = m; });
    state.meals = DAYS.map(day => mealsByDay[day] || { day, meal: '' });
  } else {
    state.meals = DAYS.map(day => ({ day, meal: '' }));
  }

  if (!state.budget || typeof state.budget !== 'object') {
    state.budget = { periodAmount: 0, periodType: 'monthly', categories: [], transactions: [] };
  } else {
    // Backward compatibility: migrate budget.monthly → budget.periodAmount
    const periodAmount = typeof state.budget.periodAmount === 'number' ? state.budget.periodAmount :
                        (typeof state.budget.monthly === 'number' ? state.budget.monthly : 0);
    state.budget.periodAmount = periodAmount;
    state.budget.periodType = state.budget.periodType || 'monthly';
    state.budget.categories = toArr(state.budget.categories).map((c, i) => ({
      ...c,
      id: c.id || (state.nextCategoryId++ , state.nextCategoryId - 1)
    }));
    state.budget.transactions = toArr(state.budget.transactions).map((t, i) => ({
      ...t,
      id: t.id || (state.nextTransactionId++ , state.nextTransactionId - 1)
    }));
  }

}

export function resolveSyncConflict(state, conflictId, source = 'local') {
  const conflicts = Array.isArray(state.syncConflicts) ? state.syncConflicts : [];
  const conflict = conflicts.find((entry) => entry.id === conflictId);
  if (!conflict) return { ok: false, reason: 'not-found' };

  const targetCollection = state[conflict.collection];
  if (!Array.isArray(targetCollection)) return { ok: false, reason: 'collection-missing' };

  const targetItem = targetCollection.find((item) => String(getItemKey(item)) === String(conflict.itemId));
  if (!targetItem) return { ok: false, reason: 'item-missing' };

  const useRemote = source === 'remote';
  targetItem[conflict.field] = cloneValue(useRemote ? conflict.remoteValue : conflict.localValue);

  const nowTs = Date.now();
  const fieldMap = normalizeFieldTimestampMap(targetItem._fieldUpdatedAt, Number(targetItem._updatedAt) || nowTs);
  fieldMap[conflict.field] = nowTs;
  targetItem._fieldUpdatedAt = fieldMap;
  targetItem._updatedAt = Math.max(Number(targetItem._updatedAt) || 0, nowTs);

  state.syncConflicts = conflicts.filter((entry) => entry.id !== conflictId);
  appendAuditEvent('sync.conflict-resolved', {
    conflictId,
    collection: conflict.collection,
    itemId: conflict.itemId,
    field: conflict.field,
    source: useRemote ? 'remote' : 'local',
  });
  state.notifications.unshift({
    id: state.nextNotifId++,
    title: 'Conflict resolved',
    body: `Updated ${conflict.collection} field "${conflict.field}" using ${useRemote ? 'device sync value' : 'this device value'}.`,
    read: false,
    time: new Date().toISOString(),
    source: 'sync-conflict',
  });

  return { ok: true };
}

export function dismissSyncConflict(state, conflictId) {
  const conflicts = Array.isArray(state.syncConflicts) ? state.syncConflicts : [];
  const exists = conflicts.some((entry) => entry.id === conflictId);
  if (!exists) return { ok: false, reason: 'not-found' };
  appendAuditEvent('sync.conflict-dismissed', { conflictId });
  state.syncConflicts = conflicts.filter((entry) => entry.id !== conflictId);
  return { ok: true };
}
