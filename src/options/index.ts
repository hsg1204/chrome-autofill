import type { FieldMapping, FillableValue, PendingScanField, PendingScanSession, Profile, SiteRule, StoredData } from '../shared/schema'
import { getStoredData, saveStoredData } from '../shared/storage'

const standardFields = [
  { key: 'fullName', label: '姓名' },
  { key: 'email', label: '邮箱' },
  { key: 'phone', label: '手机号' },
  { key: 'company', label: '公司' },
  { key: 'addressLine1', label: '地址 1' },
  { key: 'addressLine2', label: '地址 2' },
  { key: 'city', label: '城市' },
  { key: 'state', label: '省 / 州' },
  { key: 'postalCode', label: '邮编' },
  { key: 'country', label: '国家' }
] as const

const fieldTypeOptions = ['text', 'select', 'radio', 'checkbox'] as const

const profileList = document.querySelector<HTMLDivElement>('#profileList')
const ruleList = document.querySelector<HTMLDivElement>('#ruleList')
const profileEditor = document.querySelector<HTMLDivElement>('#profileEditor')
const ruleEditor = document.querySelector<HTMLDivElement>('#ruleEditor')
const profileNameInput = document.querySelector<HTMLInputElement>('#profileName')
const profileEnabledInput = document.querySelector<HTMLInputElement>('#profileEnabled')
const customFieldsList = document.querySelector<HTMLDivElement>('#customFieldsList')
const ruleNameInput = document.querySelector<HTMLInputElement>('#ruleName')
const ruleEnabledInput = document.querySelector<HTMLInputElement>('#ruleEnabled')
const ruleProfileSelect = document.querySelector<HTMLSelectElement>('#ruleProfileId')
const ruleHostPatternsInput = document.querySelector<HTMLTextAreaElement>('#ruleHostPatterns')
const rulePathPatternInput = document.querySelector<HTMLInputElement>('#rulePathPattern')
const mappingsList = document.querySelector<HTMLDivElement>('#mappingsList')
const defaultProfileSelect = document.querySelector<HTMLSelectElement>('#defaultProfileSelect')
const enableShortcutSelect = document.querySelector<HTMLSelectElement>('#enableShortcut')
const allowAutoFillSelect = document.querySelector<HTMLSelectElement>('#allowAutoFillOnMatchedSites')
const jsonEditor = document.querySelector<HTMLTextAreaElement>('#jsonEditor')
const fieldKeyOptions = document.querySelector<HTMLDataListElement>('#fieldKeyOptions')
const draftHint = document.querySelector<HTMLParagraphElement>('#draftHint')
const pendingScanSection = document.querySelector<HTMLDivElement>('#pendingScanSection')
const pendingScanSummary = document.querySelector<HTMLParagraphElement>('#pendingScanSummary')
const pendingScanList = document.querySelector<HTMLDivElement>('#pendingScanList')
const showMissingOnlyInput = document.querySelector<HTMLInputElement>('#showMissingOnly')
const status = document.querySelector<HTMLDivElement>('#status')
const saveButton = document.querySelector<HTMLButtonElement>('#saveButton')
const saveButtonBottom = document.querySelector<HTMLButtonElement>('#saveButtonBottom')

const fieldInputs = Object.fromEntries(
  standardFields.map(({ key }) => [key, document.querySelector<HTMLInputElement>(`#${key}`)])
) as Record<string, HTMLInputElement | null>

let state: StoredData | null = null
let selectedProfileId: string | null = null
let selectedRuleId: string | null = null

function setStatus(message: string): void {
  if (status) status.textContent = message
}

function createProfileId(): string {
  return `profile-${crypto.randomUUID()}`
}

function createRuleId(): string {
  return `rule-${crypto.randomUUID()}`
}

