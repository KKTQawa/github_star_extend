# GitHub Star Notes

为 GitHub Star 项目添加自定义说明文字的 Edge 浏览器扩展，旨在消除解决大量 star 项目的遗忘和管理问题。

## 示例

<div style="display: flex; gap: 10px;">
  <img src="./resources/show1.png" style="width: 48%;" />
  <img src="./resources/show2.png" style="width: 48%;" />
</div>

## 功能

- 在 star 列表页面，鼠标悬停在项目标题上时显示自定义说明  
- 右键点击项目标题即可编辑说明文字  

## 说明

- 每个 GitHub 用户分开存储，也就是说对于每个 star 项目，存储键值为  
  `github_star_note_${username}_${repoName}`，而 `username` 会从当前页面 URL 中自动解析  
- 目前只测试了 Edge 浏览器，只支持本地存储

### 获取存储数据

#### 方法一：
使用levelDB工具读取`C:\Users\<用户名>\AppData\Local\Microsoft\Edge\User Data\Default\Local Extension Settings\<扩展ID>`或者`C:\Users\<用户名>\AppData\Local\Google\Chrome\User Data\Default\Local Extension Settings\<扩展ID>` 

#### 方法二：
打开浏览器控制台(F12)并选择层级top标签卡为‘Github Star Notes',然后复制粘贴以下代码:
```javascript
// 读取 chrome.storage.local 中所有数据
chrome.storage.local.get(null, function(items) {
    // 过滤出 github_star_note_ 开头的键
    const githubStarNotes = {};
    for (const key in items) {
        if (key.startsWith('github_star_note_')) {
            githubStarNotes[key] = items[key];
        }
    }
    console.log(githubStarNotes);
});
```

#### 方法三：
使用DevTools(F12)的应用程序->扩展存储->本地存储查看

#### 方法四：
运行`python export2json.py --extension_id <扩展ID>`导出内容到data.json文件，默认extension_id参数为`eaimannnfglpdokjffikjpcdeljbjhfi`，同时将对应的LevelDB文件也复制到当前目录作为备份。

## 安装

### 方式一：源码安装

1. 克隆或下载本仓库到本地  
2. 打开 Edge 浏览器，进入 `edge://extensions/` (扩展管理页面)，打开开发人员模式
3. 点击 `加载已解压的扩展程序` 按钮导入 /plugin 目录  

### 方式二：
[获取扩展](
https://microsoftedge.microsoft.com/addons/detail/ehfafmfaphpgnckbgifmmmlmbimlhffi)

## 其他

~~虽然十分简陋~~，但是已经是可以使用的状态了，并且作者本人也在用，后续会持续完善。