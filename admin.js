import { createRankingInvite, loadRanking, loadTaskHistory, makeFeed, publishFeed, verifyPublisher } from './feed.js?v=20261202-ranking';
import { complaintCatalog, normalizeComplaintLink } from './complaint-catalog.js';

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
const loginButtons = [...login.querySelectorAll('button')];
login.addEventListener('submit', async (event) => {
  event.preventDefault();
  const rankingOnly = event.submitter?.value === 'ranking';
  for (const button of loginButtons) button.disabled = true;
  const value = login.elements.token.value.trim();
  login.elements.token.value = '';
  const status = $('#login-status');
  status.textContent = '正在验证 GitHub 权限…';
  try {
    if (!/^github_pat_[A-Za-z0-9_]+$/.test(value)) throw new Error('请输入 GitHub 细粒度个人访问令牌。');
    let publisher = false;
    if (!rankingOnly) {
      try {
        await verifyPublisher(value);
        publisher = true;
      } catch {
        // 单独授权给排行榜仓库的密钥也可从首页登录。
      }
    }
    if (publisher) {
      token = value;
      login.hidden = true;
      editor.hidden = false;
      $('#admin-nav').hidden = false;
      $('#logout').hidden = false;
      editor.elements.name.focus();
    } else {
      const rows = await loadRanking(value);
      setRankingSession(value);
      showRanking(false);
      renderRanking(rows);
    }
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message || '登录失败，请重试。';
    login.elements.token.focus();
  } finally {
    for (const button of loginButtons) button.disabled = false;
  }
});

function make(tag, properties = {}) {
  return Object.assign(document.createElement(tag), properties);
}

const choices = $('#task-choices');
const reasonField = $('#reason-field');
const reasonInput = editor.elements.reason;
for (const { number, category, reason } of complaintCatalog) {
  const label = make('label', { className: 'mark' });
  const radio = make('input', { type: 'radio', name: 'number', value: String(number), required: true });
  const caption = make('span');
  caption.append(make('strong', { textContent: number + ' 号' }), document.createTextNode(reason || category));
  label.append(radio, caption);
  choices.append(label);
}

function selectedTaskNumber() {
  return Number(editor.elements.number.value) || 0;
}

function catalogChoice(number) {
  return complaintCatalog.find((item) => item.number === number);
}

function updateReason() {
  const number = selectedTaskNumber();
  const choice = catalogChoice(number);
  const reasons = choice?.reasons || [];
  reasonInput.replaceChildren(make('option', {
    value: '', textContent: reasons.length ? '请选择任务默认原因' : '不设置具体原因',
  }));
  for (const reason of reasons) reasonInput.append(make('option', { value: reason, textContent: reason }));
  reasonField.hidden = !reasons.length;
  reasonInput.required = reasons.length > 0;
  reasonInput.value = choice?.reason || '';
  for (const link of links.values()) {
    if (!link.typeCustomized) {
      const previousChoice = catalogChoice(Number(link.typeInput.value));
      const previousReason = link.reasonInput.value;
      link.typeInput.value = number ? String(number) : '';
      const nextChoice = catalogChoice(number);
      link.reasonInput.value = nextChoice?.reasons?.includes(previousReason) ? previousReason : '';
      if (!previousChoice || previousChoice.number !== number) link.reasonInput.value = '';
    }
  }
  refreshLinkReasons();
}
choices.addEventListener('change', updateReason);

function refreshLinkReasons() {
  const taskNumber = selectedTaskNumber();
  for (const link of links.values()) {
    const number = Number(link.typeInput.value);
    const choice = catalogChoice(number);
    const reasons = choice?.reasons || [];
    const select = link.reasonInput;
    const current = select.value;
    const taskChoice = catalogChoice(taskNumber);
    const inheritTaskReason = number === taskNumber && taskNumber > 0;
    const fallback = inheritTaskReason
      ? reasonInput.value || taskChoice?.reason || ''
      : choice?.reason || '';
    select.replaceChildren(make('option', {
      value: '',
      textContent: inheritTaskReason
        ? fallback ? '沿用任务默认（' + fallback + '）' : '请选择具体原因'
        : fallback ? '使用此类型默认（' + fallback + '）' : '请选择具体原因',
    }));
    for (const reason of reasons) select.append(make('option', { value: reason, textContent: reason }));
    select.value = reasons.includes(current) ? current : '';
    select.closest('label').hidden = !reasons.length;
    select.required = reasons.length > 0 && !fallback;
  }
}
reasonInput.addEventListener('change', refreshLinkReasons);