function ensurePendingScanSessionImported(): void {
  if (!state?.pendingScanSession) {
    if (draftHint) draftHint.textContent = ''
    return
  }

  const session = state.pendingScanSession
  const existingRule = state.siteRules.find(
    (rule) =>
      rule.profileId === session.draft.profileId &&
      rule.pathPattern === session.draft.pathPattern &&
      rule.hostPatterns[0] === session.draft.hostPatterns[0] &&
      rule.variantType === session.draft.variantType &&
      rule.variantValue === session.draft.variantValue
  )

  const importedRule: SiteRule = existingRule ?? {
    id: createRuleId(),
    name: session.draft.name,
    enabled: true,
    hostPatterns: session.draft.hostPatterns,
    pathPattern: session.draft.pathPattern,
    profileId: session.draft.profileId,
    fieldMappings: session.draft.fieldMappings,
    variantType: session.draft.variantType,
    variantValue: session.draft.variantValue,
    variantLabel: session.draft.variantLabel
  }

  if (!existingRule) {
    state.siteRules.unshift(importedRule)
  } else {
    existingRule.hostPatterns = session.draft.hostPatterns
    existingRule.pathPattern = session.draft.pathPattern
    existingRule.profileId = session.draft.profileId
    existingRule.fieldMappings = session.draft.fieldMappings
    existingRule.variantType = session.draft.variantType
    existingRule.variantValue = session.draft.variantValue
    existingRule.variantLabel = session.draft.variantLabel
  }

  selectedRuleId = importedRule.id

  const profile = state.profiles.find((item) => item.id === session.profileId)
  if (profile) {
    for (const field of session.fields) {
      if (!(field.fieldKey in profile.fields)) {
        profile.fields[field.fieldKey] = field.valueType === 'boolean' ? false : ''
      }
    }
    selectedProfileId = profile.id
  }

  if (draftHint) {
    draftHint.textContent = `已导入扫描生成的规则草稿：${importedRule.name}。请在上方“扫描后快速配置”中补齐缺失值，然后点击“保存设置”。`
  }
}

function getSelectedProfile(): Profile | undefined {
  if (!state || !selectedProfileId) return undefined
  return state.profiles.find((profile) => profile.id === selectedProfileId)
}

function getSelectedRule(): SiteRule | undefined {
  if (!state || !selectedRuleId) return undefined
  return state.siteRules.find((rule) => rule.id === selectedRuleId)
}

function createEmptyProfile(): Profile {
  return {
    id: createProfileId(),
    name: '新资料',
    enabled: true,
    fields: Object.fromEntries(standardFields.map(({ key }) => [key, ''])) as Record<string, FillableValue>
  }
}

function createEmptyRule(): SiteRule {
  return {
    id: createRuleId(),
    name: '新规则',
    enabled: true,
    hostPatterns: ['*'],
    fieldMappings: []
  }
}

function createEmptyMapping(): FieldMapping {
  return {
    fieldKey: 'email',
    selector: '',
    type: 'text'
  }
}

function normalizeSelections(): void {
  if (!state) return

  const currentState = state

  if (!currentState.profiles.length) {
    currentState.profiles.push(createEmptyProfile())
  }

  if (!selectedProfileId || !currentState.profiles.some((profile) => profile.id === selectedProfileId)) {
    selectedProfileId = currentState.pendingScanSession?.profileId ?? currentState.profiles[0]?.id ?? null
  }

  if (currentState.siteRules.length) {
    if (!selectedRuleId || !currentState.siteRules.some((rule) => rule.id === selectedRuleId)) {
      selectedRuleId = currentState.siteRules[0]?.id ?? null
    }
  } else {
    selectedRuleId = null
  }

  if (!currentState.profiles.some((profile) => profile.id === currentState.preferences.defaultProfileId)) {
    currentState.preferences.defaultProfileId = currentState.profiles[0]?.id ?? null
  }
}

function getAllFieldKeys(): string[] {
  const keys = new Set<string>(standardFields.map(({ key }) => key))

  if (state) {
    for (const profile of state.profiles) {
      for (const key of Object.keys(profile.fields)) {
        keys.add(key)
      }
    }
  }

  return Array.from(keys).sort((left, right) => left.localeCompare(right))
}

