import { loadRanking, makeFeed, publishFeed, verifyPublisher } from './feed.js';

const $ = (selector) => document.querySelector(selector);
const editor = $('#editor');
const links = new Map();
const list = $('#links');
const paste = $('#paste');
const files = $('#files');
const importStatus = $('#import-status');
const publishStatus = $('#publish-status');
const publish = $('#publish');
let busy = false;
let token = '';
let pending;

const login = $('#login');
const loginButton = login.querySelector('button');
login.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginButton.disabled = true;
  const value = login.elements.token.value.trim();
  login.elements.token.value = '';
  $('#login-status').textContent = '正在验证 GitHub 权限…';
  try {
    if (!value.startsWith('github_pat_')) throw new Error('请输入 GitHub 细粒度个人访问令牌。');
    await verifyPublisher(value);
    token = value;
    login.hidden = true;
    editor.hidden = false;
    $('#admin-nav').hidden = false;
    $('#logout').hidden = false;
    editor.elements.name.focus();
  } catch (error) {
    $('#login-status').textContent = error.message || '登录失败，请重试。';
    login.elements.token.focus();
  } finally {
    loginButton.disabled = false;
  }
});

function make(tag, properties = {}) {
  return Object.assign(document.createElement(tag), properties);
}

function marks(field, caption) {
  const controls = make('div', { className: 'actions' });
  const choices = make('div', { className: 'marks' });
  const boxes = Array.from({ length: 18 }, (_, i) => {
    const label = make('label', { className: 'mark' });
    const box = make('input', { type: 'checkbox', value: String(i + 1) });
    label.append(box, make('span', { textContent: String(i + 1) + '号' }));
    choices.append(label);
    return box;
  });
  for (const [label, checked] of [['全选 1–18 号', true], ['清空', false]]) {
    const button = make('button', { type: 'button', textContent: label });
    button.onclick = () => { for (const box of boxes) box.checked = checked; };
    controls.append(button);
  }
  field.append(make('legend', { textContent: caption }), controls, choices);
  return () => boxes.filter((box) => box.checked).map((box) => Number(box.value));
}

const taskMarks = marks($('#task-marks'), '任务编号');

function addURL(value) {
  if (!/^https?:\/\//i.test(value) || value.length > 2048 || /\s|[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('需要 HTTP 或 HTTPS 链接');
  }
  const url = new URL(value);
  if (url.href.length > 2048 || url.username || url.password || !url.hostname) throw new Error('链接地址无效');
  if (links.has(url.href)) return false;
  if (links.size >= 200) throw new Error('一个任务最多 200 条链接');
  const item = make('article', { className: 'link' });
  const heading = make('div', { className: 'link-heading' });
  const remove = make('button', { type: 'button', textContent: '移除' });
  remove.setAttribute('aria-label', '移除链接 ' + url.href);
  remove.onclick = () => { links.delete(url.href); item.remove(); };
  heading.append(make('span', { className: 'link-url', textContent: url.href }), remove);
  const field = make('fieldset');
  const selected = marks(field, '链接编号');
  item.append(heading, field);
  links.set(url.href, selected);
  list.append(item);
  return true;
}

function importText() {
  const values = paste.value.trim().split(/\s+/u).filter(Boolean);
  let added = 0;
  const invalid = [];
  for (const value of values) {
    try { if (addURL(value)) added++; }
    catch { invalid.push(value); }
  }
  paste.value = invalid.join('\n');
  if (values.length) {
    importStatus.textContent = invalid.length
      ? '已添加 ' + added + ' 条，' + invalid.length + ' 条未导入，请检查输入或任务容量。'
      : '已添加 ' + added + ' 条链接，重复链接已合并。';
  }
  return invalid.length === 0;
}

async function scan(file) {
  if (!file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) {
    throw new Error('请选择不超过 12 MB 的图片');
  }
  if (typeof window.jsQR !== 'function') throw new Error('二维码识别组件未加载，请刷新');
  const source = URL.createObjectURL(file);
  try {
    const image = make('img', { src: source });
    await image.decode();
    const canvas = make('canvas');
    const maxEdge = Math.max(image.naturalWidth, image.naturalHeight);
    const scale = Math.min(1, 2100 / maxEdge);
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const qr = window.jsQR(data, canvas.width, canvas.height);
    if (!qr?.data) throw new Error('未找到可读二维码');
    return qr.data.trim();
  } finally {
    URL.revokeObjectURL(source);
  }
}

$('#add').onclick = importText;
files.addEventListener('change', async () => {
  const batch = Array.from(files.files);
  files.value = '';
  if (!batch.length || busy) return;
  if (batch.length > 9) {
    importStatus.textContent = '每次最多选择 9 张图片，请重新选择。';
    return;
  }
  busy = true;
  files.disabled = publish.disabled = true;
  let added = 0;
  const failures = [];
  try {
    for (const [i, file] of batch.entries()) {
      importStatus.textContent = '正在识别第 ' + (i + 1) + ' / ' + batch.length + ' 张图片…';
      try { if (addURL(await scan(file))) added++; }
      catch (error) { failures.push(file.name + '（' + error.message + '）'); }
    }
    importStatus.textContent = '识别完成，新增 ' + added + ' 条链接。' + (failures.length ? '未导入：' + failures.join('、') : '');
  } finally {
    busy = false;
    files.disabled = publish.disabled = false;
  }
});

