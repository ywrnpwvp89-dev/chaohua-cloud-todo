const fanComplaints = '饭圈投诉专区';

// The numbered choices follow the supplied Weibo category screenshot, with
// the five quick complaint reasons expanded under the fan complaint category.
// Weibo's community rules confirm those five reasons:
// https://service.account.weibo.com/h5/roles/gongyue
// The support center confirms the two additional sets of nested choices:
// https://kefu.weibo.com/faqdetail?id=21580
// https://kefu.weibo.com/faqdetail?id=21716
export const complaintCatalog = [
  { number: 1, category: '违法信息' },
  { number: 2, category: '色情低俗' },
  { number: 3, category: '时政有害信息' },
  { number: 4, category: '网络暴力' },
  { number: 5, category: fanComplaints, reason: '饭圈谩骂' },
  { number: 6, category: fanComplaints, reason: '刷量控评' },
  { number: 7, category: fanComplaints, reason: '饭圈不友善' },
  { number: 8, category: fanComplaints, reason: '造谣爆料' },
  { number: 9, category: fanComplaints, reason: '拉踩引战' },
  { number: 10, category: '人身攻击', reasons: ['不友善言论', '侮辱谩骂'] },
  { number: 11, category: '不实信息', reasons: ['其他不实信息'] },
  { number: 12, category: '违规营销' },
  { number: 13, category: '不良价值导向' },
  { number: 14, category: '涉未成年人' },
  { number: 15, category: '诈骗信息' },
  { number: 16, category: '未添加AI标识' },
  { number: 17, category: '垃圾行为或内容' },
  { number: 18, category: '权益投诉' },
];
