const fanComplaints = '饭圈投诉专区';

// The numbered choices follow the supplied Weibo category screenshot, with
// the five quick complaint reasons expanded under the fan complaint category.
// Weibo's community rules confirm those five reasons:
// https://service.account.weibo.com/h5/roles/gongyue
// The support center confirms the two additional sets of nested choices:
// https://kefu.weibo.com/faqdetail?id=21580
// https://kefu.weibo.com/faqdetail?id=21716
export const complaintCatalog = [
  { number: 1, category: '违法信息', reasons: ['开盒挂人', '售卖个人信息', '涉枪爆刀', '毒品', '赌博', '假证假票', '售卖考试答案', '其他违禁品', '非法荐股'] },
  { number: 2, category: '色情低俗', reasons: ['色情导流', '低俗信息', '招嫖信息', '色情图文', '色情视频'] },
  { number: 3, category: '时政有害信息', reasons: ['邪教', '侮辱英烈', '暴恐血腥', '历史虚无主义', '宗教民族问题', '虐杀动物', '其他有害信息'] },
  { number: 4, category: '网络暴力', reasons: ['网暴我', '网暴他人'] },
  { number: 5, category: fanComplaints, reason: '饭圈谩骂', reasons: ['饭圈谩骂', '刷量控评', '应援集资', '侵犯隐私', '造谣爆料', '恶意评价', '饭圈不友善', '拉踩引战', '恶意P图'] },
  { number: 6, category: fanComplaints, reason: '刷量控评', reasons: ['饭圈谩骂', '刷量控评', '应援集资', '侵犯隐私', '造谣爆料', '恶意评价', '饭圈不友善', '拉踩引战', '恶意P图'] },
  { number: 7, category: fanComplaints, reason: '饭圈不友善', reasons: ['饭圈谩骂', '刷量控评', '应援集资', '侵犯隐私', '造谣爆料', '恶意评价', '饭圈不友善', '拉踩引战', '恶意P图'] },
  { number: 8, category: fanComplaints, reason: '造谣爆料', reasons: ['饭圈谩骂', '刷量控评', '应援集资', '侵犯隐私', '造谣爆料', '恶意评价', '饭圈不友善', '拉踩引战', '恶意P图'] },
  { number: 9, category: fanComplaints, reason: '拉踩引战', reasons: ['饭圈谩骂', '刷量控评', '应援集资', '侵犯隐私', '造谣爆料', '恶意评价', '饭圈不友善', '拉踩引战', '恶意P图'] },
  { number: 10, category: '人身攻击', reasons: ['不友善言论', '侮辱谩骂', '宣扬仇恨与歧视', '其他攻击行为', '挂人引战'] },
  { number: 11, category: '不实信息', reasons: ['冒充新闻当事方', '造谣传谣', '其他不实信息'] },
  { number: 12, category: '违规营销', reasons: ['标题党、带节奏', '违规有奖活动'] },
  { number: 13, category: '不良价值导向', reasons: ['不良价值导向', '挑动性别对立'] },
  { number: 14, category: '涉未成年人', reasons: ['低俗软色情', '诱导不良行为', '伤害未成年人'] },
  { number: 15, category: '诈骗信息', reasons: ['兼职诈骗', '票务诈骗', '仿冒他人诈骗', '仿冒我诈骗', '其他诈骗'] },
  { number: 16, category: '未添加AI标识', reason: '未添加AI标识', reasons: ['未添加AI标识'] },
  { number: 17, category: '垃圾行为或内容', reasons: ['骚扰信息', '虚假互动', '违规招募', '违规导流', '其他垃圾信息'] },
  { number: 18, category: '权益投诉', reasons: ['人身权益', '涉企侵权', '知识产权', '内容抄袭'] },
];

// 微博举报页对两类投诉强制要求“来源链接”（提交字段 originalUrl）。
// 判定按“本条生效的投诉类型 + 具体原因”，与四端约定一致：
//   不实信息 · 造谣传谣 → 参考来源链接；权益投诉 · 内容抄袭 → 原作品链接。
export const originalUrlRules = [
  { category: '不实信息', reason: '造谣传谣', label: '参考来源链接' },
  { category: '权益投诉', reason: '内容抄袭', label: '原作品链接' },
];