function renderFieldKeyOptions(): void {
  if (!fieldKeyOptions) return
  fieldKeyOptions.innerHTML = getAllFieldKeys()
    .map((key) => `<option value="${key}"></option>`)
    .join('')
}

function renderPendingScanSection(): void {
  if (!pendingScanSection || !pendingScanSummary || !pendingScanList) return

  const session = state?.pendingScanSession
  if (!session) {
    pendingScanSection.style.display = 'none'
    pendingScanList.innerHTML = ''
    pendingScanSummary.textContent = ''
    return
  }

  pendingScanSection.style.display = 'block'
  const missingCount = session.fields.filter((field) => field.missingValue).length
  const showMissingOnly = showMissingOnlyInput?.checked ?? true
  const visibleFields = showMissingOnly ? session.fields.filter((field) => field.missingValue) : session.fields
  pendingScanSummary.textContent = `本次扫描页面：${session.url}。共 ${session.fields.length} 个字段，其中 ${missingCount} 个字段缺少资料值。当前显示 ${visibleFields.length} 个字段。`

  pendingScanList.innerHTML = visibleFields
    .map((field) => {
      const index = session.fields.findIndex((item) => item.selector === field.selector && item.fieldKey === field.fieldKey)
      const valueControl =
        field.valueType === 'boolean'
          ? `<select class="scan-field-value"><option value="true" ${field.currentValue === true ? 'selected' : ''}>true</option><option value="false" ${field.currentValue === false ? 'selected' : ''}>false</option></select>`
          : `<input class="scan-field-value" type="text" value="${typeof field.currentValue === 'string' ? field.currentValue : ''}" />`
      const badge = field.missingValue ? '<span class="badge warn">缺少资料值</span>' : '<span class="badge ok">已有资料值</span>'

      return `
        <div class="row-card scan-field-row ${field.missingValue ? 'scan-missing' : ''}" data-index="${index}">
          <div class="row-grid scan">
            <label>
              页面字段
              <input type="text" value="${field.label}" disabled />
            </label>
            <label>
              字段键名
              <input class="scan-field-key" type="text" value="${field.fieldKey}" list="fieldKeyOptions" />
            </label>
            <label>
              selector
              <input type="text" value="${field.selector}" disabled class="mono" />
            </label>
            <label>
              类型
              <input type="text" value="${field.type}" disabled />
            </label>
            <label>
              当前资料值
              ${valueControl}
            </label>
          </div>
          ${badge}
        </div>
      `
    })
    .join('')
}

function renderProfileList(): void {
  if (!profileList || !state) return

  profileList.innerHTML = state.profiles
    .map((profile) => {
      const active = profile.id === selectedProfileId ? 'active' : ''
      const suffix = profile.enabled ? '' : '（已禁用）'
      return `<button type="button" class="${active}" data-profile-id="${profile.id}">${profile.name}${suffix}</button>`
    })
    .join('')
}

function renderProfileEditor(): void {
  const profile = getSelectedProfile()
  if (!profileEditor || !profileNameInput || !profileEnabledInput || !customFieldsList) return

  profileEditor.style.display = profile ? 'grid' : 'none'
  if (!profile) return

  profileNameInput.value = profile.name
  profileEnabledInput.checked = profile.enabled

  for (const { key } of standardFields) {
    if (fieldInputs[key]) {
      fieldInputs[key]!.value = typeof profile.fields[key] === 'string' ? String(profile.fields[key]) : ''
    }
  }

  const customEntries = Object.entries(profile.fields).filter(([key]) => !standardFields.some((field) => field.key === key))
  customFieldsList.innerHTML = customEntries.length
    ? customEntries
        .map(([key, value], index) => {
          const type = typeof value === 'boolean' ? 'boolean' : 'string'
          return `
            <div class="row-card custom-field-row" data-index="${index}">
              <div class="row-grid custom">
                <label>
                  字段键名
                  <input class="custom-field-key" type="text" value="${key}" />
                </label>
                <label>
                  值类型
                  <select class="custom-field-type">
                    <option value="string" ${type === 'string' ? 'selected' : ''}>文本</option>
                    <option value="boolean" ${type === 'boolean' ? 'selected' : ''}>布尔值</option>
                  </select>
                </label>
                <label>
                  值
                  ${
                    type === 'boolean'
                      ? `<select class="custom-field-value"><option value="true" ${value === true ? 'selected' : ''}>true</option><option value="false" ${value === false ? 'selected' : ''}>false</option></select>`
                      : `<input class="custom-field-value" type="text" value="${String(value)}" />`
                  }
                </label>
                <button type="button" class="delete-custom-field secondary">删除</button>
              </div>
            </div>
          `
        })
        .join('')
    : '<p class="hint">当前还没有自定义字段。</p>'
}

