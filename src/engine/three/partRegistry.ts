import * as THREE from 'three';

export interface ObjectPartInfo {
  key: string;
  label: string;
  defaultColor: string;
}

const partListByObjectId = new Map<string, ObjectPartInfo[]>();
const liveGroupByObjectId = new Map<string, THREE.Group>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((cb) => cb());
}

export function subscribePartRegistry(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function registerObjectParts(
  objectId: string,
  parts: ObjectPartInfo[],
  rootGroup: THREE.Group
): void {
  partListByObjectId.set(objectId, parts);
  liveGroupByObjectId.set(objectId, rootGroup);
  notify();
}

export function unregisterObjectParts(objectId: string): void {
  const had = partListByObjectId.delete(objectId);
  liveGroupByObjectId.delete(objectId);
  if (had) notify();
}

export function getObjectParts(objectId: string): ObjectPartInfo[] {
  return partListByObjectId.get(objectId) ?? [];
}

export function getLiveObjectGroup(objectId: string): THREE.Group | undefined {
  return liveGroupByObjectId.get(objectId);
}
