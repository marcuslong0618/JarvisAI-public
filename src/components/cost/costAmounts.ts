/**
 * COST-CCSWITCH-01：成本金额展示格式化。
 *
 * 金额来源有三种口径，展示时必须严格区分，避免把美元当成人民币：
 * - 手机端本地账本：micro CNY 整数（见 `formatCnyAmount`）；
 * - 电脑端 CC Switch：USD 浮点（接口保留 6 位小数）；
 * - 折算后人民币：USD × 汇率。
 *
 * 统一规则：四舍五入到有限小数位（USD 4 位、CNY 2 位，均 ≤ 6 位），
 * 不直接输出浮点噪声（例如 7.200000000000001）。
 */

export const MAX_USD_TO_CNY_RATE = 20;

function roundTo(value: number, digits: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** USD → 展示字符串，统一 2 位小数。 */
export function formatUsdAmount(usd: number | null | undefined): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) {
    return '未配置';
  }
  const rounded = roundTo(usd, 2);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}US$${Math.abs(rounded).toFixed(2)}`;
}

/** CNY 展示字符串，固定 2 位小数；null 表示未配置，绝不渲染成 ¥0.00。 */
export function formatCnyFromYuan(cny: number | null | undefined): string {
  if (cny === null || cny === undefined || !Number.isFinite(cny)) {
    return '未配置';
  }
  const rounded = roundTo(cny, 2);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}¥${Math.abs(rounded).toFixed(2)}`;
}

/** USD → CNY 的纯函数换算：仅在展示层使用，不进入任何硬停判定。 */
export function usdToCny(usd: number, rate: number): number {
  if (!Number.isFinite(usd) || !Number.isFinite(rate)) {
    return 0;
  }
  return roundTo(usd * rate, 2);
}

/** 双币展示：`US$1.2345 · ¥8.89`。 */
export function formatUsdCny(
  usd: number | null | undefined,
  rate: number,
): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) {
    return '未配置';
  }
  return `${formatUsdAmount(usd)} · ${formatCnyFromYuan(usdToCny(usd, rate))}`;
}

export type RateValidation =
  | { ok: true; rate: number }
  | { ok: false; message: string };

/**
 * 汇率输入校验：0 < rate <= 20，最多 6 位小数。
 * 非法输入只给中文提示，绝不落库。
 */
export function validateUsdToCnyRate(input: string): RateValidation {
  const text = input.trim();
  if (text.length === 0) {
    return { ok: false, message: '请输入 USD→CNY 汇率，例如 7.2。' };
  }
  if (!/^\d+(\.\d+)?$/.test(text)) {
    return { ok: false, message: '汇率只能是数字，例如 7.2。' };
  }
  const rate = Number(text);
  if (!Number.isFinite(rate) || rate <= 0) {
    return { ok: false, message: '汇率必须大于 0。' };
  }
  if (rate > MAX_USD_TO_CNY_RATE) {
    return { ok: false, message: '汇率不能大于 20。' };
  }
  const fraction = text.split('.')[1];
  if (fraction !== undefined && fraction.length > 6) {
    return { ok: false, message: '汇率最多保留 6 位小数。' };
  }
  return { ok: true, rate };
}

/** 本地时间戳 → `MM-DD`（趋势图轴标签）。 */
export function dayLabelFromMs(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => (value < 10 ? `0${value}` : String(value));
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 本地时间戳 → `YYYY-MM-DD`（用于补零对齐与无障碍文案）。 */
export function dayKeyFromMs(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => (value < 10 ? `0${value}` : String(value));
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
