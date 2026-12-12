import { createRankingInvite, decryptLinks, loadRanking, loadTaskHistory, makeFeed, publishFeed, replaceFeed, verifyPublisher } from './feed.js?v=20261212-original';
import { complaintCatalog, needsOriginalUrl, normalizeComplaintLink, normalizeOriginalUrl } from './complaint-catalog.js?v=20261212-original';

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

const TASK_VAULT = 'chaohuaTaskKeyVaultV1';
function taskVault() {
  try {
    const value = JSON.parse(localStorage.getItem(TASK_VAULT) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function saveTaskVault(vault) {
  try { localStorage.setItem(TASK_VAULT, JSON.stringify(vault)); } catch {}
}
function rememberTaskKey(task, key, urls) {
  if (!task?.id || !key) return;
  const vault = taskVault();
  vault[task.id] = { key, name: task.name, createdAt: task.createdAt, links: urls };
  saveTaskVault(vault);
}
async function copyValue(value, status) {
  try {
    await navigator.clipboard.writeText(value);
    status.textContent = '已复制';
  } catch {
    status.textContent = '请手动复制';
  }
}

const login = $('#login');
const loginButtons = [...login.querySelectorAll('button')];
login.addEventListener('submit', async (event) => {
  event.preventDefault();
  const rankingOnly = event.submitter?.value === 'ranking';
  for (const button of loginButtons) button.disabled = true;
  const value = login.elements.token.value.trim();
  login.elements.token.value = '';
  const status = $('#login-status');
  status.textContent = '正在验证密钥权限…';
  try {
    if (!/^github_pat_[A-Za-z0-9_]+$/.test(value)) throw new Error('请输入有效的访问密钥。');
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
      $('#admin-guides').hidden = false;
      $('#guide-note').hidden = true;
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
const originalBatch = $('#original-batch');
const originalBatchInput = $('#original-batch-input');
const originalBatchStatus = $('#original-batch-status');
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
  refreshOriginalFields();
}
reasonInput.addEventListener('change', refreshLinkReasons);

// “本条生效的类型/原因”与 feed.js 的归一化规则一致：链接自己填了就用；
// 没填时若与任务类型相同则沿用任务默认原因，否则使用该类型默认原因。
function effectiveReason(number, linkReason) {
  const reason = String(linkReason || '').trim();
  if (reason) return reason;
  const taskNumber = selectedTaskNumber();
  if (number && number === taskNumber) return reasonInput.value || catalogChoice(taskNumber)?.reason || '';
  return catalogChoice(number)?.reason || '';
}

function linkRule(link) {
  const number = Number(link.typeInput.value) || selectedTaskNumber();
  return needsOriginalUrl(number, effectiveReason(number, link.reasonInput.value));
}

function linkIndex(target) {
  let index = 0;
  for (const link of links.values()) {
    index += 1;
    if (link === target) return index;
  }
  return 0;
}

function refreshOriginalFields() {
  let requiredCount = 0;
  for (const link of links.values()) {
    const rule = linkRule(link);
    link.originalLabel.hidden = !rule.required;
    // 隐藏时改为 text，避免遗留的隐藏值参与 type=url 的原生校验；切回需要时恢复 url。
    link.originalInput.type = rule.required ? 'url' : 'text';
    link.originalInput.required = rule.required;
    if (!rule.required) continue;
    requiredCount += 1;
    link.originalLabel.firstChild.nodeValue = rule.label;
    link.originalInput.setAttribute('aria-label', '第 ' + linkIndex(link) + ' 条链接的' + rule.label);
  }
  originalBatch.hidden = requiredCount === 0;
  if (!requiredCount) originalBatchStatus.textContent = '';
}

function originalMessage(link, raw) {
  const index = linkIndex(link);
  const label = linkRule(link).label || '来源链接';
  return raw
    ? '第 ' + index + ' 条链接的' + label + '无效：请填写 http/https 链接（不超过 2048 字符）后再发布。'
    : '第 ' + index + ' 条链接的投诉类型需要' + label + '，请填写后再发布。';
}

function validateOriginalFields() {
  for (const link of links.values()) {
    const rule = linkRule(link);
    if (!rule.required) continue;
    const raw = link.originalInput.value.trim();
    if (!normalizeOriginalUrl(raw)) return { message: originalMessage(link, raw), input: link.originalInput };
  }
  return null;
}

$('#apply-original-batch').onclick = () => {
  const value = originalBatchInput.value.trim();
  if (!value) {
    originalBatchStatus.textContent = '请先填写要批量应用的来源链接。';
    originalBatchInput.focus();
    return;
  }
  const normalized = normalizeOriginalUrl(value);
  if (!normalized) {
    originalBatchStatus.textContent = '链接格式无效：请填写 http/https 链接（不超过 2048 字符）。';
    originalBatchInput.focus();
    return;
  }
  let count = 0;
  for (const link of links.values()) {
    if (link.originalLabel.hidden) continue;
    link.originalInput.value = normalized;
    count += 1;
  }
  originalBatchStatus.textContent = count
    ? '已填入 ' + count + ' 条需要来源链接的链接行。'
    : '当前没有需要来源链接的链接行。';
};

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
  const originalLabel = make('label', { className: 'link-original', hidden: true });
  const originalInput = make('input', {
    type: 'url', maxLength: 2048, autocomplete: 'off', placeholder: 'https://…',
  });
  originalLabel.append(document.createTextNode(''), originalInput);
  originalInput.addEventListener('invalid', (event) => {
    event.preventDefault();
    const link = links.get(url.href);
    if (!link) return;
    publishStatus.textContent = originalMessage(link, link.originalInput.value.trim());
    link.originalInput.focus();
  });
  typeLabel.append(typeSelect);
  remove.setAttribute('aria-label', '移除链接 ' + url.href);
  remove.onclick = () => { links.delete(url.href); item.remove(); refreshOriginalFields(); };
  reasonLabel.append(linkReason);
  heading.append(make('span', { className: 'link-url', textContent: url.href }), remove);
  item.append(heading, typeLabel, reasonLabel, originalLabel);
  links.set(url.href, {
    item, typeInput: typeSelect, reasonInput: linkReason, originalLabel, originalInput, typeCustomized: false,
  });
  typeSelect.addEventListener('change', () => {
    const link = links.get(url.href);
    if (!link) return;
    link.typeCustomized = true;
    link.reasonInput.value = '';
    refreshLinkReasons();
  });
  linkReason.addEventListener('change', refreshOriginalFields);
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
  const originalError = validateOriginalFields();
  if (originalError) {
    publishStatus.textContent = originalError.message;
    originalError.input.focus();
    return;
  }
  const payload = {
    name: editor.elements.name.value,
    requiresKey: editor.elements.requiresKey.checked,
    number: selectedTaskNumber(),
    reason: reasonInput.value,
    links: Array.from(links, ([url, link]) => {
      const number = Number(link.typeInput.value || selectedTaskNumber());
      const item = { url, marks: [], number, reason: link.reasonInput.value };
      if (linkRule(link).required) {
        const originalUrl = normalizeOriginalUrl(link.originalInput.value);
        if (originalUrl) item.originalUrl = originalUrl;
      }
      return item;
    }),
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
    if (key) rememberTaskKey(task, key, payload.links.map((link) => link.url));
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
  originalBatchStatus.textContent = '';
  refreshOriginalFields();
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

function historyOriginalLabel(task, item) {
  const taskNumber = Number(task.number || 0);
  const number = Number(item.number || taskNumber);
  const reason = item.reason || (number === taskNumber ? task.reason : '') || '';
  return needsOriginalUrl(number, reason).label || '来源链接';
}

function appendOriginalLine(line, task, item) {
  const originalUrl = normalizeOriginalUrl(item.originalUrl);
  if (!originalUrl) return;
  const extra = make('span', { className: 'history-original' });
  extra.append(document.createTextNode(historyOriginalLabel(task, item) + '：'));
  extra.append(make('a', { href: originalUrl, textContent: originalUrl, target: '_blank', rel: 'noopener noreferrer' }));
  line.append(extra);
}

function historyEntry(record) {
  const { task, links } = record;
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
    const saved = taskVault()[task.id];
    if (saved?.key) {
      const keyRow = make('div', { className: 'key-actions' });
      const keyInput = make('input', { value: saved.key, readOnly: true, className: 'history-key' });
      keyInput.setAttribute('aria-label', '任务密钥');
      const copy = make('button', { type: 'button', textContent: '复制密钥' });
      const copyStatus = make('span', { className: 'muted' });
      copy.onclick = () => copyValue(saved.key, copyStatus);
      keyRow.append(keyInput, copy, copyStatus);
      body.append(keyRow);

      const linksBox = make('div');
      const view = make('button', { type: 'button', textContent: '查看链接' });
      view.onclick = async () => {
        view.disabled = true;
        try {
          const items = await decryptLinks(record.sealedLinks, saved.key);
          if (!items.length) { linksBox.textContent = '没有链接。'; return; }
          const list = make('ul', { className: 'history-links' });
          for (const item of items) {
            const line = make('li');
            if (/^https?:\/\//i.test(item.url)) {
              line.append(make('a', { href: item.url, textContent: item.url, target: '_blank', rel: 'noopener noreferrer' }));
            } else {
              line.textContent = item.url;
            }
            appendOriginalLine(line, record.task, item);
            list.append(line);
          }
          linksBox.replaceChildren(list);
        } catch (error) {
          linksBox.textContent = error.message || '无法解密链接。';
        } finally {
          view.disabled = false;
        }
      };
      body.append(view, linksBox);
      body.append(make('p', { className: 'muted', textContent: '密钥保存在本机浏览器，清理浏览器数据后会丢失。' }));
    } else {
      body.append(make('p', { className: 'muted', textContent: '本机没有保存该任务密钥，无法从服务器解密。若还保留这批链接，可以重置密钥。' }));
    }
    const reset = make('button', { type: 'button', textContent: '重置密钥…' });
    reset.onclick = () => showResetForm(entry, record);
    body.append(reset);
  } else {
    const urls = make('ul', { className: 'history-links' });
    for (const link of links || []) {
      const item = make('li');
      if (/^https?:\/\//i.test(link.url)) {
        item.append(make('a', { href: link.url, textContent: link.url, target: '_blank', rel: 'noopener noreferrer' }));
      } else {
        item.textContent = link.url;
      }
      appendOriginalLine(item, record.task, link);
      urls.append(item);
    }
    body.append(urls);
  }
  entry.append(heading, body);
  return entry;
}

function showResetForm(entry, record) {
  if (entry.querySelector('.reset-key')) return;
  const { task } = record;
  const number = Number(task.number || task.marks?.[0] || 0);
  const taskReason = task.reason || catalogChoice(number)?.reason || '';
  const originalRule = needsOriginalUrl(number, taskReason);
  const originalLabel = make('label', { className: 'link-original', hidden: !originalRule.required });
  const originalInput = make('input', {
    type: 'url', maxLength: 2048, autocomplete: 'off', placeholder: 'https://…', required: originalRule.required,
  });
  originalLabel.append(document.createTextNode(originalRule.label), originalInput);
  originalInput.addEventListener('invalid', (event) => {
    event.preventDefault();
    status.textContent = originalInput.value.trim()
      ? '本任务类型的' + originalRule.label + '无效：请填写 http/https 链接（不超过 2048 字符）。'
      : '本任务类型需要' + originalRule.label + '，请填写后再生成新密钥。';
    originalInput.focus();
  });
  const form = make('form', { className: 'stack reset-key' });
  const label = make('label', { textContent: '重新粘贴这批链接（每行一条）' });
  const area = make('textarea', { rows: 4, required: true, placeholder: '每行一个微博链接' });
  const status = make('p', { className: 'status' });
  const submit = make('button', { type: 'submit', className: 'primary', textContent: '生成新密钥并替换任务' });
  form.append(label, area, originalLabel, submit, status);
  entry.append(form);
  if (!number) {
    status.textContent = '该任务缺少投诉类型，无法重置；请新建任务。';
    submit.disabled = true;
    return;
  }
  const saved = taskVault()[task.id];
  if (saved?.links?.length) area.value = saved.links.join('\n');
  if (saved?.key) {
    decryptLinks(record.sealedLinks, saved.key)
      .then((items) => {
        if (!area.value) area.value = items.map((item) => item.url).join('\n');
        if (originalRule.required) {
          const values = [...new Set(items.map((item) => normalizeOriginalUrl(item.originalUrl)).filter(Boolean))];
          if (values.length === 1) originalInput.value = values[0];
        }
      })
      .catch(() => {});
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const urls = area.value.trim().split(/\s+/u).filter(Boolean);
    if (!urls.length) { status.textContent = '至少粘贴一条链接。'; return; }
    let originalUrl = '';
    if (originalRule.required) {
      originalUrl = normalizeOriginalUrl(originalInput.value);
      if (!originalUrl) {
        status.textContent = '本任务类型需要' + originalRule.label + '，请填写 http/https 链接（不超过 2048 字符）后再生成新密钥。';
        originalInput.focus();
        return;
      }
    }
    submit.disabled = true;
    status.textContent = '正在生成新密钥并替换…';
    try {
      const { feed, key } = await makeFeed({
        name: task.name, requiresKey: true, number,
        reason: taskReason,
        links: urls.map((url) => ({
          url, marks: [], number, reason: taskReason, ...(originalUrl ? { originalUrl } : {}),
        })),
      });
      feed.task.id = task.id;
      feed.task.createdAt = task.createdAt;
      await replaceFeed(token, feed);
      rememberTaskKey(feed.task, key, urls);
      historyLoaded = false;
      history.hidden = true;
      editor.hidden = true;
      ota.hidden = true;
      ranking.hidden = true;
      $('#published-summary').textContent = '已重置密钥：' + task.name;
      $('#key').value = key;
      $('#key-panel').hidden = false;
      $('#result').hidden = false;
      $('#next').focus();
    } catch (error) {
      status.textContent = error.message || '重置失败，请重试。';
      submit.disabled = false;
    }
  };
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
