import { describe, expect, it, jest } from '@jest/globals';
import { createDefaultJaiToolRegistry } from '@/services/jai/toolRegistry';
import { createMarketQuoteTool, resolveMarketSymbol } from '@/services/tools/marketQuoteTool';
import { createSmartCalcTool, evaluateSafeExpression } from '@/services/tools/smartCalcTool';
import { createWeatherTool } from '@/services/tools/weatherTool';
import type { FetchLike } from '@/services/tools/webFetchTool';

describe('JAI-02 zero-key tools', () => {
  it('registers market_quote, weather_forecast, and smart_calc as L0 tools', () => {
    const registry = createDefaultJaiToolRegistry();
    expect(registry.getRiskLevel('market_quote')).toBe('L0');
    expect(registry.getRiskLevel('weather_forecast')).toBe('L0');
    expect(registry.getRiskLevel('smart_calc')).toBe('L0');
  });

  it('market_quote resolves Chinese symbols and parses Yahoo Finance JSON', async () => {
    expect(resolveMarketSymbol('苹果')).toBe('AAPL');
    expect(resolveMarketSymbol('比特币')).toBe('BTC-USD');
    expect(resolveMarketSymbol('美元人民币')).toBe('CNY=X');

    const mockFetch: FetchLike = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: 'AAPL',
                currency: 'USD',
                regularMarketPrice: 230.5,
                chartPreviousClose: 225.0,
                regularMarketDayHigh: 231.0,
                regularMarketDayLow: 228.0,
                regularMarketTime: 1764900000,
              },
              timestamp: [1764800000, 1764900000],
              indicators: { quote: [{ close: [225.0, 230.5] }] },
            },
          ],
        },
      }),
    })) as unknown as FetchLike;

    const tool = createMarketQuoteTool(mockFetch);
    const res = await tool.execute(
      { query: '苹果', range: '5d' },
      { signal: new AbortController().signal, timeoutMs: 5000 },
    );
    const parsed = JSON.parse(res.content) as {
      symbol: string;
      price: number;
      changePercent: number;
      history: { date: string; close: number }[];
    };
    expect(parsed.symbol).toBe('AAPL');
    expect(parsed.price).toBe(230.5);
    expect(parsed.changePercent).toBe(2.44);
    expect(parsed.history).toHaveLength(2);
  });

  it('weather_forecast geocodes city and returns current + 7-day forecast', async () => {
    const mockFetch: FetchLike = jest.fn(async (url: string) => {
      if (url.includes('geocoding-api.open-meteo.com')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [{ name: '上海', country: '中国', latitude: 31.23, longitude: 121.47 }],
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          current: {
            temperature_2m: 14.5,
            apparent_temperature: 12.8,
            relative_humidity_2m: 62,
            weather_code: 1,
            wind_speed_10m: 11.2,
          },
          daily: {
            time: ['2026-12-05', '2026-12-06'],
            weather_code: [1, 61],
            temperature_2m_max: [16, 13],
            temperature_2m_min: [8, 7],
            precipitation_probability_max: [10, 80],
          },
        }),
      } as Response;
    }) as unknown as FetchLike;

    const tool = createWeatherTool(mockFetch);
    const res = await tool.execute(
      { city: '上海' },
      { signal: new AbortController().signal, timeoutMs: 5000 },
    );
    const parsed = JSON.parse(res.content) as {
      city: string;
      current: { temperatureC: number; condition: string };
      daily: { date: string; precipProbPct: number | null }[];
    };
    expect(parsed.city).toBe('上海');
    expect(parsed.current.temperatureC).toBe(14.5);
    expect(parsed.current.condition).toBe('多云');
    expect(parsed.daily).toHaveLength(2);
    expect(parsed.daily[1]?.precipProbPct).toBe(80);
  });

  it('smart_calc computes expressions, compound, mortgage, and unit conversions safely', async () => {
    expect(evaluateSafeExpression('(120 + 80) * 1.5 - 10^2')).toBe(200);
    expect(() => evaluateSafeExpression('process.exit(1)')).toThrow();

    const tool = createSmartCalcTool();
    const ctx = { signal: new AbortController().signal, timeoutMs: 2000 };

    const mortgageRes = await tool.execute(
      { mode: 'mortgage', principalWan: 100, annualRatePct: 3.5, years: 30 },
      ctx,
    );
    const mortgageJson = JSON.parse(mortgageRes.content) as {
      result: number;
      table?: { rows: string[][] };
    };
    expect(mortgageJson.result).toBeCloseTo(4490.45, 1);
    expect(mortgageJson.table?.rows.length).toBeGreaterThanOrEqual(3);

    const unitRes = await tool.execute(
      { mode: 'unit', value: 10, fromUnit: 'km', toUnit: 'mi' },
      ctx,
    );
    const unitJson = JSON.parse(unitRes.content) as { result: number };
    expect(unitJson.result).toBeCloseTo(6.2137, 3);

    // C-03 回归：长度、递归深度与幂运算溢出防护
    expect(() => evaluateSafeExpression('1+'.repeat(130) + '1')).toThrow();
    expect(() => evaluateSafeExpression('('.repeat(40) + '1' + ')'.repeat(40))).toThrow();
    expect(() => evaluateSafeExpression('9^9^9')).toThrow();
  });
});
