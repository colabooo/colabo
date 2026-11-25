/** Words that say a chart's unit somewhere on its slide (lint unit-missing). */
export const UNIT = /단위|[%％$€£¥₩]|(^|\s)in (billions|millions|thousands|\$|%)|억|만|원|천|조|명|건|개|곳|배|시간|분|초|billion|million|thousand|percent|hours?|minutes?|days?|users|\bpp\b|%p/i;

// What a bracket made of nothing else is a unit. Joined words only where the joined word is no other ("조명", "조건", "만개").
const SCALE = "십|백|천|만|십만|백만|천만|억|십억|백억|천억|조|십조|백조";
const WORD = new RegExp(`^(?:%p?|％|pp|(?:US|A|C|HK)?[$€£¥₩](?:k|m|mn|bn|b|tn)?|${SCALE}|(?:십|백|천|만|십만|백만|천만|억|십억|백억|천억)(?:원|명|건|달러|유로|위안|엔|톤)|(?:조|십조|백조)(?:원|달러)`
  + "|원|달러|유로|엔|위안|명|건|개|곳|배|시간|분|초|개월|권|대|회|톤|점|쪽|편|billions?|millions?|thousands?|percent|hours?|minutes?|days?|users|people|mn|bn|tn)$", "i");
const PER = /^(?:kg|g|t|km|㎡|m²|kWh|MWh|GB|TB|L|리터|일|월|년|주|분기|인|day|week|month|quarter|year|hour|minute|second|person|user)$/i;
/** No unit is longer; what is, is not read as one. */
const UNIT_MAX = 40;
const isUnit = (t: string): boolean => {
  const bare = t.trim().replace(/^(?:단위|units?)\s*[:：]\s*/i, "").replace(/^in\s+/i, "");
  if (!bare || bare.length > UNIT_MAX || !UNIT.test(bare)) return false;
  if (/^%\s+of\s+[a-z ]+$/i.test(bare)) return true;
  // "억 원", "만 명/월", "$ millions", "건 / 10만 명"
  const [top, ...per] = bare.split(/\s*\/\s*|\s+per\s+/i).map((p) => p.trim().split(/\s+/).map((w) => w.replace(/^1(?:,?0)*(?=\D)/, "")));
  return top.every((w) => WORD.test(w)) && per.every((ws) => ws.every((w) => WORD.test(w) || PER.test(w)));
};
/** The unit line a chart's rows ask for: the one unit its series' headers all give in brackets ("처리(건/일)": "단위: 건/일");
 * undefined where a bracket says something else ("매출(연결)", "Visitors (2025)") or the series differ. */
export function headerUnit(rows: string | undefined): string | undefined {
  const heads = (rows ?? "").split("\n")[0].split("\t").slice(1).map((h) => h.trim()).filter(Boolean);
  // Every series has it: a heading with none may count something else (W6 re-review n6).
  const units = new Set(heads.map((h) => /\(([^()]+)\)\s*$/.exec(h)?.[1].trim()).map((u) => (u && isUnit(u) ? u : undefined)));
  const [only] = units;
  if (units.size !== 1 || only === undefined) return undefined;
  const unit = only.replace(/^(?:단위|units?)\s*[:：]\s*/i, "");
  return `${/[가-힯]/.test(rows!) ? "단위" : "Unit"}: ${unit}`;
}
