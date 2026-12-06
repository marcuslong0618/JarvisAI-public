import {
  ToolExecutionError,
  type AgentTool,
  type ToolExecutionResult,
} from '@/types/tools';

/**
 * JAI-02：纯本地安全计算与财务/单位换算工具（smart_calc）。
 *
 * 严禁使用 eval 或 Function；四则/幂运算采用递归下降解析器。
 * 支持模式：
 * - expression：安全算术表达式（+ - * / % ^ 与括号）
 * - compound：复利与定投计算
 * - mortgage：等额本息房贷与多期限对比
 * - unit：常用长度/重量/温度/存储单位换算
 */

export const SMART_CALC_TOOL_NAME = 'smart_calc';

export interface SmartCalcPayload {
  mode: 'expression' | 'compound' | 'mortgage' | 'unit';
  summary: string;
  result: number;
  unit?: string;
  metrics: { label: string; value: string; subtext?: string }[];
  table?: {
    headers: string[];
    rows: string[][];
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

const MAX_EXPR_LENGTH = 256;
const MAX_RECURSION_DEPTH = 32;

/** 安全递归下降算术求值器（零 eval / Function，有界长度与深度）。 */
export function evaluateSafeExpression(raw: string): number {
  const input = raw.replace(/\s+/g, '');
  if (input.length > MAX_EXPR_LENGTH) {
    throw new ToolExecutionError(`表达式长度超出上限（${MAX_EXPR_LENGTH} 字符）。`, 'invalid_arguments');
  }
  if (input.length === 0 || !/^[0-9+\-*/%^().]+$/.test(input)) {
    throw new ToolExecutionError('表达式包含不支持的字符。', 'invalid_arguments');
  }
  let pos = 0;
  let depth = 0;

  function enterDepth(): void {
    depth += 1;
    if (depth > MAX_RECURSION_DEPTH) {
      throw new ToolExecutionError('表达式嵌套层级过深。', 'invalid_arguments');
    }
  }

  function exitDepth(): void {
    depth -= 1;
  }

  function parseExpr(): number {
    enterDepth();
    try {
      let left = parseTerm();
      while (pos < input.length && (input[pos] === '+' || input[pos] === '-')) {
        const op = input[pos++];
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    } finally {
      exitDepth();
    }
  }

  function parseTerm(): number {
    let left = parsePower();
    while (
      pos < input.length &&
      (input[pos] === '*' || input[pos] === '/' || input[pos] === '%')
    ) {
      const op = input[pos++];
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new ToolExecutionError('除数不能为 0。', 'invalid_arguments');
      }
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  }

  function parsePower(): number {
    enterDepth();
    try {
      const base = parseUnary();
      if (pos < input.length && input[pos] === '^') {
        pos += 1;
        const exp = parsePower();
        const powered = Math.pow(base, exp);
        if (!Number.isFinite(powered)) {
          throw new ToolExecutionError('幂运算结果超出数值范围。', 'invalid_arguments');
        }
        return powered;
      }
      return base;
    } finally {
      exitDepth();
    }
  }

  function parseUnary(): number {
    if (input[pos] === '-') {
      pos += 1;
      return -parseUnary();
    }
    if (input[pos] === '+') {
      pos += 1;
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (input[pos] === '(') {
      pos += 1;
      const val = parseExpr();
      if (input[pos] !== ')') {
        throw new ToolExecutionError('括号不匹配。', 'invalid_arguments');
      }
      pos += 1;
      return val;
    }
    const start = pos;
    let dots = 0;
    while (
      pos < input.length &&
      ((input[pos]! >= '0' && input[pos]! <= '9') || input[pos] === '.')
    ) {
      if (input[pos] === '.') {
        dots += 1;
        if (dots > 1) {
          throw new ToolExecutionError('数字格式非法。', 'invalid_arguments');
        }
      }
      pos += 1;
    }
    if (pos === start) {
      throw new ToolExecutionError('表达式语法错误。', 'invalid_arguments');
    }
    const num = Number(input.slice(start, pos));
    if (!Number.isFinite(num)) {
      throw new ToolExecutionError('数值超出计算范围。', 'invalid_arguments');
    }
    return num;
  }

  const result = parseExpr();
  if (pos !== input.length || !Number.isFinite(result)) {
    throw new ToolExecutionError('表达式解析未完整结束。', 'invalid_arguments');
  }
  return result;
}

function calcMortgageMonthly(principalYuan: number, annualRatePct: number, years: number): {
  monthly: number;
  totalPayment: number;
  totalInterest: number;
} {
  const months = Math.max(1, Math.round(years * 12));
  const monthlyRate = annualRatePct / 100 / 12;
  if (monthlyRate === 0) {
    const monthly = principalYuan / months;
    return { monthly, totalPayment: principalYuan, totalInterest: 0 };
  }
  const factor = Math.pow(1 + monthlyRate, months);
  const monthly = (principalYuan * monthlyRate * factor) / (factor - 1);
  const totalPayment = monthly * months;
  const totalInterest = totalPayment - principalYuan;
  return { monthly, totalPayment, totalInterest };
}

const LENGTH_TO_M: Readonly<Record<string, number>> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  ft: 0.3048,
  mi: 1609.344,
};

const WEIGHT_TO_KG: Readonly<Record<string, number>> = {
  g: 0.001,
  kg: 1,
  lb: 0.45359237,
  oz: 0.028349523125,
};

const DATA_TO_BYTE: Readonly<Record<string, number>> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
  tb: 1024 ** 4,
};

function convertUnit(value: number, fromRaw: string, toRaw: string): number {
  const from = fromRaw.trim().toLowerCase();
  const to = toRaw.trim().toLowerCase();
  if (from === to) return value;

  if (LENGTH_TO_M[from] !== undefined && LENGTH_TO_M[to] !== undefined) {
    return (value * LENGTH_TO_M[from]) / LENGTH_TO_M[to];
  }
  if (WEIGHT_TO_KG[from] !== undefined && WEIGHT_TO_KG[to] !== undefined) {
    return (value * WEIGHT_TO_KG[from]) / WEIGHT_TO_KG[to];
  }
  if (DATA_TO_BYTE[from] !== undefined && DATA_TO_BYTE[to] !== undefined) {
    return (value * DATA_TO_BYTE[from]) / DATA_TO_BYTE[to];
  }
  if ((from === 'c' || from === 'f' || from === 'k') && (to === 'c' || to === 'f' || to === 'k')) {
    const celsius = from === 'c' ? value : from === 'f' ? (value - 32) * (5 / 9) : value - 273.15;
    if (to === 'c') return celsius;
    if (to === 'f') return celsius * (9 / 5) + 32;
    return celsius + 273.15;
  }

  throw new ToolExecutionError(`不支持从「${fromRaw}」换算到「${toRaw}」。`, 'invalid_arguments');
}

export function createSmartCalcTool(): AgentTool<Record<string, unknown>> {
  return {
    name: SMART_CALC_TOOL_NAME,
    description:
      '纯本地高精度计算器：支持算术表达式（expression）、复利/定投（compound）、等额本息房贷对比（mortgage）、单位换算（unit）。',
    parameters: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          description: '计算模式：expression | compound | mortgage | unit',
        },
        expression: { type: 'string', description: '算术表达式，如 (120+80)*1.08' },
        principal: { type: 'number', description: '初始本金（元，用于 compound）' },
        monthlyContribution: { type: 'number', description: '每月定投（元，用于 compound）' },
        principalWan: { type: 'number', description: '贷款总额（万元，用于 mortgage）' },
        annualRatePct: { type: 'number', description: '年利率百分比，如 3.5' },
        years: { type: 'number', description: '年限，如 30' },
        value: { type: 'number', description: '待换算数值（用于 unit）' },
        fromUnit: { type: 'string', description: '源单位，如 km/mi/kg/lb/C/F/GB/MB' },
        toUnit: { type: 'string', description: '目标单位' },
      },
      required: ['mode'],
      additionalProperties: false,
    },
    timeoutMs: 2_000,
    async execute(args): Promise<ToolExecutionResult> {
      const mode = String(args.mode ?? '').trim();

      if (mode === 'expression') {
        const expr = typeof args.expression === 'string' ? args.expression : '';
        const val = round4(evaluateSafeExpression(expr));
        const payload: SmartCalcPayload = {
          mode: 'expression',
          summary: `${expr} = ${val}`,
          result: val,
          metrics: [
            { label: '表达式', value: expr.trim() },
            { label: '精确结果', value: String(val) },
          ],
        };
        return { content: JSON.stringify(payload, null, 2), summary: payload.summary };
      }

      if (mode === 'compound') {
        const principal = typeof args.principal === 'number' ? args.principal : 0;
        const monthly = typeof args.monthlyContribution === 'number' ? args.monthlyContribution : 0;
        const ratePct = typeof args.annualRatePct === 'number' ? args.annualRatePct : 0;
        const years = typeof args.years === 'number' ? args.years : 1;
        if (years <= 0 || years > 100) {
          throw new ToolExecutionError('年限必须在 1~100 年之间。', 'invalid_arguments');
        }
        const r = ratePct / 100 / 12;
        let balance = principal;
        let invested = principal;
        const rows: string[][] = [];
        for (let y = 1; y <= Math.round(years); y += 1) {
          for (let m = 0; m < 12; m += 1) {
            balance = balance * (1 + r) + monthly;
            invested += monthly;
          }
          if (y === 1 || y % 5 === 0 || y === Math.round(years)) {
            rows.push([
              `第 ${y} 年`,
              `${round2(invested).toLocaleString()} 元`,
              `${round2(balance - invested).toLocaleString()} 元`,
              `${round2(balance).toLocaleString()} 元`,
            ]);
          }
        }
        const totalInterest = round2(balance - invested);
        const finalVal = round2(balance);
        const payload: SmartCalcPayload = {
          mode: 'compound',
          summary: `${years} 年期末总额 ${finalVal.toLocaleString()} 元（收益 ${totalInterest.toLocaleString()} 元）`,
          result: finalVal,
          unit: '元',
          metrics: [
            { label: '期末总资产', value: `${finalVal.toLocaleString()} 元` },
            { label: '累计投入', value: `${round2(invested).toLocaleString()} 元` },
            { label: '复利收益', value: `${totalInterest.toLocaleString()} 元` },
          ],
          table: {
            headers: ['年份', '累计本金', '累计收益', '期末资产'],
            rows,
          },
        };
        return { content: JSON.stringify(payload, null, 2), summary: payload.summary };
      }

      if (mode === 'mortgage') {
        const principalWan = typeof args.principalWan === 'number' ? args.principalWan : 100;
        const ratePct = typeof args.annualRatePct === 'number' ? args.annualRatePct : 3.5;
        const years = typeof args.years === 'number' ? args.years : 30;
        if (principalWan <= 0 || years <= 0 || years > 50) {
          throw new ToolExecutionError('贷款金额或年限不合法。', 'invalid_arguments');
        }
        const principalYuan = principalWan * 10_000;
        const main = calcMortgageMonthly(principalYuan, ratePct, years);
        const compareSet = Array.from(new Set([10, 20, 30, Math.round(years)])).sort((a, b) => a - b);
        const rows = compareSet.map((y) => {
          const item = calcMortgageMonthly(principalYuan, ratePct, y);
          return [
            `${y} 年`,
            `${round2(item.monthly).toLocaleString()} 元`,
            `${round2(item.totalInterest / 10_000).toFixed(2)} 万`,
            `${round2(item.totalPayment / 10_000).toFixed(2)} 万`,
          ];
        });
        const payload: SmartCalcPayload = {
          mode: 'mortgage',
          summary: `${principalWan}万/${years}年(${ratePct}%) 月供 ${round2(main.monthly).toLocaleString()} 元`,
          result: round2(main.monthly),
          unit: '元/月',
          metrics: [
            { label: '每月月供', value: `${round2(main.monthly).toLocaleString()} 元` },
            { label: '总利息', value: `${round2(main.totalInterest / 10_000).toFixed(2)} 万元` },
            { label: '还款总额', value: `${round2(main.totalPayment / 10_000).toFixed(2)} 万元` },
          ],
          table: {
            headers: ['期限', '月供', '总利息', '还款总额'],
            rows,
          },
        };
        return { content: JSON.stringify(payload, null, 2), summary: payload.summary };
      }

      if (mode === 'unit') {
        const value = typeof args.value === 'number' ? args.value : NaN;
        const fromUnit = typeof args.fromUnit === 'string' ? args.fromUnit : '';
        const toUnit = typeof args.toUnit === 'string' ? args.toUnit : '';
        if (!Number.isFinite(value) || fromUnit.trim().length === 0 || toUnit.trim().length === 0) {
          throw new ToolExecutionError('请提供数值、源单位与目标单位。', 'invalid_arguments');
        }
        const converted = round4(convertUnit(value, fromUnit, toUnit));
        const payload: SmartCalcPayload = {
          mode: 'unit',
          summary: `${value} ${fromUnit} = ${converted} ${toUnit}`,
          result: converted,
          unit: toUnit,
          metrics: [
            { label: `原值 (${fromUnit})`, value: String(value) },
            { label: `换算 (${toUnit})`, value: String(converted) },
          ],
        };
        return { content: JSON.stringify(payload, null, 2), summary: payload.summary };
      }

      throw new ToolExecutionError(`不支持的计算模式：${mode}`, 'invalid_arguments');
    },
  };
}
