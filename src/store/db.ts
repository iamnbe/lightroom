import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { normalizeEditState, type EditState } from '../engine/adjustments'
import type { Preset } from '../engine/presets'

export interface PhotoRecord {
  id: string
  name: string
  width: number
  height: number
  createdAt: number
  updatedAt: number
  edits: EditState
  thumb: Blob
}

interface KilauDB extends DBSchema {
  photos: { key: string; value: PhotoRecord; indexes: { updatedAt: number } }
  originals: { key: string; value: Blob }
  presets: { key: string; value: Preset }
}

let dbp: Promise<IDBPDatabase<KilauDB>> | null = null

function db() {
  dbp ??= openDB<KilauDB>('kilau', 1, {
    upgrade(d) {
      const photos = d.createObjectStore('photos', { keyPath: 'id' })
      photos.createIndex('updatedAt', 'updatedAt')
      d.createObjectStore('originals')
      d.createObjectStore('presets', { keyPath: 'id' })
    },
  })
  return dbp
}

/** Ask the browser not to evict our data (Safari may otherwise clear it). */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted())) {
      await navigator.storage.persist?.()
    }
  } catch {
    /* not supported */
  }
}

export function newId() {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export async function listPhotos(): Promise<PhotoRecord[]> {
  const all = await (await db()).getAllFromIndex('photos', 'updatedAt')
  return all.reverse().map((p) => ({ ...p, edits: normalizeEditState(p.edits) }))
}

export async function getPhoto(id: string): Promise<PhotoRecord | undefined> {
  const p = await (await db()).get('photos', id)
  return p && { ...p, edits: normalizeEditState(p.edits) }
}

export async function getOriginal(id: string): Promise<Blob | undefined> {
  return (await db()).get('originals', id)
}

export async function addPhoto(rec: PhotoRecord, original: Blob) {
  const tx = (await db()).transaction(['photos', 'originals'], 'readwrite')
  await Promise.all([tx.objectStore('photos').put(rec), tx.objectStore('originals').put(original, rec.id), tx.done])
}

export async function updatePhoto(id: string, patch: Partial<Omit<PhotoRecord, 'id'>>) {
  const d = await db()
  const cur = await d.get('photos', id)
  if (!cur) return
  await d.put('photos', { ...cur, ...patch, updatedAt: Date.now() })
}

export async function deletePhoto(id: string) {
  const tx = (await db()).transaction(['photos', 'originals'], 'readwrite')
  await Promise.all([tx.objectStore('photos').delete(id), tx.objectStore('originals').delete(id), tx.done])
}

export async function listUserPresets(): Promise<Preset[]> {
  return (await db()).getAll('presets')
}

export async function saveUserPreset(p: Preset) {
  await (await db()).put('presets', p)
}

export async function deleteUserPreset(id: string) {
  await (await db()).delete('presets', id)
}
