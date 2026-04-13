export type FillableValue = string | boolean

export type FieldType = 'text' | 'select' | 'radio' | 'checkbox'
export type MatchBy = 'value' | 'text' | 'label'
export type FillStatus = '已填充' | '已跳过' | '出错'

export interface Profile {
  id: string
  name: string
  enabled: boolean
  fields: Record<string, FillableValue>
}

export interface FieldMapping {
  fieldKey: string
  selector: string
  type: FieldType
  matchBy?: MatchBy
}

export interface SiteRule {
  id: string
  name: string
  enabled: boolean
  hostPatterns: string[]
  pathPattern?: string
  profileId?: string
  fieldMappings: FieldMapping[]
  variantType?: 'query' | 'tab' | 'title'
  variantValue?: string
  variantLabel?: string
}

export interface Preferences {
  defaultProfileId: string | null
  enableShortcut: boolean
  allowAutoFillOnMatchedSites: boolean
}

export interface DetectedField {
  selector: string
  type: FieldType
  label: string
  metadata: string
  suggestedFieldKey: string
  isMapped: boolean
}

export interface RuleDraft {
  name: string
  hostPatterns: string[]
  pathPattern?: string
  profileId?: string
  fieldMappings: FieldMapping[]
  variantType?: 'query' | 'tab' | 'title'
  variantValue?: string
  variantLabel?: string
}

export interface PendingScanField {
  label: string
  fieldKey: string
  selector: string
  type: FieldType
  valueType: 'string' | 'boolean'
  currentValue: string | boolean
  missingValue: boolean
}

export interface PendingScanSession {
  profileId: string
  url: string
  draft: RuleDraft
  fields: PendingScanField[]
}

export interface StoredData {
  profiles: Profile[]
  siteRules: SiteRule[]
  preferences: Preferences
  pendingScanSession?: PendingScanSession | null
}

export interface FillResultItem {
  fieldKey: string
  target: string
  status: FillStatus
  reason: string
}

export interface FillResult {
  profileId: string
  profileName: string
  url: string
  items: FillResultItem[]
}

export interface FillRequest {
  profileId: string
}

export interface ExecuteFillResponse {
  ok: boolean
  result?: FillResult
  error?: string
}

export interface ScanPageResult {
  url: string
  fields: DetectedField[]
  draft: RuleDraft
}

export interface ExecuteScanResponse {
  ok: boolean
  result?: ScanPageResult
  error?: string
}