/** 按“本条生效的投诉类型/具体原因”判断是否需要来源链接，返回 { required, label }。 */
export function needsOriginalUrl(number, reason) {
  const choice = complaintCatalog.find((item) => item.number === Number(number));
  const effectiveReason = String(reason ?? '').trim();
  if (!choice || !effectiveReason) return { required: false, label: '' };
  const rule = originalUrlRules.find((item) => item.category === choice.category && item.reason === effectiveReason);
  return rule ? { required: true, label: rule.label } : { required: false, label: '' };
}

/** 校验并返回可用的来源链接（trim 后 http/https、长度 ≤ 2048）；不符合时返回 ''（按未填写处理）。 */
export function normalizeOriginalUrl(value) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 2048 || /\s|[\u0000-\u001f\u007f]/u.test(text)) return '';
  let url;
  try {
    url = new URL(text);
  } catch {
    return '';
  }
  return /^https?:$/.test(url.protocol) && url.hostname ? text : '';
}

const complaintHosts = new Set([
  't.cn', 'weibo.com', 'www.weibo.com', 'm.weibo.cn', 'weibo.cn',
  'service.account.weibo.com',
]);

// 管理员页/发布端共用的链接规范化：统一 https、校验微博域名，
// 并把旧版 weibo.cn/sinaurl 直达链接转成 reportspamobile 举报页。
// t.cn 短链保留原样，由客户端跟随跳转（浏览器端会受到 CORS 限制）。
export function normalizeComplaintLink(value) {
  const text = String(value || '').trim();
  if (!text) throw new Error('链接为空');
  // 旧版也接受裸微博 ID（15 位以上）；直接转成帖子举报页。
  if (/^\d{15,24}$/.test(text)) {
    return new URL('https://service.account.weibo.com/reportspamobile?rid=' + text + '&type=1&from=20000');
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('链接地址无效');
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('只支持 HTTP/HTTPS 链接');
  const host = url.hostname.toLowerCase();
  if (!complaintHosts.has(host)) {
    throw new Error('只支持微博链接（weibo.com、m.weibo.cn、t.cn、service.account.weibo.com）');
  }
  if (url.protocol === 'http:') url.protocol = 'https:';
  if ((host === 'weibo.cn' || host === 'www.weibo.cn') && url.pathname === '/sinaurl') {
    const goto = url.searchParams.get('goto') || '';
    let decoded = goto;
    try { decoded = decodeURIComponent(goto); } catch { /* keep raw */ }
    const match = decoded.match(/(?:comment_id|rid)(?:=|%3D)(\d{10,})/i);
    if (!match) throw new Error('无法从该微博直达链接解析举报 ID');
    const type = /comment/i.test(decoded) ? '2' : '1';
    return new URL('https://service.account.weibo.com/reportspamobile?rid=' + match[1]
      + '&type=' + type + '&from=' + (type === '2' ? '40000' : '20000'));
  }
  if (host === 't.cn') return url;
  if (host === 'service.account.weibo.com') {
    if (!url.pathname.startsWith('/reportspamobile')) {
      throw new Error('举报页地址应以 /reportspamobile 开头');
    }
    if (!url.searchParams.get('rid')) throw new Error('举报页链接缺少 rid');
    if (!url.searchParams.get('type')) url.searchParams.set('type', '1');
    if (!url.searchParams.get('from')) {
      url.searchParams.set('from', url.searchParams.get('type') === '1' ? '20000' : '40000');
    }
    return url;
  }
  if (host === 'm.weibo.cn') {
    if (!/^\/(?:detail|status)\/[A-Za-z0-9]+$/.test(url.pathname)
        && !/^\/u\/\d{4,20}$/.test(url.pathname)) {
      throw new Error('仅支持微博帖子或用户主页链接');
    }
    return url;
  }
  if (!/^\/(?:u\/)?\d{4,20}(?:\/[A-Za-z0-9]+)?$/.test(url.pathname)
      && !/^\/detail\/[A-Za-z0-9]+$/.test(url.pathname)) {
    throw new Error('仅支持微博帖子或用户主页链接');
  }
  return url;
}
