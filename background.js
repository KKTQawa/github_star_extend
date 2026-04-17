// GitHub Star Notes - Background Script
// 处理context menu和storage操作

// 当安装扩展时
chrome.runtime.onInstalled.addListener(() => {
  console.log('GitHub Star Notes extension installed');
});

// 监听来自content script的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getNote') {
    const storageKey = `github_star_note_${request.repoName}`;
    chrome.storage.local.get(storageKey, (result) => {
      console.log("send response", result[storageKey] || '')
      sendResponse({ note: result[storageKey] || '' });
    });
    return true; // 保持消息通道打开
  }
});

// 创建context menu（可选，如果需要全局菜单）
// chrome.runtime.onInstalled.addListener(() => {
//   chrome.contextMenus.create({
//     id: 'editGithubStarNote',
//     title: '编辑GitHub Star说明文字',
//     contexts: ['all']
//   });
// });

// chrome.contextMenus.onClicked.addListener((info, tab) => {
//   if (info.menuItemId === 'editGithubStarNote') {
//     // 发送消息到content script
//     chrome.tabs.sendMessage(tab.id, {
//       action: 'openEditDialog'
//     });
//   }
// });