function addURL(value) {
  if (value.length > 2048 || /\s|[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('链接不能包含空白或控制字符');
  }
  const url = normalizeComplaintLink(value);
  if (url.href.length > 2048 || url.username || url.password || !url.hostname) throw new Error('链接地址无效');
  if (links.has(url.href)) return false;
  if (links.size >= 200) throw new Error('一个任务最多 200 条链接');
  const item = make('article', { className: 'link' });
  const heading = make('div', { className: 'link-heading' });
  const remove = make('button', { type: 'button', textContent: '移除' });
  const typeLabel = make('label', { textContent: '此链接的投诉类型' });
  const typeSelect = make('select', { required: true });
  typeSelect.append(make('option', { value: '', textContent: '请选择投诉类型' }));
  for (const choice of complaintCatalog) {
    const caption = choice.number + '号 ' + choice.category + (choice.reason ? ' · ' + choice.reason : '');
    typeSelect.append(make('option', { value: String(choice.number), textContent: caption }));
  }
  const defaultNumber = selectedTaskNumber();
  typeSelect.value = defaultNumber ? String(defaultNumber) : '';
  const reasonLabel = make('label', { textContent: '此链接的具体原因' });
  const linkReason = make('select');
  typeLabel.append(typeSelect);
  remove.setAttribute('aria-label', '移除链接 ' + url.href);
  remove.onclick = () => { links.delete(url.href); item.remove(); };
  reasonLabel.append(linkReason);
  heading.append(make('span', { className: 'link-url', textContent: url.href }), remove);
  item.append(heading, typeLabel, reasonLabel);
  links.set(url.href, { item, typeInput: typeSelect, reasonInput: linkReason, typeCustomized: false });
  typeSelect.addEventListener('change', () => {
    const link = links.get(url.href);
    if (!link) return;
    link.typeCustomized = true;
    link.reasonInput.value = '';
    refreshLinkReasons();
  });
  list.append(item);
  refreshLinkReasons();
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
    number: selectedTaskNumber(),
    reason: reasonInput.value,
    links: Array.from(links, ([url, link]) => ({
      url, marks: [], number: Number(link.typeInput.value || selectedTaskNumber()), reason: link.reasonInput.value,
    })),
  };
  busy = true;
  const controls = Array.from(editor.elements).filter((item) => item.matches('input, textarea, select, button'));
  for (const item of controls) item.disabled = true;
  $('#logout').disabled = true;
  publishStatus.textContent = '正在发布…';
  try {
    const draft = JSON.stringify(payload);
    if (pending?.draft !== draft) pending = { draft, ...await makeFeed(payload) };
    const { feed, key } = pending;
    const retry = pending.attempted;
    pending.attempted = true;
    await publishFeed(token, feed, retry);
    const { task } = feed;
    pending = undefined;
    historyLoaded = false;
    const showResult = !editor.hidden;
    editor.hidden = true;
    $('#published-summary').textContent = task.name + ' · ' + task.linkCount + ' 条链接';
    $('#key').value = key || '';
    $('#key-panel').hidden = !key;
    $('#result').hidden = !showResult;
    if (showResult) $('#next').focus();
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
  updateReason();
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

const history = $('#history');
const historyItems = $('#history-items');
const refreshHistory = $('#refresh-history');
const moreHistory = $('#more-history');
const historyIDs = new Set();
let historyCursor;
let historyLoaded = false;

$('#admin-nav').addEventListener('click', ({ target }) => {
  if (target.closest('button')?.id !== 'nav-history') history.hidden = true;
});
$('#nav-history').onclick = () => {
  editor.hidden = $('#result').hidden = ota.hidden = ranking.hidden = true;
  history.hidden = false;
  if (!historyLoaded) showHistory(true);
};
refreshHistory.onclick = () => showHistory(true);
moreHistory.onclick = () => showHistory(false);

function historyEntry({ task, links }) {
  const entry = make('details', { className: 'history-entry' });
  const heading = make('summary');
  heading.append(
    make('strong', { textContent: task.name }),
    make('span', { className: 'muted', textContent: task.linkCount + ' 条链接' + (task.requiresKey ? ' · 需密钥' : '') }),
  );
  const body = make('div', { className: 'history-body stack' });
  const date = new Date(task.createdAt);
  const time = Number.isNaN(date.getTime()) ? '时间未记录' : date.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
  const category = task.category
    ? [task.number + ' 号', task.category, task.reason].filter(Boolean).join(' · ')
    : task.marks?.length ? '任务编号 ' + task.marks.map((number) => number + ' 号').join('、') : '';
  body.append(make('p', { className: 'muted', textContent: [time, category].filter(Boolean).join(' · ') }));
  if (task.requiresKey) {
    body.append(make('p', { className: 'muted', textContent: '链接已加密。' }));
  } else {
    const urls = make('ul', { className: 'history-links' });
    for (const { url } of links || []) {
      const item = make('li');
      if (/^https?:\/\//i.test(url)) {
        item.append(make('a', { href: url, textContent: url, target: '_blank', rel: 'noopener noreferrer' }));
      } else {
        item.textContent = url;
      }
      urls.append(item);
    }
    body.append(urls);
  }
  entry.append(heading, body);
  return entry;
}

async function showHistory(refresh) {
  if (refreshHistory.disabled || (!refresh && !historyCursor)) return;
  refreshHistory.disabled = moreHistory.disabled = true;
  const status = $('#history-status');
  status.textContent = '正在读取发布历史…';
  try {
    const { records, next } = await loadTaskHistory(token, refresh ? undefined : historyCursor);
    if (refresh) {
      historyItems.replaceChildren();
      historyIDs.clear();
    }
    for (const record of records) {
      if (historyIDs.has(record.task.id)) continue;
      historyIDs.add(record.task.id);
      historyItems.append(historyEntry(record));
    }
    historyLoaded = true;
    historyCursor = next;
    moreHistory.hidden = !next;
    status.textContent = historyIDs.size ? '' : '暂无发布记录。';
  } catch (error) {
    status.textContent = error.message || '无法读取任务历史。';
  } finally {
    refreshHistory.disabled = moreHistory.disabled = false;
  }
}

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
const rankingLogin = $('#ranking-login');
const rankingInvite = $('#ranking-invite');
let rankingSession = '';
let triedPublisherKey = false;
const rankingAccess = $('#ranking-access');
const rankingStatus = $('#ranking-status');
const table = $('#ranking-table');
function showRanking(refresh = true) {
  for (const panel of [login, editor, $('#result'), ota, history]) panel.hidden = true;
  $('#ranking-return').hidden = Boolean(token);
  ranking.hidden = false;
  if (location.hash !== '#ranking') window.history.replaceState(null, '', '#ranking');
  if (!refresh) return;
  if (!rankingSession && token && !triedPublisherKey) {
    triedPublisherKey = true;
    setRankingSession(token);
  }
  if (rankingSession) refreshRanking();
}

function clearRankingLink() {
  if (location.hash === '#ranking') window.history.replaceState(null, '', location.pathname + location.search);
}

$('#nav-ranking').onclick = () => showRanking();
$('#ranking-return').onclick = () => {
  clearRankingLink();
  setRankingSession('');
  rankingStatus.textContent = '';
  ranking.hidden = true;
  login.hidden = false;
};
for (const id of ['#nav-task', '#nav-ota', '#nav-history']) $(id)?.addEventListener('click', clearRankingLink);

function setRankingSession(session) {
  rankingSession = session;
  rankingLogin.hidden = Boolean(session);
  rankingAccess.hidden = rankingInvite.hidden = !session;
  $('#ranking-invite-result').hidden = true;
  rankingInvite.reset();
  if (!session) {
    table.hidden = true;
    table.querySelector('tbody').replaceChildren();
  }
}

$('#ranking-logout').onclick = () => {
  setRankingSession('');
  rankingStatus.textContent = '';
  rankingLogin.elements.token.focus();
};

rankingLogin.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = rankingLogin.querySelector('button');
  const input = rankingLogin.elements.token;
  const value = input.value.trim();
  input.value = '';
  button.disabled = true;
  rankingStatus.textContent = '正在验证排行榜密钥…';
  try {
    const rows = await loadRanking(value);
    if (ranking.hidden) return;
    setRankingSession(value);
    renderRanking(rows);
  } catch (error) {
    if (ranking.hidden) return;
    rankingStatus.textContent = error.message || '无法验证排行榜密钥。';
    input.focus();
  } finally {
    button.disabled = false;
  }
});