function renderRuleList(): void {
  if (!ruleList || !state) return

  ruleList.innerHTML = state.siteRules.length
    ? state.siteRules
        .map((rule) => {
          const active = rule.id === selectedRuleId ? 'active' : ''
          const suffix = rule.enabled ? '' : '（已禁用）'
          const detail = [rule.hostPatterns[0] ?? '', rule.pathPattern ?? '', rule.variantLabel ?? ''].filter(Boolean).join(' · ')
          return `<button type="button" class="${active}" data-rule-id="${rule.id}">${rule.name}${suffix}${detail ? `<div class="hint">${detail}</div>` : ''}</button>`
        })
        .join('')
    : '<p class="hint">当前还没有站点规则。</p>'
}

function renderRuleProfileOptions(selectedProfileOverride?: string): void {
  if (!ruleProfileSelect || !state) return

  const options = ['<option value="">使用弹窗当前选择的资料</option>']
  for (const profile of state.profiles) {
    options.push(`<option value="${profile.id}">${profile.name}</option>`)
  }
  ruleProfileSelect.innerHTML = options.join('')
  ruleProfileSelect.value = selectedProfileOverride ?? ''
}

function renderRuleEditor(): void {
  const rule = getSelectedRule()
  if (!ruleEditor || !ruleNameInput || !ruleEnabledInput || !ruleHostPatternsInput || !rulePathPatternInput || !mappingsList) return

  ruleEditor.style.display = rule ? 'grid' : 'none'
  if (!rule) return

  ruleNameInput.value = rule.name
  ruleEnabledInput.checked = rule.enabled
  ruleHostPatternsInput.value = rule.hostPatterns.join('\n')
  rulePathPatternInput.value = rule.pathPattern ?? ''
  renderRuleProfileOptions(rule.profileId)

  mappingsList.innerHTML = rule.fieldMappings.length
    ? rule.fieldMappings
        .map((mapping, index) => {
          const typeOptions = fieldTypeOptions
            .map((type) => `<option value="${type}" ${mapping.type === type ? 'selected' : ''}>${type}</option>`)
            .join('')

          return `
            <div class="row-card mapping-row" data-index="${index}">
              <div class="row-grid">
                <label>
                  字段键名
                  <input class="mapping-field-key" type="text" list="fieldKeyOptions" value="${mapping.fieldKey}" />
                </label>
                <label>
                  选择器 selector
                  <input class="mapping-selector mono" type="text" value="${mapping.selector}" />
                </label>
                <label>
                  类型
                  <select class="mapping-type">${typeOptions}</select>
                </label>
                <button type="button" class="delete-mapping secondary">删除</button>
              </div>
            </div>
          `
        })
        .join('')
    : '<p class="hint">当前还没有字段映射。</p>'
}

function renderPreferences(): void {
  if (!state || !defaultProfileSelect || !enableShortcutSelect || !allowAutoFillSelect) return

  defaultProfileSelect.innerHTML = state.profiles
    .map((profile) => `<option value="${profile.id}">${profile.name}</option>`)
    .join('')
  defaultProfileSelect.value = state.preferences.defaultProfileId ?? state.profiles[0]?.id ?? ''
  enableShortcutSelect.value = String(state.preferences.enableShortcut)
  allowAutoFillSelect.value = String(state.preferences.allowAutoFillOnMatchedSites)
}

