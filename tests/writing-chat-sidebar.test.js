"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const indexSrc = fs.readFileSync(path.join(ROOT, "Index.html"), "utf8");
const clientSrc = fs.readFileSync(path.join(ROOT, "Client.html"), "utf8");
const bindSrc = fs.readFileSync(path.join(ROOT, "scripts", "bind-events.html"), "utf8");

function extractFunction(src, name) {
  const marker = "function " + name + "(";
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("Missing function: " + name);
  const brace = src.indexOf("{", start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("Unclosed function: " + name);
}

let passed = 0;
let failed = 0;
function log(name, ok) {
  if (ok) passed++;
  else failed++;
  console.log((ok ? "PASS" : "FAIL") + ": " + name);
}

const writingPanelStart = indexSrc.indexOf('id="writingCodexPanel"');
const writingPanelEnd = indexSrc.indexOf('id="planInfoPanelSidebar"', writingPanelStart);
const writingPanel = indexSrc.slice(writingPanelStart, writingPanelEnd);
const tabIds = [
  "writingSidebarTabChapters",
  "writingSidebarTabCodex",
  "writingSidebarTabChats",
  "writingSidebarTabSnippets"
];
log("the Writing sidebar has Chapters, Codex, Chats, and Snippets tabs in order",
  writingPanelStart >= 0 && writingPanelEnd > writingPanelStart &&
  tabIds.every((id) => writingPanel.includes('id="' + id + '"')) &&
  tabIds.map((id) => writingPanel.indexOf('id="' + id + '"')).every((position, index) =>
    index === 0 || position > writingPanel.indexOf('id="' + tabIds[index - 1] + '"')));
log("Writing exposes separate chat and snippet lists with New actions",
  writingPanel.includes('id="writingChatsView"') &&
  writingPanel.includes('id="writingChatList"') &&
  writingPanel.includes('id="writingChatNewButton"') &&
  writingPanel.includes('id="writingSnippetsView"') &&
  writingPanel.includes('id="writingSnippetList"') &&
  writingPanel.includes('id="writingSnippetNewButton"'));
log("the chat popup hosts the existing AI chat container and has a close control",
  /id="chatModal"[\s\S]*?id="chatModalContentSlot"/.test(indexSrc) &&
  /id="mainTabContentChat"[\s\S]*?id="chatContainer"[\s\S]*?id="chatInput"[\s\S]*?id="chatSendButton"/.test(indexSrc) &&
  /chatModalContentSlot\.appendChild\(el\.chatContainer\)/.test(clientSrc) &&
  /chatModalCloseButton/.test(bindSrc));

const writingWorkspace = { sidebarTab: "chapters" };
const tabState = {};
function makeTab() {
  return { classList: { active: false, toggle: function (_, value) { this.active = !!value; } } };
}
const tabCalls = [];
const sidebarTabs = {
  writingSidebarTabChapters: makeTab(),
  writingSidebarTabCodex: makeTab(),
  writingSidebarTabChats: makeTab(),
  writingSidebarTabSnippets: makeTab(),
  writingChaptersView: { hidden: false },
  writingCodexView: { hidden: false },
  writingChatsView: { hidden: true },
  writingSnippetsView: { hidden: true },
  chatModal: null,
  snippetModal: null
};
const setSidebarTab = new Function(
  "appState", "el", "renderChatList", "loadSnippets", "closeWritingChatModal_", "closeSnippetDetail",
  extractFunction(clientSrc, "setWritingWorkspaceSidebarTab") + "\nreturn setWritingWorkspaceSidebarTab;"
)({ writingWorkspace }, sidebarTabs,
  () => tabCalls.push("render chats"),
  () => tabCalls.push("load snippets"),
  () => tabCalls.push("close chat"),
  () => tabCalls.push("close snippet"));
setSidebarTab("chats");
const chatsTabWorks = writingWorkspace.sidebarTab === "chats" &&
  !sidebarTabs.writingChatsView.hidden && sidebarTabs.writingCodexView.hidden &&
  sidebarTabs.writingSidebarTabChats.classList.active && tabCalls.indexOf("render chats") !== -1;
setSidebarTab("snippets");
log("Writing tab switches show and load Chats and Snippets",
  chatsTabWorks && writingWorkspace.sidebarTab === "snippets" &&
  !sidebarTabs.writingSnippetsView.hidden && sidebarTabs.writingSidebarTabSnippets.classList.active &&
  tabCalls.indexOf("load snippets") !== -1);

function makeParent() {
  return {
    children: [],
    appendChild: function (node) {
      if (node.parentNode) {
        const old = node.parentNode.children.indexOf(node);
        if (old >= 0) node.parentNode.children.splice(old, 1);
      }
      this.children.push(node);
      node.parentNode = this;
      var parent = this;
      this.children.forEach(function (child, index) { child.nextSibling = parent.children[index + 1] || null; });
      return node;
    },
    insertBefore: function (node, next) {
      if (node.parentNode) {
        const old = node.parentNode.children.indexOf(node);
        if (old >= 0) node.parentNode.children.splice(old, 1);
      }
      const index = next ? this.children.indexOf(next) : -1;
      this.children.splice(index < 0 ? this.children.length : index, 0, node);
      node.parentNode = this;
      var parent = this;
      this.children.forEach(function (child, childIndex) { child.nextSibling = parent.children[childIndex + 1] || null; });
      return node;
    }
  };
}
const home = makeParent();
const slot = makeParent();
const chatContainer = { parentNode: null, nextSibling: null };
const sibling = { parentNode: null, nextSibling: null };
home.appendChild(chatContainer);
home.appendChild(sibling);
const modalClasses = {};
const modalAttrs = {};
const popupCalls = [];
const chatPopup = {
  classList: {
    add: function (name) { modalClasses[name] = true; },
    remove: function (name) { delete modalClasses[name]; },
    contains: function (name) { return !!modalClasses[name]; }
  },
  setAttribute: function (key, value) { modalAttrs[key] = value; },
  style: {}
};
const popupTitle = { textContent: "" };
const popupAppState = { activeChatId: "chat-1", _chatModalOpenedAt: 0 };
const popupEl = {
  chatModal: chatPopup,
  chatModalContentSlot: slot,
  chatContainer: chatContainer,
  mainTabContentChat: home,
  chatModalTitle: popupTitle
};
const popupApi = new Function(
  "appState", "el", "getActiveChat", "selectChat", "updateWritingChatModalTitle_",
  "positionWritingChatModal_", "renderChatMessages", "updateChatContextSize",
  "var _writingChatModalHomeParent_ = null; var _writingChatModalHomeNextSibling_ = null;\n" +
  extractFunction(clientSrc, "openWritingChatModal_") + "\n" +
  extractFunction(clientSrc, "closeWritingChatModal_") +
  "\nreturn { open: openWritingChatModal_, close: closeWritingChatModal_ };"
)(
  popupAppState,
  popupEl,
  () => ({ id: "chat-1", name: "Draft Chat" }),
  (id) => { popupAppState.activeChatId = id; },
  () => { popupTitle.textContent = "Draft Chat"; popupCalls.push("title"); },
  () => popupCalls.push("position"),
  () => popupCalls.push("render messages"),
  () => popupCalls.push("context size")
);
const anchor = {};
const opened = popupApi.open("chat-1", anchor);
const movedToPopup = opened && chatContainer.parentNode === slot && modalClasses["is-open"] && modalAttrs["aria-hidden"] === "false";
popupApi.close();
log("selecting a Writing chat opens the existing chat UI in the popup and restores it on close",
  movedToPopup && chatContainer.parentNode === home && home.children[0] === chatContainer &&
  modalAttrs["aria-hidden"] === "true" && popupCalls.indexOf("render messages") !== -1);

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed) process.exit(1);
