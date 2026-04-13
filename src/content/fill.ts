import type { DetectedField, ExecuteFillResponse, ExecuteScanResponse, FillResult, FillResultItem, FieldMapping, Profile, SiteRule } from '../shared/schema'

interface InjectedFillPayload {
  profile: Profile
  siteRules: SiteRule[]
}

export function scanPageForFields(profile: Profile, siteRules: SiteRule[]): ExecuteScanResponse {
  function normalize(value: string): string {
    return value.toLowerCase().replace(/[\s_\-:]+/g, '')
  }

  function matchesPattern(value: string, pattern: string): boolean {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
    const regex = new RegExp(`^${escaped}$`, 'i')
    return regex.test(value)
  }

  function buildPageContext() {
    const titleText = document.title.trim()
    const primaryHeading = document.querySelector('h1, h2')?.textContent?.trim() ?? ''
    const pathSegments = window.location.pathname.split('/').filter(Boolean)
    const fallbackPageName = pathSegments.slice(-2).join(' / ') || '页面'

    const queryCandidates = ['tab', 'step', 'type', 'mode', 'scene', 'category']
    for (const key of queryCandidates) {
      const value = new URLSearchParams(window.location.search).get(key)?.trim()
      if (value) {
        return {
          pageName: primaryHeading || titleText || fallbackPageName,
          variantType: 'query' as const,
          variantValue: `${key}=${value}`,
          variantLabel: value
        }
      }
    }

    const tabCandidates = [
      '[role="tab"][aria-selected="true"]',
      '.active[role="tab"]',
      '.is-active[role="tab"]',
      '.ant-tabs-tab-active',
      '.el-tabs__item.is-active',
      '.tab.active',
      '.tabs .active'
    ]

    for (const selector of tabCandidates) {
      const text = document.querySelector(selector)?.textContent?.trim()
      if (text) {
        return {
          pageName: primaryHeading || titleText || fallbackPageName,
          variantType: 'tab' as const,
          variantValue: normalize(text),
          variantLabel: text
        }
      }
    }

    if (primaryHeading || titleText) {
      const base = primaryHeading || titleText
      return {
        pageName: primaryHeading || titleText || fallbackPageName,
        variantType: 'title' as const,
        variantValue: normalize(base),
        variantLabel: base
      }
    }

    return {
      pageName: fallbackPageName,
      variantType: undefined,
      variantValue: undefined,
      variantLabel: undefined
    }
  }

  function matchesRuleVariant(rule: Pick<SiteRule, 'variantType' | 'variantValue'>): boolean {
    if (!rule.variantType || !rule.variantValue) {
      return true
    }

    const context = buildPageContext()
    return context.variantType === rule.variantType && context.variantValue === rule.variantValue
  }

  const aliasMap: Record<string, string[]> = {
    fullName: ['full name', 'fullname', 'contact name', 'your name', '姓名', '联系人'],
    email: ['email', 'e-mail', '邮箱', '电子邮箱'],
    phone: ['phone', 'mobile', 'telephone', 'tel', '手机', '电话'],
    company: ['company', 'organization', 'organisation', 'employer', '公司', '单位'],
    addressLine1: ['address line 1', 'address1', 'street address', 'street', '地址', '详细地址'],
    addressLine2: ['address line 2', 'address2', 'suite', 'apartment', 'unit', '楼栋', '房间'],
    city: ['city', 'town', '城市'],
    state: ['state', 'province', 'region', '省', '州'],
    postalCode: ['postal code', 'postcode', 'zip', 'zip code', '邮编', '邮政编码'],
    country: ['country', '国家'],
    jobTitle: ['job title', 'title', '职位', '岗位']
  }

  const sensitiveInputTypes = new Set(['password', 'hidden', 'file', 'submit', 'reset', 'button', 'image'])
  const textLikeTypes = new Set(['', 'text', 'email', 'tel', 'number', 'search', 'url'])

  function describeElement(element: Element): string {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      if (element.id) return `#${element.id}`
      if (element.name) return `${element.tagName.toLowerCase()}[name="${element.name}"]`
    }
    return element.tagName.toLowerCase()
  }

  function getLabelTexts(element: Element): string[] {
    const labels = new Set<string>()

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      for (const label of Array.from(element.labels ?? [])) {
        const text = label.textContent?.trim()
        if (text) labels.add(text)
      }

      if (element.id) {
        const label = document.querySelector(`label[for="${CSS.escape(element.id)}"]`)
        const text = label?.textContent?.trim()
        if (text) labels.add(text)
      }

      const wrappingLabel = element.closest('label')
      const wrappingText = wrappingLabel?.textContent?.trim()
      if (wrappingText) labels.add(wrappingText)
    }

    const fieldset = element.closest('fieldset')
    const legendText = fieldset?.querySelector('legend')?.textContent?.trim()
    if (legendText) labels.add(legendText)

    return Array.from(labels)
  }

  function getMetadata(element: Element): string {
    const chunks: string[] = []

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      chunks.push(element.name, element.id)
      if ('placeholder' in element) {
        chunks.push(element.placeholder)
      }
      chunks.push(element.getAttribute('aria-label') ?? '')
      chunks.push(element.getAttribute('autocomplete') ?? '')
    }

    chunks.push(...getLabelTexts(element))
    return normalize(chunks.filter(Boolean).join(' '))
  }

  function isVisible(element: HTMLElement): boolean {
    const style = window.getComputedStyle(element)
    return style.display !== 'none' && style.visibility !== 'hidden'
  }

  function getFieldType(element: Element): 'text' | 'select' | 'radio' | 'checkbox' | null {
    if (element instanceof HTMLTextAreaElement) return 'text'
    if (element instanceof HTMLSelectElement) return 'select'
    if (element instanceof HTMLInputElement) {
      if (sensitiveInputTypes.has(element.type)) return null
      if (element.type === 'radio') return 'radio'
      if (element.type === 'checkbox') return 'checkbox'
      if (textLikeTypes.has(element.type)) return 'text'
    }

    return null
  }

  function canFill(element: Element): element is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) {
      return false
    }

    if (element instanceof HTMLInputElement && sensitiveInputTypes.has(element.type)) return false
    if (element.disabled) return false
    if ('readOnly' in element && element.readOnly) return false
    if (!isVisible(element)) return false

    return true
  }

  function scoreFieldMatch(fieldKey: string, element: Element): number {
    const aliases = aliasMap[fieldKey] ?? [fieldKey]
    const metadata = getMetadata(element)
    let score = 0

    for (const alias of aliases) {
      const normalizedAlias = normalize(alias)
      if (metadata.includes(normalizedAlias)) {
        score = Math.max(score, normalizedAlias.length)
      }
    }

    return score
  }

  function guessFieldKey(element: Element): string {
    let bestFieldKey = 'customField'
    let bestScore = 0

    for (const fieldKey of Object.keys(aliasMap)) {
      const score = scoreFieldMatch(fieldKey, element)
      if (score > bestScore) {
        bestScore = score
        bestFieldKey = fieldKey
      }
    }

    if (bestScore > 0) {
      return bestFieldKey
    }

    const labels = getLabelTexts(element)
    const fallbackText = labels[0] || (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement ? element.name || element.id || 'customField' : 'customField')
    const cleaned = fallbackText.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]+/g, ' ').trim()
    const camel = cleaned
      .split(/\s+/)
      .filter(Boolean)
      .map((segment, index) => {
        if (index === 0) return segment.charAt(0).toLowerCase() + segment.slice(1)
        return segment.charAt(0).toUpperCase() + segment.slice(1)
      })
      .join('')

    return camel || 'customField'
  }

  function getMatchingRules(): SiteRule[] {
    return siteRules.filter((rule) => {
      if (!rule.enabled) return false
      if (rule.profileId && rule.profileId !== profile.id) return false
      const hostMatched = rule.hostPatterns.some((pattern) => matchesPattern(window.location.hostname, pattern))
      if (!hostMatched) return false
      if (rule.pathPattern && !matchesPattern(window.location.pathname, rule.pathPattern)) return false
      if (!matchesRuleVariant(rule)) return false
      return true
    })
  }

  function getDetectedFields(existingMappings: FieldMapping[] = []): DetectedField[] {
    const mappedSelectors = new Set(existingMappings.map((mapping) => mapping.selector))
    const seen = new Set<string>()

    return Array.from(document.querySelectorAll('input, textarea, select'))
      .filter((element) => canFill(element))
      .map((element) => ({
        selector: describeElement(element),
        type: getFieldType(element),
        label: getLabelTexts(element).join(' / '),
        metadata: getMetadata(element),
        suggestedFieldKey: guessFieldKey(element)
      }))
      .filter((item): item is { selector: string; type: DetectedField['type']; label: string; metadata: string; suggestedFieldKey: string } => Boolean(item.type))
      .filter((item) => {
        const dedupeKey = `${item.selector}:${item.type}`
        if (seen.has(dedupeKey)) return false
        seen.add(dedupeKey)
        return true
      })
      .map((item) => ({
        selector: item.selector,
        type: item.type,
        label: item.label,
        metadata: item.metadata,
        suggestedFieldKey: item.suggestedFieldKey,
        isMapped: mappedSelectors.has(item.selector)
      }))
  }

  try {
    const context = buildPageContext()
    const existingMappings = getMatchingRules().flatMap((rule) => rule.fieldMappings)
    const fields = getDetectedFields(existingMappings)
    const fieldMappings: FieldMapping[] = fields.map((field) => ({
      fieldKey: field.suggestedFieldKey,
      selector: field.selector,
      type: field.type
    }))

    const ruleName = [window.location.hostname, context.pageName, context.variantLabel].filter(Boolean).join(' · ')

    return {
      ok: true,
      result: {
        url: window.location.href,
        fields,
        draft: {
          name: ruleName,
          hostPatterns: [window.location.hostname],
          pathPattern: window.location.pathname || '/',
          profileId: profile.id,
          fieldMappings,
          variantType: context.variantType,
          variantValue: context.variantValue,
          variantLabel: context.variantLabel
        }
      }
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '页面扫描失败'
    }
  }
}

