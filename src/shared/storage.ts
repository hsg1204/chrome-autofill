import type { PendingScanSession, Preferences, Profile, SiteRule, StoredData } from './schema'

const LEGACY_STORAGE_KEY = 'autofill-data'
const PROFILES_KEY = 'autofill-profiles'
const SITE_RULES_KEY = 'autofill-site-rules'
const PREFERENCES_KEY = 'autofill-preferences'
const PENDING_SCAN_SESSION_KEY = 'autofill-pending-scan-session'

const defaultProfiles: Profile[] = [
  {
    id: 'default-profile',
    name: 'Default Profile',
    enabled: true,
    fields: {
      fullName: 'Alice Example',
      email: 'alice@example.com',
      phone: '13800138000',
      company: 'Example Inc',
      addressLine1: '123 Demo Street',
      addressLine2: '',
      city: 'Shanghai',
      state: 'Shanghai',
      postalCode: '200000',
      country: 'China'
    }
  }
]

const defaultSiteRules: SiteRule[] = []

const defaultPreferences: Preferences = {
  defaultProfileId: 'default-profile',
  enableShortcut: false,
  allowAutoFillOnMatchedSites: false
}

const defaultData: StoredData = {
  profiles: defaultProfiles,
  siteRules: defaultSiteRules,
  preferences: defaultPreferences,
  pendingScanSession: null
}

function getSyncStorageArea() {
  return chrome.storage.sync
}

function getLocalStorageArea() {
  return chrome.storage.local
}

async function migrateLegacyDataIfNeeded(): Promise<void> {
  const syncStorage = getSyncStorageArea()
  const localStorage = getLocalStorageArea()
  const current = await syncStorage.get([PROFILES_KEY, SITE_RULES_KEY, PREFERENCES_KEY])
  const hasNewKeys = current[PROFILES_KEY] !== undefined || current[SITE_RULES_KEY] !== undefined || current[PREFERENCES_KEY] !== undefined

  if (hasNewKeys) {
    return
  }

  const legacy = await syncStorage.get(LEGACY_STORAGE_KEY)
  const stored = legacy[LEGACY_STORAGE_KEY] as StoredData | undefined
  if (!stored) {
    return
  }

  await syncStorage.set({
    [PROFILES_KEY]: stored.profiles ?? defaultProfiles,
    [SITE_RULES_KEY]: stored.siteRules ?? defaultSiteRules,
    [PREFERENCES_KEY]: stored.preferences ?? defaultPreferences
  })

  if (stored.pendingScanSession) {
    await localStorage.set({ [PENDING_SCAN_SESSION_KEY]: stored.pendingScanSession })
  }

  await syncStorage.remove(LEGACY_STORAGE_KEY)
}

export async function getStoredData(): Promise<StoredData> {
  await migrateLegacyDataIfNeeded()

  const syncStorage = getSyncStorageArea()
  const localStorage = getLocalStorageArea()

  const [syncResult, localResult] = await Promise.all([
    syncStorage.get([PROFILES_KEY, SITE_RULES_KEY, PREFERENCES_KEY]),
    localStorage.get(PENDING_SCAN_SESSION_KEY)
  ])

  const profiles = (syncResult[PROFILES_KEY] as Profile[] | undefined) ?? structuredClone(defaultProfiles)
  const siteRules = (syncResult[SITE_RULES_KEY] as SiteRule[] | undefined) ?? []
  const preferences = (syncResult[PREFERENCES_KEY] as Preferences | undefined) ?? structuredClone(defaultPreferences)
  const pendingScanSession = (localResult[PENDING_SCAN_SESSION_KEY] as PendingScanSession | undefined) ?? null

  if (syncResult[PROFILES_KEY] === undefined && syncResult[SITE_RULES_KEY] === undefined && syncResult[PREFERENCES_KEY] === undefined && !pendingScanSession) {
    await saveStoredData(defaultData)
    return structuredClone(defaultData)
  }

  return {
    profiles,
    siteRules,
    preferences,
    pendingScanSession
  }
}

export async function saveStoredData(data: StoredData): Promise<void> {
  const syncStorage = getSyncStorageArea()
  const localStorage = getLocalStorageArea()

  await syncStorage.set({
    [PROFILES_KEY]: data.profiles,
    [SITE_RULES_KEY]: data.siteRules,
    [PREFERENCES_KEY]: data.preferences
  })

  if (data.pendingScanSession) {
    await localStorage.set({ [PENDING_SCAN_SESSION_KEY]: data.pendingScanSession })
  } else {
    await localStorage.remove(PENDING_SCAN_SESSION_KEY)
  }
}
