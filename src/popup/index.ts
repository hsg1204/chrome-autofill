import type { ExecuteFillResponse, ExecuteScanResponse, FillResult } from '../shared/schema'
import { getStoredData } from '../shared/storage'

const profileSelect = document.querySelector<HTMLSelectElement>('#profileSelect')
const fillButton = document.querySelector<HTMLButtonElement>('#fillButton')
const scanButton = document.querySelector<HTMLButtonElement>('#scanButton')
const optionsButton = document.querySelector<HTMLButtonElement>('#optionsButton')
const testPageButton = document.querySelector<HTMLButtonElement>('#testPageButton')
const status = document.querySelector<HTMLDivElement>('#status')
const resultList = document.querySelector<HTMLUListElement>('#resultList')

let lastResult: FillResult | null = null

function setStatus(message: string): void {
  if (status) status.textContent = message
}

function renderTextItems(lines: string[]): void {
  if (!resultList) return
  resultList.innerHTML = ''

  for (const line of lines) {
    const li = document.createElement('li')
    li.textContent = line
    resultList.appendChild(li)
  }
}

function renderResult(result: FillResult): void {
  renderTextItems(result.items.map((item) => `${item.fieldKey}：${item.status}（${item.reason}）`))
}

async function getCurrentTab(): Promise<chrome.tabs.Tab> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
  const tab = tabs[0]
  if (!tab?.id) throw new Error('未找到当前活动标签页')
  return tab
}

async function runFill(profileId: string): Promise<ExecuteFillResponse> {
  const tab = await getCurrentTab()
  return chrome.runtime.sendMessage({ type: 'autofill:run', profileId, tabId: tab.id, pageUrl: tab.url }) as Promise<ExecuteFillResponse>
}

async function runScan(profileId: string): Promise<ExecuteScanResponse> {
  const tab = await getCurrentTab()
  return chrome.runtime.sendMessage({ type: 'autofill:scan', profileId, tabId: tab.id, pageUrl: tab.url }) as Promise<ExecuteScanResponse>
}

async function loadProfiles(): Promise<void> {
  if (!profileSelect) return

  const data = await getStoredData()
  profileSelect.innerHTML = ''

  for (const profile of data.profiles.filter((item) => item.enabled)) {
    const option = document.createElement('option')
    option.value = profile.id
    option.textContent = profile.name
    profileSelect.appendChild(option)
  }

  const selectedId = data.preferences.defaultProfileId ?? data.profiles[0]?.id ?? ''
  profileSelect.value = selectedId
  setStatus('已准备好，可对当前页面执行填充或扫描。')
}

fillButton?.addEventListener('click', async () => {
  if (!profileSelect?.value) {
    setStatus('请先选择一份资料。')
    return
  }

  setStatus('正在填充当前页面...')
  fillButton.disabled = true

  try {
    const response = await runFill(profileSelect.value)
    if (!response.ok || !response.result) {
      throw new Error(response.error ?? '填充失败')
    }

    lastResult = response.result
    renderResult(response.result)

    const filledCount = response.result.items.filter((item) => item.status === '已填充').length
    const skippedCount = response.result.items.filter((item) => item.status === '已跳过').length
    setStatus(`填充完成：已填充 ${filledCount} 项，已跳过 ${skippedCount} 项。`)
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '填充当前页面失败。')
    if (resultList) resultList.innerHTML = ''
  } finally {
    fillButton.disabled = false
  }
})

scanButton?.addEventListener('click', async () => {
  if (!profileSelect?.value) {
    setStatus('请先选择一份资料。')
    return
  }

  setStatus('正在扫描当前页面字段...')
  scanButton.disabled = true

  try {
    const response = await runScan(profileSelect.value)
    if (!response.ok || !response.result) {
      throw new Error(response.error ?? '扫描当前页面失败。')
    }

    const preview = response.result.fields.slice(0, 8).map((field) => `${field.suggestedFieldKey} -> ${field.selector}`)
    renderTextItems(preview.length ? preview : ['未扫描到可填写字段。'])
    setStatus(`扫描完成：共发现 ${response.result.fields.length} 个可填写字段，已生成规则草稿，正在打开设置页。请检查并保存。`)
    await chrome.runtime.openOptionsPage()
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '扫描当前页面失败。')
    if (resultList) resultList.innerHTML = ''
  } finally {
    scanButton.disabled = false
  }
})

optionsButton?.addEventListener('click', () => {
  chrome.runtime.openOptionsPage().catch(() => undefined)
})

testPageButton?.addEventListener('click', async () => {
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('src/test-page/index.html') })
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '打开测试页面失败。')
  }
})

void loadProfiles().catch((error) => {
  setStatus(error instanceof Error ? error.message : '加载资料失败。')
})