function renderAll(): void {
  normalizeSelections()
  renderFieldKeyOptions()
  renderPendingScanSection()
  renderProfileList()
  renderProfileEditor()
  renderRuleList()
  renderRuleEditor()
  renderPreferences()
}

function applyPendingScanFieldsToProfile(profile: Profile, fields: PendingScanField[]): void {
  const nextFields = { ...profile.fields }
  for (const field of fields) {
    nextFields[field.fieldKey] = field.currentValue
  }
  profile.fields = nextFields
}

function syncPendingScanToState(): void {
  if (!state?.pendingScanSession || !pendingScanList) return

  const currentState = state
  const session = currentState.pendingScanSession
  if (!session) return

  const rows = pendingScanList.querySelectorAll<HTMLElement>('.scan-field-row')
  const nextFields: PendingScanField[] = Array.from(rows).map((row) => {
    const index = Number(row.dataset.index)
    const original = session.fields[index]
    const fieldKey = row.querySelector<HTMLInputElement>('.scan-field-key')?.value.trim() || original.fieldKey
    const rawValue = row.querySelector<HTMLInputElement | HTMLSelectElement>('.scan-field-value')?.value ?? ''
    const currentValue = original.valueType === 'boolean' ? rawValue === 'true' : rawValue

    return {
      ...original,
      fieldKey,
      currentValue,
      missingValue: currentValue === '' || currentValue === undefined
    }
  })

  session.fields = nextFields
  session.draft.fieldMappings = nextFields.map((field) => ({
    fieldKey: field.fieldKey,
    selector: field.selector,
    type: field.type
  }))

  const profile = currentState.profiles.find((item) => item.id === session.profileId)
  if (profile) {
    applyPendingScanFieldsToProfile(profile, nextFields)
  }

  const rule = getSelectedRule()
  if (rule) {
    rule.fieldMappings = session.draft.fieldMappings
    rule.profileId = session.profileId
  }
}

function syncProfileEditorToState(): void {
  const profile = getSelectedProfile()
  if (!profile || !profileNameInput || !profileEnabledInput || !customFieldsList) return

  const nextFields: Record<string, FillableValue> = {}
  for (const { key } of standardFields) {
    nextFields[key] = fieldInputs[key]?.value ?? ''
  }

  const rows = customFieldsList.querySelectorAll<HTMLElement>('.custom-field-row')
  for (const row of Array.from(rows)) {
    const key = row.querySelector<HTMLInputElement>('.custom-field-key')?.value.trim()
    const type = row.querySelector<HTMLSelectElement>('.custom-field-type')?.value ?? 'string'
    const rawValue = row.querySelector<HTMLInputElement | HTMLSelectElement>('.custom-field-value')?.value ?? ''
    if (!key) continue
    nextFields[key] = type === 'boolean' ? rawValue === 'true' : rawValue
  }

  if (state?.pendingScanSession?.profileId === profile.id) {
    for (const field of state.pendingScanSession.fields) {
      if (!(field.fieldKey in nextFields)) {
        nextFields[field.fieldKey] = field.currentValue
      }
    }
  }

  profile.name = profileNameInput.value.trim() || '未命名资料'
  profile.enabled = profileEnabledInput.checked
  profile.fields = nextFields
}

