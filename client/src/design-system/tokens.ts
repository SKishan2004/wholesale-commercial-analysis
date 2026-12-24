/**
 * Mobileum Corporate Blue Design Tokens
 * Crisp, sharp-edged, zero-fluff enterprise theme with IBM Plex typography.
 */

export const COLORS = {
  navyDeep: '#071a38',
  navy: '#0b2347',
  navySoft: '#163b70',
  blue: '#0044b8',
  blueHover: '#003594',
  teal: '#0369a1',
  green: '#067647',
  greenText: '#05603a',
  red: '#b42318',
  redText: '#912018',
  amber: '#b54708',
  amberText: '#93370d',
  slateMuted: '#475569',
  slateLight: '#8fa3bd',
  border: '#c9d4e3',
  gridLine: '#e6ecf4',
  canvas: '#eaeff5',
  surface: '#ffffff'
} as const;

export const CHART_PALETTE = [
  COLORS.blue,
  COLORS.navy,
  COLORS.teal,
  COLORS.green,
  '#1d4ed8',
  '#334e68',
  '#0c4a6e',
  '#486581',
  COLORS.slateLight
] as const;

export const CHART_TOOLTIP_BASE = {
  backgroundColor: '#071a38',
  borderColor: '#0044b8',
  borderWidth: 1,
  borderRadius: 0,
  textStyle: { color: '#ffffff', fontSize: 11, fontFamily: 'IBM Plex Sans, system-ui, sans-serif' },
  extraCssText: 'box-shadow: 0 2px 8px rgba(7, 26, 56, 0.25);'
};

export const CHART_LEGEND_BASE = {
  top: 0,
  right: 0,
  itemWidth: 10,
  itemHeight: 10,
  icon: 'rect',
  textStyle: { color: '#334e68', fontSize: 10, fontWeight: 600, fontFamily: 'IBM Plex Sans, system-ui, sans-serif' }
};

export function fmtCompact(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
  return String(Math.round(v));
}

export function buildRevenueWaterfallOption(params: {
  incomingRevenue: number;
  subscriberRevenue: number;
  totalRevenue: number;
  wholesaleCost: number;
  netProfit: number;
  currency: string;
}) {
  const { incomingRevenue, subscriberRevenue, totalRevenue, wholesaleCost, netProfit, currency } = params;
  const fmtCurr = (val: number) =>
    `${currency} ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const netProfitOffset = netProfit >= 0 ? 0 : netProfit;
  const netProfitAbs = Math.abs(netProfit);
  const costBase = Math.max(0, totalRevenue - wholesaleCost);
  const costOffset = netProfit >= 0 ? costBase : 0;

  return {
    tooltip: {
      ...CHART_TOOLTIP_BASE,
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (items: any[]) => {
        const valBar = items.find(i => i.seriesName === 'Amount');
        if (!valBar) return '';
        const labels = [incomingRevenue, subscriberRevenue, totalRevenue, -wholesaleCost, netProfit];
        return `<strong>${valBar.name}</strong><br/>${fmtCurr(labels[valBar.dataIndex] ?? 0)}`;
      }
    },
    grid: { left: 8, right: 12, top: 20, bottom: 8, containLabel: true },
    xAxis: {
      type: 'category',
      data: ['Incoming Rev', 'Outgoing Rev', 'Total Rev', 'Cost', 'Net Profit'],
      axisLine: { lineStyle: { color: '#9fb0c7' } },
      axisTick: { show: false },
      axisLabel: { color: COLORS.navy, fontSize: 10, fontWeight: 600 }
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: COLORS.gridLine } },
      axisLabel: { color: COLORS.slateMuted, fontSize: 10, formatter: (v: number) => fmtCompact(v) }
    },
    series: [
      {
        name: 'Offset',
        type: 'bar',
        stack: 'bridge',
        silent: true,
        itemStyle: { color: 'transparent', borderColor: 'transparent' },
        data: [0, incomingRevenue, 0, costOffset, netProfitOffset]
      },
      {
        name: 'Amount',
        type: 'bar',
        stack: 'bridge',
        barMaxWidth: 42,
        label: {
          show: true,
          position: 'top',
          fontSize: 10,
          fontWeight: 700,
          color: COLORS.navy,
          fontFamily: 'IBM Plex Mono, monospace',
          formatter: (p: any) => {
            const actual = [incomingRevenue, subscriberRevenue, totalRevenue, -wholesaleCost, netProfit][p.dataIndex] ?? 0;
            return fmtCompact(actual);
          }
        },
        data: [
          { value: incomingRevenue, itemStyle: { color: COLORS.teal } },
          { value: subscriberRevenue, itemStyle: { color: COLORS.blue } },
          { value: totalRevenue, itemStyle: { color: COLORS.navy } },
          { value: netProfit >= 0 ? wholesaleCost : totalRevenue, itemStyle: { color: COLORS.red } },
          { value: netProfitAbs, itemStyle: { color: netProfit >= 0 ? COLORS.green : COLORS.red } }
        ]
      }
    ]
  };
}
