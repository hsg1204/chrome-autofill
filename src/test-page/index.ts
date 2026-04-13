import { fillPageInTab, scanPageForFields } from '../content/fill'
import type { ExecuteFillResponse, ExecuteScanResponse, Profile, SiteRule } from '../shared/schema'

const formFields = Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
const output = document.querySelector<HTMLElement>('#output')
const resetButton = document.querySelector<HTMLButtonElement>('#resetButton')
const inspectButton = document.querySelector<HTMLButtonElement>('#inspectButton')

const initialState = new Map<string, string | boolean>()
for (const field of formFields) {
  if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
    initialState.set(field.id || `${field.name}:${field.value}`, field.checked)
  } else {
    initialState.set(field.id || field.name, field.value)
  }
}

function snapshot(): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {}

  for (const field of formFields) {
    const key = field.id || field.name || field.tagName.toLowerCase()
    if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
      result[key] = field.checked
    } else {
      result[key] = field.value
    }
  }

  return result
}

function renderSnapshot(): void {
  if (!output) return
  output.textContent = JSON.stringify(snapshot(), null, 2)
}

resetButton?.addEventListener('click', () => {
  for (const field of formFields) {
    const key = field.id || (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio') ? `${field.name}:${field.value}` : field.name)
    const initialValue = initialState.get(key)

    if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio')) {
      field.checked = Boolean(initialValue)
    } else if (typeof initialValue === 'string') {
      field.value = initialValue
    }
  }

  renderSnapshot()
})

inspectButton?.addEventListener('click', () => {
  renderSnapshot()
})

chrome.runtime.onMessage.addListener((message: { type?: string; pageUrl?: string; payload?: { profile: Profile; siteRules: SiteRule[] } }, _sender, sendResponse) => {
  if ((message.type !== 'autofill:run-test-page' && message.type !== 'autofill:scan-test-page') || message.pageUrl !== window.location.href || !message.payload) {
    return false
  }

  if (message.type === 'autofill:run-test-page') {
    const result = fillPageInTab(message.payload) as ExecuteFillResponse
    sendResponse(result)
    renderSnapshot()
    return true
  }

  const result = scanPageForFields(message.payload.profile, message.payload.siteRules) as ExecuteScanResponse
  sendResponse(result)
  return true
})

renderSnapshot()
