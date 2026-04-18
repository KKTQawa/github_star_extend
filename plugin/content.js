// GitHub Star Notes - Content Script

const STORAGE_KEY_PREFIX = 'github_star_note_';
let USERNAME = ''
let tooltip = null;

let initialized = false;

const createTooltip = () => {
  const el = document.createElement('div');
  el.className = 'github-star-note-tooltip';

  Object.assign(el.style, {
    position: 'fixed',
    backgroundColor: 'rgba(50, 50, 50, 0.95)',
    color: '#fff',
    padding: '10px 14px',
    borderRadius: '6px',
    fontSize: '16px',
    fontFamily: 'Segoe UI, Arial, sans-serif',
    zIndex: '2147483647',
    boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
    pointerEvents: 'none',
    display: 'none',
    transition: 'opacity 0.2s ease, transform 0.2s ease',
    opacity: '0',
     whiteSpace: 'pre-wrap'
  });

  document.body.appendChild(el);
  //console.log('create', el);
  return el;
};

const showTooltip = (element, text) => {
  if (!tooltip) tooltip = createTooltip();

  tooltip.textContent = text;
  tooltip.style.display = 'block';
  tooltip.style.opacity = '1';

  const rect = element.getBoundingClientRect();

  requestAnimationFrame(() => {
    const w = tooltip.offsetWidth;
    const h = tooltip.offsetHeight;

    tooltip.style.left = `${rect.left + rect.width / 2 - w / 2}px`;
    tooltip.style.top = `${rect.top - h - 10}px`;
  });
  //console.log('tooltip', tooltip);
};

const hideTooltip = () => {
  if (tooltip) tooltip.style.display = 'none';
};

const getProjectInfo = (element) => {

  const container = element.closest('.d-inline-block');
  //console.log('container', container);
  const link = container?.querySelector('a[href]') || element.querySelector?.('a[href]');

  if (!link) return { repoName: '', repoUrl: '' };

  const href = link.getAttribute('href');
  const href2 = link.href;
  // console.log('href', href);
  // console.log('href2', href2);
  const match = href.match(/^\/([^\/]+)\/([^\/]+)/);
  if (!match) return { repoName: '', repoUrl: href };

  return {
    repoName: `${match[1]} / ${match[2]}`,
    repoUrl: href2
  };
};

