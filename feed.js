import { complaintCatalog, needsOriginalUrl, normalizeComplaintLink, normalizeOriginalUrl } from './complaint-catalog.js?v=20261212-original';

export const owner = 'ywrnpwvp89-dev';
export const repository = 'chaohua-cloud-todo';
const api = 'https://api.github.com';
const repoPath = '/repos/' + owner + '/' + repository;
const contentsPath = repoPath + '/contents/';
const filePath = contentsPath + 'latest.json';
const retainedCount = 5;
const historyPageSize = 10;
const textEncoder = new TextEncoder();
const decoder = new TextDecoder();
const dateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium',
});

function base64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

async function request(path, token, method = 'GET', body, accept = 'application/vnd.github+json') {
  const response = await fetch(api + path, {
    method, cache: 'no-store', redirect: 'error',
    headers: {
      'Accept': accept,
      'Authorization': 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if ([401, 403, 404].includes(response.status)) {
    throw new Error('密钥验证失败，请确认密钥有效且具有发布待办权限。');
  }
  if ([409, 422].includes(response.status)) {
    throw new Error('任务文件已变更或更新被拒绝，请重新检查后再发布。');
  }
  if (!response.ok) throw new Error('待办服务暂不可用，请稍后重试。');
  return response.json();
}

export async function verifyPublisher(token) {
  const user = await request('/user', token);
  if (user.login?.toLowerCase() !== owner) throw new Error('请使用有发布权限的管理员密钥。');
  const repo = await request(repoPath, token);
  if (repo.permissions?.push !== true || repo.default_branch !== 'main') {
    throw new Error('当前密钥没有发布待办权限。');
  }
}

export async function makeFeed(payload, now = new Date()) {
  let normalizedLinks;
  try {
    normalizedLinks = payload.links.map((link) => ({
      ...link, url: normalizeComplaintLink(link.url).href,
    }));
  } catch (error) {
    throw new Error('链接无效：' + (error.message || '请检查链接'));
  }
  const choice = complaintCatalog.find(({ number }) => number === payload.number);
  const selectedReason = payload.reason || undefined;
  const defaultReason = selectedReason || choice?.reason || '';
  const effectiveLinks = normalizedLinks.map((link) => {
    const number = Number(link.number || payload.number);
    const linkChoice = complaintCatalog.find((item) => item.number === number);
    const reason = link.reason || (number === choice?.number ? defaultReason : linkChoice?.reason || '');
    return { link, number, linkChoice, reason };
  });
  if (!choice || (choice.reasons?.length && !choice.reasons.includes(defaultReason)) ||
      (defaultReason && !choice.reasons?.includes(defaultReason)) ||
      effectiveLinks.some(({ linkChoice, reason }) =>
        !linkChoice || (linkChoice.reasons?.length && !linkChoice.reasons.includes(reason)) ||
        (reason && !linkChoice.reasons?.includes(reason)))) {
    throw new Error('请选择有效的投诉类型和原因。');
  }
  // 来源链接（originalUrl）按“本条生效的投诉类型/原因”校验；需要却缺失或非法时阻止发布。
  effectiveLinks.forEach(({ link, linkChoice, reason }, index) => {
    const rule = needsOriginalUrl(linkChoice.number, reason);
    if (!rule.required) return;
    const raw = String(link.originalUrl ?? '').trim();
    if (!normalizeOriginalUrl(raw)) {
      throw new Error(raw
        ? '第 ' + (index + 1) + ' 条链接的' + rule.label + '无效：请填写 http/https 链接（不超过 2048 字符）后再发布。'
        : '第 ' + (index + 1) + ' 条链接的投诉类型需要' + rule.label + '，请填写后再发布。');
    }
  });
  const id = crypto.randomUUID();
  const links = effectiveLinks.map(({ link, number, linkChoice, reason }) => {
    const originalUrl = normalizeOriginalUrl(link.originalUrl);
    return {
      url: link.url, marks: link.marks || [], id: crypto.randomUUID(),
      number, category: linkChoice.category, ...(reason ? { reason } : {}),
      ...(originalUrl ? { originalUrl } : {}),
    };
  });
  const task = {
    id, name: payload.name.trim() || dateFormat.format(now),
    createdAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    number: choice.number, category: choice.category, reason: defaultReason || undefined,
    marks: [choice.number], linkCount: links.length,
    requiresKey: payload.requiresKey,
  };
  const feed = { schema: 1, task };
  if (!task.requiresKey) return { feed: { ...feed, links }, key: null };

  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const key = Array.from(rawKey, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const encryptionKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  rawKey.fill(0);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    encryptionKey,
    textEncoder.encode(JSON.stringify(links)),
  );
  const sealed = new Uint8Array(nonce.length + ciphertext.byteLength);
  sealed.set(nonce);
  sealed.set(new Uint8Array(ciphertext), nonce.length);
  return { feed: { ...feed, sealedLinks: base64(sealed) }, key };
}

function batches(feed) {
  if (feed?.schema !== 1 || (feed.task !== null && typeof feed.task?.id !== 'string')) {
    throw new Error('任务文件格式无效。');
  }
  const records = feed.tasks ?? (feed.task ? [feed] : []);
  if (!Array.isArray(records) || records.length > retainedCount || (records[0]?.task?.id ?? null) !== (feed.task?.id ?? null) ||
      records.some((record) => record?.schema !== 1 || typeof record.task?.id !== 'string')) {
    throw new Error('任务列表格式无效。');
  }
  return records;
}

async function readFeed(token, ref) {
  const file = await request(filePath + '?ref=' + encodeURIComponent(ref), token, 'GET', undefined, 'application/vnd.github.object+json');
  // The Contents API omits the encoded body for files larger than 1 MB.
  const body = file.encoding === 'base64' && file.content
    ? file
    : await request(repoPath + '/git/blobs/' + file.sha, token);
  const bytes = Uint8Array.from(atob(body.content.replace(/\s/g, '')), (char) => char.charCodeAt(0));
  return { sha: file.sha, records: batches(JSON.parse(decoder.decode(bytes))) };
}

export async function loadTaskHistory(token, { ref = 'main', page = 1 } = {}) {
  const query = new URLSearchParams({ path: 'latest.json', sha: ref, per_page: historyPageSize, page });
  const commits = await request(repoPath + '/commits?' + query, token);
  const snapshots = await Promise.all(commits.map(({ sha }) => readFeed(token, sha)));
  return {
    records: snapshots.flatMap(({ records }) => records),
    next: commits.length === historyPageSize ? { ref: ref === 'main' ? commits[0].sha : ref, page: page + 1 } : null,
  };
}

export async function decryptLinks(sealed, keyHex) {
  if (typeof sealed !== 'string' || !/^[0-9a-f]{64}$/i.test(keyHex || '')) {
    throw new Error('任务密钥格式无效。');
  }
  let bytes;
  try {
    bytes = Uint8Array.from(atob(sealed), (char) => char.charCodeAt(0));
  } catch {
    throw new Error('加密链接格式无效。');
  }
  if (bytes.length <= 12) throw new Error('加密链接格式无效。');
  const rawKey = Uint8Array.from(keyHex.match(/.{2}/g), (part) => parseInt(part, 16));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  } catch {
    throw new Error('密钥不正确，无法解密这批链接。');
  }
  const value = JSON.parse(decoder.decode(plain));
  if (!Array.isArray(value)) throw new Error('解密后的链接格式无效。');
  return value;
}

/** Replace an existing task in the latest feed while keeping its task ID. */
export async function replaceFeed(token, feed) {
  const current = await readFeed(token, 'main');
  const index = current.records.findIndex((record) => record.task.id === feed.task.id);
  if (index < 0) throw new Error('该任务已不在最近五批中，无法原地替换；请新建任务。');
  const records = current.records.slice();
  records[index] = feed;
  const top = records[0];
  await request(filePath, token, 'PUT', {
    message: '重置云端待办密钥',
    content: base64(textEncoder.encode(JSON.stringify({ ...top, tasks: records }) + '\n')),
    sha: current.sha,
    branch: 'main',
  });
}

export async function publishFeed(token, feed, retry = false) {
  const current = await readFeed(token, 'main');
  // Keep the original ID and key if GitHub committed an earlier attempt.
  const id = feed.task.id;
  if (current.records.some(({ task }) => task.id === id)) return;
  if (retry) {
    let next;
    do {
      const history = await loadTaskHistory(token, next);
      if (history.records.some(({ task }) => task.id === id)) return;
      next = history.next;
    } while (next);
  }
  const tasks = [feed, ...current.records].slice(0, retainedCount);
  const updated = { ...feed, tasks };
  await request(filePath, token, 'PUT', {
    message: '发布云端待办',
    content: base64(textEncoder.encode(JSON.stringify(updated) + '\n')),
    sha: current.sha,
    branch: 'main',
  });
}

const rankingBase = 'https://chaohua-ranking-api.pages.dev/api/ranking';

async function rankingRequest(path, session, payload) {
  const response = await fetch(rankingBase + path, {
    cache: 'no-store', redirect: 'error',
    method: payload ? 'POST' : 'GET',
    headers: {
      ...(session ? { Authorization: 'Bearer ' + session } : {}),
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(response.status === 401 ? '请输入有排行榜权限的密钥。' : result.error || '无法读取排行榜。');
    error.status = response.status;
    throw error;
  }
  return result;
}

export async function loadRanking(session) {
  const result = await rankingRequest('', session);
  if (!Array.isArray(result.rows)) throw new Error('排行榜数据格式无效。');
  return result.rows;
}

export async function createRankingInvite(session, device) {
  const { invite } = await rankingRequest('/admin/invite', session, { device });
  return invite;
}
