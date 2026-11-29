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
