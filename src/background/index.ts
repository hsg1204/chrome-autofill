import { fillPageInTab, scanPageForFields } from '../content/fill'
import type { ExecuteFillResponse, ExecuteScanResponse, FillRequest, PendingScanField } from '../shared/schema'
import { getStoredData, saveStoredData } from '../shared/storage'

chrome.runtime.onInstalled.addListener(() => {
  chrome.runtime.openOptionsPage().catch(() => undefined)
})

async function getEnabledProfile(profileId: string) {
  const data = await getStoredData()
  const profile = data.profiles.find((item) => item.id === profileId && item.enabled)
  if (!profile) {
    throw new Error('未找到所选资料。')
  }

  return { data, profile }
}

function isTestPage(pageUrl?: string): boolean {
  if (!pageUrl) return false
  return pageUrl.startsWith(chrome.runtime.getURL('src/test-page/index.html'))
}

async function runFillOnTab(tabId: number, profileId: string, pageUrl?: string): Promise<ExecuteFillResponse> {
  const { data, profile } = await getEnabledProfile(profileId)

  if (isTestPage(pageUrl)) {
    const response = (await chrome.runtime.sendMessage({
      type: 'autofill:run-test-page',
      pageUrl,
      payload: { profile, siteRules: data.siteRules }
    })) as ExecuteFillResponse

    return response
  }

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: fillPageInTab,
    args: [{ profile, siteRules: data.siteRules }]
  })

  return result as ExecuteFillResponse
}

function createPendingFields(profileFields: Record<string, string | boolean>, scanResult: NonNullable<ExecuteScanResponse['result']>): PendingScanField[] {
  return scanResult.fields.map((field) => {
    const currentValue = profileFields[field.suggestedFieldKey]
    const valueType = field.type === 'checkbox' ? 'boolean' : 'string'

    return {
      label: field.label || field.suggestedFieldKey,
      fieldKey: field.suggestedFieldKey,
      selector: field.selector,
      type: field.type,
      valueType,
      currentValue: currentValue ?? (valueType === 'boolean' ? false : ''),
      missingValue: currentValue === undefined || currentValue === ''
    }
  })
}

async function runScanOnTab(tabId: number, profileId: string, pageUrl?: string): Promise<ExecuteScanResponse> {
  const { data, profile } = await getEnabledProfile(profileId)

  const result = isTestPage(pageUrl)
    ? ((await chrome.runtime.sendMessage({
        type: 'autofill:scan-test-page',
        pageUrl,
        payload: { profile, siteRules: data.siteRules }
      })) as ExecuteScanResponse)
    : ((
        await chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          func: scanPageForFields,
          args: [profile, data.siteRules]
        })
      )[0].result as ExecuteScanResponse)

  if (result.ok && result.result) {
    await saveStoredData({
      ...data,
      pendingScanSession: {
        profileId: profile.id,
        url: result.result.url,
        draft: result.result.draft,
        fields: createPendingFields(profile.fields, result.result)
      }
    })
  }

  return result
}

chrome.runtime.onMessage.addListener((message: FillRequest & { type?: string; tabId?: number; pageUrl?: string }, _sender, sendResponse) => {
  if (message.type === 'autofill:run') {
    void (async () => {
      try {
        if (!message.tabId) {
          throw new Error('缺少当前标签页 ID。')
        }

        const result = await runFillOnTab(message.tabId, message.profileId, message.pageUrl)
        sendResponse(result)
      } catch (error) {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : '执行填充失败。'
        } satisfies ExecuteFillResponse)
      }
    })()

    return true
  }

  if (message.type === 'autofill:scan') {
    void (async () => {
      try {
        if (!message.tabId) {
          throw new Error('缺少当前标签页 ID。')
        }

        const result = await runScanOnTab(message.tabId, message.profileId, message.pageUrl)
        sendResponse(result)
      } catch (error) {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : '扫描当前页面失败。'
        } satisfies ExecuteScanResponse)
      }
    })()

    return true
  }

  return false
})
