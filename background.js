import { Keeper } from "./engine.js";
import { ALARM_NAME } from "./core.js";
import { createDevReloader, createPortHub } from "./router.js";

const keeper = new Keeper(chrome);
let tail = Promise.resolve();
let ready = false;

function enqueue(operation) {
  const result = tail.then(async () => {
    if (!ready) {
      await keeper.init();
      ready = true;
    }
    return operation();
  });
  tail = result.catch(async () => {
    ready = false;
    console.error("[Tab Keeper] 操作失败，已中止本轮；归档记录保留。");
  });
  return result;
}

function background(operation) {
  enqueue(operation).catch(() => {});
}

const hub = createPortHub({ api: chrome, enqueue, keeper });
const devReloader = createDevReloader({ api: chrome });

chrome.runtime.onConnect.addListener(port => {
  hub.attachPort(port);
  devReloader.check().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || sender.tab?.incognito) return false;
  if (message?.type === "openSidePanel") {
    hub.openSidePanelImmediate(sender).then(
      data => sendResponse({ ok: true, data }),
      error => sendResponse({ ok: false, error: error.message || "打开原生侧栏失败，请重试。" })
    );
    return true;
  }
  enqueue(() => hub.handleAction(message, sender)).then(
    data => sendResponse({ ok: true, data }),
    error => sendResponse({ ok: false, error: error.message || "操作失败，请稍后重试。" })
  );
  return true;
});

chrome.action.onClicked.addListener(tab => {
  devReloader.check().catch(() => {});
  hub.toggleSurfaceForTab(tab);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "toggle-drawer") {
    hub.toggleSurfaceForTab(tab);
    return;
  }
  if (command === "toggle-pin") {
    background(async () => {
      await keeper.togglePin();
      hub.scheduleBroadcast();
    });
  }
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  devReloader.check().catch(() => {});
  const previous = keeper.activate(tabId, windowId);
  background(async () => {
    if (previous !== undefined) await keeper.touch(previous);
    await keeper.touch(tabId);
    hub.scheduleBroadcast();
  });
});

chrome.tabs.onUpdated.addListener((tabId, changes) => {
  if (changes.url) keeper.signal(tabId);
  background(async () => {
    await keeper.touch(tabId);
    hub.scheduleBroadcast();
  });
});

chrome.tabs.onCreated.addListener(tab => {
  keeper.signal(tab.id);
  background(async () => {
    await keeper.touch(tab.id);
    hub.scheduleBroadcast();
  });
});

chrome.tabs.onRemoved.addListener(tabId => {
  background(async () => {
    await keeper.removed(tabId);
    hub.scheduleBroadcast();
  });
});

for (const event of [chrome.tabs.onMoved, chrome.tabs.onAttached, chrome.tabs.onDetached]) {
  event?.addListener(() => hub.scheduleBroadcast());
}

chrome.tabGroups?.onRemoved?.addListener(group => {
  keeper.onTabGroupRemoved(group.id);
});

chrome.windows?.onFocusChanged?.addListener(windowId => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) {
    devReloader.check().catch(() => {});
  }
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_NAME) {
    devReloader.check().catch(() => {});
    background(async () => {
      await keeper.sweep();
      hub.scheduleBroadcast();
    });
  }
});

chrome.runtime.onStartup.addListener(() => {
  devReloader.check(true).catch(() => {});
  background(async () => {});
});
chrome.runtime.onInstalled.addListener(() => {
  devReloader.check(true).catch(() => {});
  background(async () => {});
});
devReloader.check(true).catch(() => {});
background(async () => {});