export function fillPageInTab(payload: InjectedFillPayload): ExecuteFillResponse {
  const { profile, siteRules } = payload

  function normalize(value: string): string {
    return value.toLowerCase().replace(/[\s_\-:]+/g, '')
  }

  function matchesPattern(value: string, pattern: string): boolean {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
    const regex = new RegExp(`^${escaped}$`, 'i')
    return regex.test(value)
  }

  function buildPageContext() {
    const titleText = document.title.trim()
    const primaryHeading = document.querySelector('h1, h2')?.textContent?.trim() ?? ''
    const pathSegments = window.location.pathname.split('/').filter(Boolean)
    const fallbackPageName = pathSegments.slice(-2).join(' / ') || '页面'

    const queryCandidates = ['tab', 'step', 'type', 'mode', 'scene', 'category']
    for (const key of queryCandidates) {
      const value = new URLSearchParams(window.location.search).get(key)?.trim()
      if (value) {
        return {
          pageName: primaryHeading || titleText || fallbackPageName,
          variantType: 'query' as const,
          variantValue: `${key}=${value}`,
          variantLabel: value
        }
      }
    }

    const tabCandidates = [
      '[role="tab"][aria-selected="true"]',
      '.active[role="tab"]',
      '.is-active[role="tab"]',
      '.ant-tabs-tab-active',
      '.el-tabs__item.is-active',
      '.tab.active',
      '.tabs .active'
    ]

    for (const selector of tabCandidates) {
      const text = document.querySelector(selector)?.textContent?.trim()
      if (text) {
        return {
          pageName: primaryHeading || titleText || fallbackPageName,
          variantType: 'tab' as const,
          variantValue: normalize(text),
          variantLabel: text
        }
      }
    }

    if (primaryHeading || titleText) {
      const base = primaryHeading || titleText
      return {
        pageName: primaryHeading || titleText || fallbackPageName,
        variantType: 'title' as const,
        variantValue: normalize(base),
        variantLabel: base
      }
    }

    return {
      pageName: fallbackPageName,
      variantType: undefined,
      variantValue: undefined,
      variantLabel: undefined
    }
  }

  function matchesRuleVariant(rule: Pick<SiteRule, 'variantType' | 'variantValue'>): boolean {
    if (!rule.variantType || !rule.variantValue) {
      return true
    }

    const context = buildPageContext()
    return context.variantType === rule.variantType && context.variantValue === rule.variantValue
  }

  const aliasMap: Record<string, string[]> = {
    fullName: ['full name', 'fullname', 'contact name', 'your name', '姓名', '联系人'],
    email: ['email', 'e-mail', '邮箱', '电子邮箱'],
    phone: ['phone', 'mobile', 'telephone', 'tel', '手机', '电话'],
    company: ['company', 'organization', 'organisation', 'employer', '公司', '单位'],
    addressLine1: ['address line 1', 'address1', 'street address', 'street', '地址', '详细地址'],
    addressLine2: ['address line 2', 'address2', 'suite', 'apartment', 'unit', '楼栋', '房间'],
    city: ['city', 'town', '城市'],
    state: ['state', 'province', 'region', '省', '州'],
    postalCode: ['postal code', 'postcode', 'zip', 'zip code', '邮编', '邮政编码'],
    country: ['country', '国家'],
    jobTitle: ['job title', 'title', '职位', '岗位']
  }

  const sensitiveInputTypes = new Set(['password', 'hidden', 'file', 'submit', 'reset', 'button', 'image'])
  const textLikeTypes = new Set(['', 'text', 'email', 'tel', 'number', 'search', 'url'])
  const usedTargets = new Set<Element>()
  const handledKeys = new Set<string>()
  const items: FillResultItem[] = []

  function createItem(fieldKey: string, target: string, status: FillResultItem['status'], reason: string): FillResultItem {
    return { fieldKey, target, status, reason }
  }

  function describeElement(element: Element): string {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      if (element.id) return `#${element.id}`
      if (element.name) return `${element.tagName.toLowerCase()}[name="${element.name}"]`
    }

    return element.tagName.toLowerCase()
  }

  function getLabelTexts(element: Element): string[] {
    const labels = new Set<string>()

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      for (const label of Array.from(element.labels ?? [])) {
        const text = label.textContent?.trim()
        if (text) labels.add(text)
      }

      if (element.id) {
        const label = document.querySelector(`label[for="${CSS.escape(element.id)}"]`)
        const text = label?.textContent?.trim()
        if (text) labels.add(text)
      }

      const wrappingLabel = element.closest('label')
      const wrappingText = wrappingLabel?.textContent?.trim()
      if (wrappingText) labels.add(wrappingText)
    }

    const fieldset = element.closest('fieldset')
    const legendText = fieldset?.querySelector('legend')?.textContent?.trim()
    if (legendText) labels.add(legendText)

    return Array.from(labels)
  }

  function getMetadata(element: Element): string {
    const chunks: string[] = []

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
      chunks.push(element.name, element.id)
      if ('placeholder' in element) {
        chunks.push(element.placeholder)
      }
      chunks.push(element.getAttribute('aria-label') ?? '')
      chunks.push(element.getAttribute('autocomplete') ?? '')
    }

    chunks.push(...getLabelTexts(element))
    return normalize(chunks.filter(Boolean).join(' '))
  }

  function isVisible(element: HTMLElement): boolean {
    const style = window.getComputedStyle(element)
    return style.display !== 'none' && style.visibility !== 'hidden'
  }

  function getFieldType(element: Element): 'text' | 'select' | 'radio' | 'checkbox' | null {
    if (element instanceof HTMLTextAreaElement) return 'text'
    if (element instanceof HTMLSelectElement) return 'select'
    if (element instanceof HTMLInputElement) {
      if (sensitiveInputTypes.has(element.type)) return null
      if (element.type === 'radio') return 'radio'
      if (element.type === 'checkbox') return 'checkbox'
      if (textLikeTypes.has(element.type)) return 'text'
    }

    return null
  }

  function canFill(element: Element): element is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) {
      return false
    }

    if (element instanceof HTMLInputElement && sensitiveInputTypes.has(element.type)) return false
    if (element.disabled) return false
    if ('readOnly' in element && element.readOnly) return false
    if (!isVisible(element)) return false

    return true
  }

  function setValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value')
    descriptor?.set?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
  }

  function setChecked(element: HTMLInputElement, checked: boolean): void {
    if (element.checked === checked) return
    element.click()
    if (element.checked !== checked) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')
      descriptor?.set?.call(element, checked)
      element.dispatchEvent(new Event('input', { bubbles: true }))
      element.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }

  function fillText(element: HTMLInputElement | HTMLTextAreaElement, rawValue: unknown): string | null {
    if (typeof rawValue !== 'string') return '资料值不是文本'
    setValue(element, rawValue)
    return null
  }

  function fillSelect(element: HTMLSelectElement, rawValue: unknown): string | null {
    if (typeof rawValue !== 'string') return '资料值不是文本'
    const normalized = normalize(rawValue)
    const options = Array.from(element.options)
    const exactValue = options.find((option) => normalize(option.value) === normalized)
    const exactText = options.find((option) => normalize(option.textContent ?? '') === normalized)
    const partialText = options.find((option) => normalize(option.textContent ?? '').includes(normalized))
    const match = exactValue ?? exactText ?? partialText

    if (!match) return '未找到匹配的下拉选项'

    element.value = match.value
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
    return null
  }

  function fillCheckbox(element: HTMLInputElement, rawValue: unknown): string | null {
    if (typeof rawValue !== 'boolean') return '资料值不是布尔值'
    setChecked(element, rawValue)
    return null
  }

  function getRadioLabel(element: HTMLInputElement): string {
    return normalize(getLabelTexts(element).join(' '))
  }

  function fillRadio(elements: HTMLInputElement[], rawValue: unknown): { element?: HTMLInputElement; reason: string | null } {
    if (typeof rawValue !== 'string') return { reason: '资料值不是文本' }
    const normalized = normalize(rawValue)
    const match = elements.find((element) => normalize(element.value) === normalized || getRadioLabel(element).includes(normalized))

    if (!match) return { reason: '未找到匹配的单选项' }

    setChecked(match, true)
    return { element: match, reason: null }
  }

  function getMatchingRules(): SiteRule[] {
    return siteRules
      .filter((rule) => {
        if (!rule.enabled) return false
        if (rule.profileId && rule.profileId !== profile.id) return false
        const hostMatched = rule.hostPatterns.some((pattern) => matchesPattern(window.location.hostname, pattern))
        if (!hostMatched) return false
        if (rule.pathPattern && !matchesPattern(window.location.pathname, rule.pathPattern)) return false
        if (!matchesRuleVariant(rule)) return false
        return true
      })
      .sort((left, right) => Number(Boolean(right.variantValue)) - Number(Boolean(left.variantValue)))
  }

  function scoreFieldMatch(fieldKey: string, element: Element): number {
    const aliases = aliasMap[fieldKey] ?? [fieldKey]
    const metadata = getMetadata(element)
    let score = 0

    for (const alias of aliases) {
      const normalizedAlias = normalize(alias)
      if (metadata.includes(normalizedAlias)) {
        score = Math.max(score, normalizedAlias.length)
      }
    }

    return score
  }

  function applyExplicitMappings(): void {
    for (const rule of getMatchingRules()) {
      for (const mapping of rule.fieldMappings) {
        const rawValue = profile.fields[mapping.fieldKey]
        if (rawValue === undefined || rawValue === '') {
          items.push(createItem(mapping.fieldKey, mapping.selector, '已跳过', '资料中的值为空'))
          continue
        }

        const matchedElements = Array.from(document.querySelectorAll(mapping.selector))
        if (!matchedElements.length) {
          items.push(createItem(mapping.fieldKey, mapping.selector, '出错', 'selector 未匹配到元素'))
          continue
        }

        if (mapping.type === 'radio') {
          const radios = matchedElements.filter((element): element is HTMLInputElement => element instanceof HTMLInputElement && element.type === 'radio' && canFill(element))
          const radioResult = fillRadio(radios, rawValue)
          if (radioResult.reason) {
            items.push(createItem(mapping.fieldKey, mapping.selector, '出错', radioResult.reason))
            continue
          }
          if (radioResult.element) {
            usedTargets.add(radioResult.element)
            handledKeys.add(mapping.fieldKey)
            items.push(createItem(mapping.fieldKey, describeElement(radioResult.element), '已填充', `按规则填充：${rule.name}`))
          }
          continue
        }

        const target = matchedElements.find((element) => canFill(element) && !usedTargets.has(element))
        if (!target) {
          items.push(createItem(mapping.fieldKey, mapping.selector, '出错', '未找到可填充的目标字段'))
          continue
        }

        let reason: string | null = null
        if (mapping.type === 'text' && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
          reason = fillText(target, rawValue)
        } else if (mapping.type === 'select' && target instanceof HTMLSelectElement) {
          reason = fillSelect(target, rawValue)
        } else if (mapping.type === 'checkbox' && target instanceof HTMLInputElement && target.type === 'checkbox') {
          reason = fillCheckbox(target, rawValue)
        } else {
          reason = 'selector 匹配到的元素类型不兼容'
        }

        if (reason) {
          items.push(createItem(mapping.fieldKey, describeElement(target), '出错', reason))
          continue
        }

        usedTargets.add(target)
        handledKeys.add(mapping.fieldKey)
        items.push(createItem(mapping.fieldKey, describeElement(target), '已填充', `按规则填充：${rule.name}`))
      }
    }
  }

  function findBestTarget(fieldKey: string, rawValue: unknown): Element | null {
    const elements = Array.from(document.querySelectorAll('input, textarea, select'))
      .filter((element) => canFill(element) && !usedTargets.has(element))
      .filter((element) => {
        const type = getFieldType(element)
        if (!type) return false
        if (type === 'radio') return false
        if (type === 'checkbox') return typeof rawValue === 'boolean'
        return typeof rawValue === 'string'
      })

    let bestElement: Element | null = null
    let bestScore = 0

    for (const element of elements) {
      const score = scoreFieldMatch(fieldKey, element)
      if (score > bestScore) {
        bestScore = score
        bestElement = element
      }
    }

    return bestScore > 0 ? bestElement : null
  }

  function applyGenericMatches(): void {
    for (const [fieldKey, rawValue] of Object.entries(profile.fields)) {
      if (handledKeys.has(fieldKey)) continue
      if (rawValue === '' || rawValue === null || rawValue === undefined) {
        items.push(createItem(fieldKey, 'generic', '已跳过', '资料中的值为空'))
        continue
      }

      const target = findBestTarget(fieldKey, rawValue)
      if (!target) {
        items.push(createItem(fieldKey, 'generic', '已跳过', '未找到匹配的字段'))
        continue
      }

      const type = getFieldType(target)
      let reason: string | null = '当前目标字段不支持此填充方式'

      if (type === 'text' && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
        reason = fillText(target, rawValue)
      } else if (type === 'select' && target instanceof HTMLSelectElement) {
        reason = fillSelect(target, rawValue)
      } else if (type === 'checkbox' && target instanceof HTMLInputElement) {
        reason = fillCheckbox(target, rawValue)
      }

      if (reason) {
        items.push(createItem(fieldKey, describeElement(target), '出错', reason))
        continue
      }

      usedTargets.add(target)
      handledKeys.add(fieldKey)
      items.push(createItem(fieldKey, describeElement(target), '已填充', '按通用匹配填充'))
    }
  }

  try {
    applyExplicitMappings()
    applyGenericMatches()

    const result: FillResult = {
      profileId: profile.id,
      profileName: profile.name,
      url: window.location.href,
      items
    }

    return { ok: true, result }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '页面填充失败'
    }
  }
}
