import { customPinyin, pinyin } from 'pinyin-pro';

// 针对批发进销存常见多音字词组注册标准读音
customPinyin({
  商行: 'shāng háng',
  粮油行: 'liáng yóu háng',
  干货行: 'gān huò háng',
  副食行: 'fù shí háng',
  米行: 'mǐ háng',
  茶行: 'chá háng',
  长粒香: 'cháng lì xiāng',
  长粒米: 'cháng lì mǐ',
});

export interface PinyinIndex {
  pinyin_full: string;
  pinyin_initials: string;
}

/**
 * 为中文品名或往来单位自动生成全拼与首字母索引
 * 例：「东北黄米」 -> { pinyin_full: 'dongbeihuangmi', pinyin_initials: 'dbhm' }
 */
export function buildPinyinIndex(text: string): PinyinIndex {
  const cleaned = (text || '').trim();
  if (!cleaned) {
    return { pinyin_full: '', pinyin_initials: '' };
  }

  const fullArr = pinyin(cleaned, {
    toneType: 'none',
    type: 'array',
    nonZh: 'consecutive',
    v: true,
  });

  const firstArr = pinyin(cleaned, {
    pattern: 'first',
    toneType: 'none',
    type: 'array',
    nonZh: 'consecutive',
  });

  const normalize = (arr: string[]) =>
    arr
      .join('')
      .toLowerCase()
      .replace(/\s+/g, '');

  return {
    pinyin_full: normalize(fullArr),
    pinyin_initials: normalize(firstArr),
  };
}