function parseUsernameFromUrl() {
  const url = window.location.href;

  // 第一种形式：/USERNAME?tab=stars
  let match = url.match(/^https:\/\/github\.com\/([^\/?]+)\?tab=stars/);
  if (match) return match[1];

  // 第二种形式：/stars/USERNAME/lists/
  match = url.match(/^https:\/\/github\.com\/stars\/([^\/]+)\/lists\//);
  if (match) return match[1];

  return null; // 未匹配
}

const isAllowedPage = () => {
  const url = window.location.href;

  // return (
  //   url.includes('github.com/*?tab=stars') ||
  //   url.includes('github.com/stars/*/lists/')
  // );
  return (
    /^https:\/\/github\.com\/[^\/?]+\?tab=stars/.test(url) ||
    /^https:\/\/github\.com\/stars\/[^\/]+\/lists\//.test(url)
  );
};

const init = () => {
  if (initialized) return;
  initialized = true;

  if (!isAllowedPage()) {
    //console.log('not allowed page');
    return;
  }

  USERNAME = parseUsernameFromUrl();
  //console.log('parsed username', USERNAME);

  document.addEventListener('mouseenter', async (e) => {

    const target = e.target;
    if (!(target instanceof Element)) return;

    // const frame = document.querySelector('#user-profile-frame');
    // if (!frame) return;

    // if (!frame.contains(target)){
    //   console.log('target not in frame');
    //   return;
    // } 

    const el = target.closest('.d-inline-block');
    if (!el) return;

    //console.log('el', el);

    const { repoName } = getProjectInfo(el);
    if (!repoName) {
      //console.log('repoName is empty');
      return;
    }

    const storageKey = STORAGE_KEY_PREFIX + USERNAME + '_' + repoName;
    const note = await chrome.storage.local.get(storageKey);
    const noteText = note[storageKey];
    if (noteText)
      showTooltip(el, noteText);
    //console.log('showTooltip', noteText);
  }, true);

  document.addEventListener('mouseleave', (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    // const frame = document.querySelector('#user-profile-frame');
    // if (!frame) return;

    // if (!frame.contains(target)) return;

    const el = target.closest('h3 a, .repo a, .d-inline-block');
    if (!el) return;

    hideTooltip();
    //console.log('hideTooltip');
  }, true);
  // 右键点击事件
  document.addEventListener('contextmenu', async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const el = target.closest('h3 a, .repo a, .d-inline-block');
    if (!el) return;

    const { repoName } = getProjectInfo(el);
    if (!repoName) return;

    e.preventDefault();

    const storageKey = STORAGE_KEY_PREFIX + USERNAME + '_' + repoName;
    const result = await chrome.storage.local.get(storageKey);
    const currentNote = result[storageKey] || '';

    const dialog = document.createElement('div');
    Object.assign(dialog.style, {
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%) scale(0.95)',
      backgroundColor: '#fff',
      padding: '25px 30px',
      borderRadius: '12px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
      zIndex: '10001',
      minWidth: '350px',
      fontFamily: 'Segoe UI, Arial, sans-serif',
      transition: 'transform 0.2s ease, opacity 0.2s ease'
    });

    // Inner HTML 改进，去掉内联事件
    dialog.innerHTML = `
  <h3 style="margin-top: 0; margin-bottom: 15px; font-size: 18px; font-weight: 600;">编辑说明文字</h3>
  <p style="margin-bottom: 10px;">项目: <strong>${repoName}</strong></p>
  <textarea id="${STORAGE_KEY_PREFIX}-note" style="
    width:100%;
    height:120px;
    padding:8px;
    border:1px solid #ccc;
    border-radius:6px;
    font-size:14px;
    font-family: inherit;
    resize: vertical;
    outline: none;
    transition: border-color 0.2s ease;
  ">${currentNote}</textarea>
  <div style="display:flex;justify-content:flex-end;gap:12px;margin-top:15px;">
    <button id="${STORAGE_KEY_PREFIX}-cancel" style="
      padding:6px 14px;
      border:none;
      border-radius:6px;
      background-color:#e0e0e0;
      cursor:pointer;
      transition: background-color 0.2s ease;
    ">取消</button>
    <button id="${STORAGE_KEY_PREFIX}-save" style="
      padding:6px 14px;
      border:none;
      border-radius:6px;
      background-color:#4CAF50;
      color:white;
      cursor:pointer;
      transition: background-color 0.2s ease;
    ">保存</button>
  </div>
`;

    // 绑定事件，替代内联事件
    const saveBtn = dialog.querySelector(`#${STORAGE_KEY_PREFIX}-save`);
    const cancelBtn = dialog.querySelector(`#${STORAGE_KEY_PREFIX}-cancel`);
    const textarea = dialog.querySelector(`#${STORAGE_KEY_PREFIX}-note`);

    // 保存按钮点击
    saveBtn.addEventListener('click', () => {
      const note = textarea.value;
      //console.log('保存的内容:', note);
      // 在这里加保存逻辑
      dialog.style.display = 'none';
    });

    // 取消按钮点击
    cancelBtn.addEventListener('click', () => {
      dialog.style.display = 'none';
    });

    // hover 效果用 JS 或 CSS
    saveBtn.addEventListener('mouseenter', () => { saveBtn.style.backgroundColor = '#45a049'; });
    saveBtn.addEventListener('mouseleave', () => { saveBtn.style.backgroundColor = '#4CAF50'; });

    cancelBtn.addEventListener('mouseenter', () => { cancelBtn.style.backgroundColor = '#d5d5d5'; });
    cancelBtn.addEventListener('mouseleave', () => { cancelBtn.style.backgroundColor = '#e0e0e0'; });


    document.body.appendChild(dialog);

    dialog.querySelector(`#${STORAGE_KEY_PREFIX}-cancel`).onclick = () => dialog.remove();

    dialog.querySelector(`#${STORAGE_KEY_PREFIX}-save`).onclick = async () => {
      const newNote = dialog.querySelector(`#${STORAGE_KEY_PREFIX}-note`).value;

      await chrome.storage.local.set({
        [storageKey]: newNote
      });

      dialog.remove();

      const msg = document.createElement('div');
      Object.assign(msg.style, {
        position: 'fixed',
        top: '20px',
        right: '20px',
        backgroundColor: '#28a745',
        color: 'white',
        padding: '10px 20px',
        borderRadius: '4px',
        zIndex: '10002'
      });

      msg.textContent = '说明文字已保存';
      document.body.appendChild(msg);

      setTimeout(() => msg.remove(), 3000);
    };
  }, true);
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}