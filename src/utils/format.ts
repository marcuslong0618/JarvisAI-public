import type { EpochMs } from '@/types/jarvis-contracts';

const MICRO_PER_CNY = 1_000_000;

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function formatClock(epochMs: EpochMs): string {
  const date = new Date(epochMs);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatConversationTime(
  epochMs: EpochMs,
  nowMs: EpochMs = Date.now(),
): string {
  const date = new Date(epochMs);
  const now = new Date(nowMs);
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return formatClock(epochMs);
  }

  const yesterday = new Date(nowMs);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return '昨天';
  }

  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatDate(epochMs: EpochMs): string {
  const date = new Date(epochMs);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function formatMicroCny(microCny: number, digits = 2): string {
  return `¥${(microCny / MICRO_PER_CNY).toFixed(digits)}`;
}

export function formatTokenCount(value: number): string {
  return Math.max(0, Math.round(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatRatioPercent(value: number): string {
  return `${Math.round(Math.max(0, value) * 100)}%`;
}

/** 大数字缩写格式化（如 7.82B、210.4M、12.5K）；小于 10,000 保持千分位。 */
export function formatCompactTokenCount(value: number): string {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  if (safe >= 1_000_000_000) {
    return `${(safe / 1_000_000_000).toFixed(2)}B`;
  }
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1)}M`;
  }
  if (safe >= 10_000) {
    return `${(safe / 1_000).toFixed(1)}K`;
  }
  return formatTokenCount(safe);
}

/**
 * 用首条用户消息生成默认会话标题；保留一行、限制长度。
 */
export function deriveConversationTitle(text: string, maxLength = 22): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) {
    return '新对话';
  }

  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength)}…`
    : normalized;
}