editor.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!token || busy) return;
  if (!importText()) {
    publishStatus.textContent = '请处理未导入的链接。';
    paste.focus();
    return;
  }
  if (!links.size) {
    publishStatus.textContent = '请至少添加一条链接。';
    paste.focus();
    return;
  }
  const payload = {
    name: editor.elements.name.value,
    requiresKey: editor.elements.requiresKey.checked,
    marks: taskMarks(),
    links: Array.from(links, ([url, selected]) => ({ url, marks: selected() })),
  };
  busy = true;
  const controls = Array.from(editor.elements).filter((item) => item.matches('input, textarea, button'));
  for (const item of controls) item.disabled = true;
  $('#logout').disabled = true;
  publishStatus.textContent = '正在发布…';
  try {
    const draft = JSON.stringify(payload);
    if (pending?.draft !== draft) pending = { draft, ...await makeFeed(payload) };
    const { feed, key } = pending;
    await publishFeed(token, feed);
    const { task } = feed;
    pending = undefined;
    editor.hidden = true;
    $('#published-summary').textContent = task.name + ' · ' + task.linkCount + ' 条链接';
    $('#key').value = key || '';
    $('#key-panel').hidden = !key;
    $('#result').hidden = false;
    $('#next').focus();
  } catch (error) {
    publishStatus.textContent = error.message || '发布失败，请重试。';
  } finally {
    busy = false;
    for (const item of controls) item.disabled = false;
    $('#logout').disabled = false;
  }
});

$('#copy').onclick = async () => {
  const key = $('#key');
  try {
    await navigator.clipboard.writeText(key.value);
    $('#copy-status').textContent = '已复制';
  } catch {
    key.focus();
    key.select();
    $('#copy-status').textContent = '已选中，请手动复制。';
  }
};
$('#next').onclick = () => {
  editor.reset();
  list.replaceChildren();
  links.clear();
  $('#result').hidden = true;
  $('#published-summary').textContent = '';
  $('#key').value = '';
  $('#copy-status').textContent = '';
  importStatus.textContent = publishStatus.textContent = '';
  editor.hidden = false;
  editor.elements.name.focus();
};
$('#logout').onclick = () => { token = ''; pending = undefined; location.reload(); };

const ota = $('#ota');
const updateChannels = [
  ['macos-arm64', 'macOS · Apple 芯片'],
  ['macos-x86_64', 'macOS · Intel'],
  ['windows-x64', 'Windows x64'],
  ['android-universal', 'Android 通用 APK'],
];
$('#nav-task').onclick = () => {
  ota.hidden = ranking.hidden = true;
  if ($('#published-summary').textContent) $('#result').hidden = false;
  else editor.hidden = false;
};
$('#nav-ota').onclick = () => {
  editor.hidden = $('#result').hidden = ranking.hidden = true;
  ota.hidden = false;
  refreshUpdates();
};
$('#refresh-updates').onclick = refreshUpdates;

async function refreshUpdates() {
  const button = $('#refresh-updates');
  if (button.disabled) return;
  button.disabled = true;
  const status = $('#ota-status');
  const container = $('#ota-announcements');
  status.textContent = '正在读取公告…';
  try {
    const results = await Promise.allSettled(updateChannels.map(async ([id]) => {
      const response = await fetch('./updates/' + id + '.json?check=' + Date.now(), { cache: 'no-store' });
      if (!response.ok) throw new Error('公告读取失败');
      return response.json();
    }));
    container.replaceChildren();
    for (const [index, result] of results.entries()) {
      const entry = make('article', { className: 'card stack' });
      entry.append(make('h3', { textContent: updateChannels[index][1] }));
      if (result.status === 'rejected') {
        entry.append(make('p', { textContent: '暂时无法读取此渠道。' }));
      } else if (result.value === null) {
        entry.append(make('p', { textContent: '该渠道暂未发布更新。' }));
      } else {
        const item = result.value;
        const time = new Date(item.publishedAt);
        entry.append(
          make('p', { textContent: '发布版本 ' + item.version + ' · 最低系统 ' + item.minimumSystemVersion }),
          make('p', { className: 'muted', textContent: '发布时间 ' +
            (Number.isNaN(time.valueOf()) ? '未记录' : time.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })) }),
          make('strong', { textContent: '更新说明' }),
          make('p', { className: 'release-notes', textContent: item.notes?.trim() || '该版本暂无更新说明。' }),
        );
      }
      container.append(entry);
    }
    status.textContent = '可提醒用户到 App 的「设置 → 软件更新」检查对应渠道。';
  } finally {
    button.disabled = false;
  }
}

const ranking = $('#ranking');
const rankingAccess = $('#ranking-access');
const rankingStatus = $('#ranking-status');
const table = $('#ranking-table');
let rankingCredential = '';
$('#nav-ranking').onclick = () => {
  editor.hidden = $('#result').hidden = ota.hidden = true;
  ranking.hidden = false;
};

rankingAccess.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!token) return;
  const submitted = rankingAccess.elements.credential.value.trim();
  rankingAccess.elements.credential.value = '';
  const button = rankingAccess.querySelector('button');
  button.disabled = true;
  rankingStatus.textContent = '正在读取私有排行榜…';
  table.hidden = true;
  try {
    const rows = await loadRanking(submitted || rankingCredential || token);
    if (submitted) rankingCredential = submitted;
    const body = table.querySelector('tbody');
    body.replaceChildren();
    for (const [index, row] of rows.entries()) {
      const line = make('tr');
      for (const value of [index + 1, row.nickname, row.checkIns, row.comments, row.reposts, row.posts, row.total]) {
        line.append(make('td', { textContent: String(value) }));
      }
      body.append(line);
    }
    table.hidden = !rows.length;
    rankingStatus.textContent = rows.length ? '已刷新 · ' + rows.length + ' 个 App 账号' : '还没有设备上传排行榜。';
  } catch (error) {
    rankingStatus.textContent = error.message || '无法读取排行榜。';
    rankingCredential = '';
  } finally {
    button.disabled = false;
  }
});
