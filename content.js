// GitHub Star Notes - Content Script

const STORAGE_KEY_PREFIX = 'github_star_note_';

let tooltip = null;

let initialized = false;

const createTooltip = () => {
  const el = document.createElement('div');
  el.className = 'github-star-note-tooltip';

  Object.assign(el.style, {
    position: 'fixed',
    backgroundColor: '#333',
    color: 'white',
    padding: '8px',
    borderRadius: '4px',
    fontSize: '12px',
    zIndex: '2147483647',
    boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
    pointerEvents: 'none',
    display: 'none'
  });

  document.body.appendChild(el);
  //console.log('create', el);
  return el;
};

const showTooltip = (element, text) => {
  if (!tooltip) tooltip = createTooltip();

  tooltip.textContent = text;
  tooltip.style.display = 'block';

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

const isAllowedPage = () => {
  const url = window.location.href;
  return (
    url.includes('github.com/KKTQawa?tab=stars') ||
    url.includes('github.com/stars/KKTQawa/lists/')
  );
};

const init = () => {
  if (initialized) return;
  initialized = true;

  if (!isAllowedPage()) return;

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

    const storageKey = STORAGE_KEY_PREFIX + repoName;
    const note = await chrome.storage.local.get(storageKey);
    const noteText = note[storageKey] || '点击右键编辑说明文字';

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

  document.addEventListener('contextmenu', async (e) => {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const el = target.closest('h3 a, .repo a, .d-inline-block');
    if (!el) return;

    const { repoName } = getProjectInfo(el);
    if (!repoName) return;

    e.preventDefault();

    const storageKey = STORAGE_KEY_PREFIX + repoName;
    const result = await chrome.storage.local.get(storageKey);
    const currentNote = result[storageKey] || '';

    const dialog = document.createElement('div');
    Object.assign(dialog.style, {
      position: 'fixed',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      backgroundColor: 'white',
      padding: '20px',
      borderRadius: '8px',
      boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
      zIndex: '10001',
      minWidth: '300px'
    });

    dialog.innerHTML = `
      <h3 style="margin-top: 0;">编辑说明文字</h3>
      <p>项目: ${repoName}</p>
      <textarea id="${STORAGE_KEY_PREFIX}-note" style="width:100%;height:100px;">${currentNote}</textarea>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:10px;">
        <button id="${STORAGE_KEY_PREFIX}-cancel">取消</button>
        <button id="${STORAGE_KEY_PREFIX}-save">保存</button>
      </div>
    `;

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