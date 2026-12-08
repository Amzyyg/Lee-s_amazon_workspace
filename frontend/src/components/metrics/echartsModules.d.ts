// ECharts ships these public side-effect entrypoints (see "exports" in its package.json) without type declarations.
// They register exactly one chart/component each and export nothing, so a shorthand ambient declaration is enough.
declare module 'echarts/lib/chart/line'
declare module 'echarts/lib/chart/bar'
declare module 'echarts/lib/chart/pie'
declare module 'echarts/lib/component/grid'
declare module 'echarts/lib/component/legend'
declare module 'echarts/lib/component/tooltip'
declare module 'echarts/lib/component/axisPointer'
declare module 'echarts/lib/component/aria'
