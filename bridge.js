// Runs in the extension's isolated world. Scripts in the page's MAIN world
// cannot call chrome.runtime.getURL, so hand them the extension's base URL
// (used to fetch the bundled dictionary) through a data attribute.
document.documentElement.dataset.roggerExtBase = chrome.runtime.getURL("");