rankingInvite.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = rankingInvite.querySelector('button');
  button.disabled = true;
  $('#ranking-invite-result').hidden = true;
  const session = rankingSession;
  try {
    const invite = await createRankingInvite(session, rankingInvite.elements.device.value.trim());
    if (session !== rankingSession) return;
    rankingInvite.elements.invite.value = invite;
    $('#ranking-invite-result').hidden = false;
    rankingInvite.elements.invite.select();
  } catch (error) {
    if (session !== rankingSession) return;
    if (error.status === 401) setRankingSession('');
    rankingStatus.textContent = error.message || '无法生成设备邀请码。';
  } finally {
    button.disabled = false;
  }
});

rankingAccess.addEventListener('submit', (event) => {
  event.preventDefault();
  refreshRanking();
});

async function refreshRanking() {
  const button = $('#ranking-refresh');
  const session = rankingSession;
  if (button.disabled) return;
  button.disabled = true;
  rankingStatus.textContent = '正在读取排行榜…';
  try {
    const rows = await loadRanking(session);
    if (session !== rankingSession) return;
    renderRanking(rows);
  } catch (error) {
    if (session !== rankingSession) return;
    if (error.status === 401) {
      setRankingSession('');
      rankingStatus.textContent = '当前密钥没有排行榜权限，请输入有权限的密钥。';
      return;
    }
    rankingStatus.textContent = error.message || '无法读取排行榜。';
  } finally {
    button.disabled = false;
  }
}
function renderRanking(rows) {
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
}

if (location.hash === '#ranking') showRanking();
