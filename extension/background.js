// Background service worker: just relays "toggle the menu" from the toolbar
// button / keyboard shortcut to the content script in the active tab.

chrome.action.onClicked.addListener((tab) => {
  if (tab.id && /(^|\.)pokesurvivor\.com$/.test(new URL(tab.url || 'about:blank').hostname)) {
    chrome.tabs.sendMessage(tab.id, { type: 'ps-cheat:toggle' }).catch(() => {});
  }
});

chrome.commands.onCommand.addListener((cmd) => {
  if (cmd !== 'toggle-menu') return;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'ps-cheat:toggle' }).catch(() => {});
  });
});