function syncRuleEditorToState(): void {
  const rule = getSelectedRule()
  if (!rule || !ruleNameInput || !ruleEnabledInput || !ruleHostPatternsInput || !rulePathPatternInput || !ruleProfileSelect || !mappingsList) return

  const mappings = Array.from(mappingsList.querySelectorAll<HTMLElement>('.mapping-row')).map((row) => ({
    fieldKey: row.querySelector<HTMLInputElement>('.mapping-field-key')?.value.trim() ?? '',
    selector: row.querySelector<HTMLInputElement>('.mapping-selector')?.value.trim() ?? '',
    type: (row.querySelector<HTMLSelectElement>('.mapping-type')?.value ?? 'text') as FieldMapping['type']
  }))

  rule.name = ruleNameInput.value.trim() || '未命名规则'
  rule.enabled = ruleEnabledInput.checked
  rule.profileId = ruleProfileSelect.value || undefined
  rule.hostPatterns = ruleHostPatternsInput.value
    .split('\n')
    .map((value) => value.trim())
    .filter(Boolean)
  rule.pathPattern = rulePathPatternInput.value.trim() || undefined
  rule.fieldMappings = mappings
}

function syncPreferencesToState(): void {
  if (!state || !defaultProfileSelect || !enableShortcutSelect || !allowAutoFillSelect) return

  state.preferences.defaultProfileId = defaultProfileSelect.value || state.profiles[0]?.id || null
  state.preferences.enableShortcut = enableShortcutSelect.value === 'true'
  state.preferences.allowAutoFillOnMatchedSites = allowAutoFillSelect.value === 'true'
}

function syncEditorsToState(): void {
  syncProfileEditorToState()
  syncPendingScanToState()
  syncRuleEditorToState()
  syncPreferencesToState()
}

function validateState(): void {
  if (!state) return
  if (!state.profiles.length) {
    throw new Error('至少需要保留一份资料。')
  }

  for (const rule of state.siteRules) {
    if (!rule.hostPatterns.length) {
      throw new Error(`规则“${rule.name}”至少需要一个域名匹配。`)
    }

    for (const mapping of rule.fieldMappings) {
      if (!mapping.fieldKey || !mapping.selector) {
        throw new Error(`规则“${rule.name}”中存在未填写完整的字段映射。`)
      }
    }
  }
}

function updateCustomFieldValueControl(row: HTMLElement): void {
  const type = row.querySelector<HTMLSelectElement>('.custom-field-type')?.value ?? 'string'
  const valueContainer = row.querySelector<HTMLInputElement | HTMLSelectElement>('.custom-field-value')
  const currentValue = valueContainer?.value ?? ''

  if (!valueContainer) return

  if (type === 'boolean' && !(valueContainer instanceof HTMLSelectElement)) {
    const select = document.createElement('select')
    select.className = 'custom-field-value'
    select.innerHTML = `
      <option value="true" ${currentValue === 'true' ? 'selected' : ''}>true</option>
      <option value="false" ${currentValue === 'false' ? 'selected' : ''}>false</option>
    `
    valueContainer.replaceWith(select)
  }

  if (type === 'string' && !(valueContainer instanceof HTMLInputElement)) {
    const input = document.createElement('input')
    input.className = 'custom-field-value'
    input.type = 'text'
    input.value = currentValue === 'true' || currentValue === 'false' ? '' : currentValue
    valueContainer.replaceWith(input)
  }
}

async function loadState(): Promise<void> {
  state = await getStoredData()
  ensurePendingScanSessionImported()
  normalizeSelections()
  renderAll()
  setStatus('设置已加载。')
}

profileList?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-profile-id]')
  if (!button) return
  syncEditorsToState()
  selectedProfileId = button.dataset.profileId ?? null
  renderAll()
})

ruleList?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-rule-id]')
  if (!button) return
  syncEditorsToState()
  selectedRuleId = button.dataset.ruleId ?? null
  renderAll()
})

document.querySelector<HTMLButtonElement>('#newProfileButton')?.addEventListener('click', () => {
  if (!state) return
  syncEditorsToState()
  const profile = createEmptyProfile()
  state.profiles.push(profile)
  selectedProfileId = profile.id
  if (!state.preferences.defaultProfileId) {
    state.preferences.defaultProfileId = profile.id
  }
  renderAll()
  setStatus('已新建一份资料。')
})

