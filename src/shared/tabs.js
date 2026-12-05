/** Opens an extension page in a new tab, or focuses an existing tab for that page. */
export async function openExtensionTab(path) {
  const url = chrome.runtime.getURL(path);
  const existing = await chrome.tabs.query({ url }).catch(() => []);
  if (existing[0]?.id != null) {
    await chrome.tabs.update(existing[0].id, { active: true });
    if (existing[0].windowId != null) {
      await chrome.windows.update(existing[0].windowId, { focused: true }).catch(() => {});
    }
    return existing[0];
  }
  return chrome.tabs.create({ url });
}
