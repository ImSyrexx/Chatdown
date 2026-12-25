// The popup and the page button do the export themselves: a service worker has no
// URL.createObjectURL. The worker only opens the popup for the "All chats…" menu item.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'open-popup-bulk-mode') void openBulkMode();
});

async function openBulkMode() {
  await chrome.storage.local.set({ pendingBulkMode: true });
  try {
    await chrome.action.openPopup();
  } catch {
    // Chrome can refuse. Then the popup shows all chats when the user opens it
  }
}