document.querySelector<HTMLButtonElement>('#deleteProfileButton')?.addEventListener('click', () => {
  if (!state || !selectedProfileId) return
  if (state.profiles.length === 1) {
    setStatus('至少需要保留一份资料。')
    return
  }

  syncEditorsToState()
  state.profiles = state.profiles.filter((profile) => profile.id !== selectedProfileId)
  normalizeSelections()
  renderAll()
  setStatus('已删除当前资料。')
})

document.querySelector<HTMLButtonElement>('#addCustomFieldButton')?.addEventListener('click', () => {
  syncProfileEditorToState()
  const profile = getSelectedProfile()
  if (!profile) return

  let index = 1
  let nextKey = `customField${index}`
  while (Object.prototype.hasOwnProperty.call(profile.fields, nextKey)) {
    index += 1
    nextKey = `customField${index}`
  }

  profile.fields[nextKey] = ''
  renderAll()
})

customFieldsList?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.delete-custom-field')
  if (!button) return
  button.closest('.custom-field-row')?.remove()
})

customFieldsList?.addEventListener('change', (event) => {
  const select = (event.target as HTMLElement).closest<HTMLSelectElement>('.custom-field-type')
  if (!select) return
  const row = select.closest<HTMLElement>('.custom-field-row')
  if (!row) return
  updateCustomFieldValueControl(row)
})

document.querySelector<HTMLButtonElement>('#newRuleButton')?.addEventListener('click', () => {
  if (!state) return
  syncEditorsToState()
  const rule = createEmptyRule()
  state.siteRules.push(rule)
  selectedRuleId = rule.id
  renderAll()
  setStatus('已新建一条规则。')
})

document.querySelector<HTMLButtonElement>('#deleteRuleButton')?.addEventListener('click', () => {
  if (!state || !selectedRuleId) return
  syncEditorsToState()
  state.siteRules = state.siteRules.filter((rule) => rule.id !== selectedRuleId)
  normalizeSelections()
  renderAll()
  setStatus('已删除当前规则。')
})

document.querySelector<HTMLButtonElement>('#addMappingButton')?.addEventListener('click', () => {
  syncRuleEditorToState()
  const rule = getSelectedRule()
  if (!rule) return
  rule.fieldMappings.push(createEmptyMapping())
  renderAll()
})

mappingsList?.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.delete-mapping')
  if (!button) return
  button.closest('.mapping-row')?.remove()
})

async function handleSave(): Promise<void> {
  if (!state) return

  try {
    syncEditorsToState()
    validateState()
    state.pendingScanSession = null
    await saveStoredData(state)
    renderAll()
    if (draftHint) draftHint.textContent = ''
    setStatus('设置已保存。下次进入该网站时可直接快速填充。')
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '保存设置失败。')
  }
}

saveButton?.addEventListener('click', () => {
  void handleSave()
})

saveButtonBottom?.addEventListener('click', () => {
  void handleSave()
})

document.querySelector<HTMLButtonElement>('#openTestPageButton')?.addEventListener('click', async () => {
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('src/test-page/index.html') })
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '打开测试页面失败。')
  }
})

showMissingOnlyInput?.addEventListener('change', () => {
  renderPendingScanSection()
})

window.addEventListener('focus', () => {
  void loadState().catch((error) => {
    setStatus(error instanceof Error ? error.message : '加载设置失败。')
  })
})

document.querySelector<HTMLButtonElement>('#loadJsonButton')?.addEventListener('click', () => {
  if (!state || !jsonEditor) return
  syncEditorsToState()
  jsonEditor.value = JSON.stringify(state, null, 2)
  setStatus('已加载当前 JSON 配置。')
})

document.querySelector<HTMLButtonElement>('#applyJsonButton')?.addEventListener('click', () => {
  if (!jsonEditor) return

  try {
    const parsed = JSON.parse(jsonEditor.value) as StoredData
    state = parsed
    normalizeSelections()
    renderAll()
    setStatus('已用 JSON 替换当前内容，点击“保存设置”后生效。')
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'JSON 格式无效。')
  }
})

void loadState().catch((error) => {
  setStatus(error instanceof Error ? error.message : '加载设置失败。')
})
