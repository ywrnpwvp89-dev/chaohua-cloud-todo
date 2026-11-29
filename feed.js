export const owner = 'ywrnpwvp89-dev';
export const repository = 'chaohua-cloud-todo';
const api = 'https://api.github.com';
const repoPath = '/repos/' + owner + '/' + repository;
const filePath = repoPath + '/contents/latest.json';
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

async function request(path, token, method = 'GET', body) {
  const response = await fetch(api + path, {
    method, cache: 'no-store', redirect: 'error',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if ([401, 403, 404].includes(response.status)) {
    throw new Error('GitHub 未授权。请确认令牌属于你的账号、未过期，并且对待办仓库具有 Contents 读写权限。');
  }
  if ([409, 422].includes(response.status)) {
    throw new Error('任务文件已变更或 GitHub 拒绝了更新，请重新检查后再发布。');
  }
  if (!response.ok) throw new Error('GitHub 暂不可用，请稍后重试。');
  return response.json();
}

export async function verifyPublisher(token) {
  const user = await request('/user', token);
  if (user.login?.toLowerCase() !== owner) throw new Error('请使用发布管理员的 GitHub 账号凭据。');
  const repo = await request(repoPath, token);
  if (repo.permissions?.push !== true || repo.default_branch !== 'main') {
    throw new Error('当前 GitHub 凭据无法写入待办仓库。');
  }
}

export async function makeFeed(payload, now = new Date()) {
  const id = crypto.randomUUID();
  const links = payload.links.map((link) => ({ ...link, id: crypto.randomUUID() }));
  const task = {
    id, name: payload.name.trim() || dateFormat.format(now),
    createdAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    marks: payload.marks, linkCount: links.length,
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

export async function publishFeed(token, feed) {
  const current = await request(filePath + '?ref=main', token);
  // A retry after a lost response must keep the original key and task ID.
  if (current.encoding === 'base64' && current.content) {
    const bytes = Uint8Array.from(atob(current.content.replace(/\s/g, '')), (char) => char.charCodeAt(0));
    if (JSON.parse(decoder.decode(bytes)).task?.id === feed.task.id) return;
  }
  await request(filePath, token, 'PUT', {
    message: '发布云端待办',
    content: base64(textEncoder.encode(JSON.stringify(feed) + '\n')),
    sha: current.sha,
    branch: 'main',
  });
}
