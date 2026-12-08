/// <reference path="./echartsModules.d.ts" />
// The ECharts engine as ONE lazily loaded module (imported only through the dynamic import in ./chartEngine.ts).
// Static named imports keep tree-shaking effective (a dynamic import of the `echarts/core` / `echarts/renderers`
// namespaces would keep every export of them). Features = exactly what TrendChartOption uses: line + bar + pie
// (doughnut) series, grid, legend, tooltip, axis pointer, aria and the canvas renderer. The lib/chart|component entries are ECharts' public
// side-effect modules: each registers itself in the shared extension registry that `echarts/core` uses.
import { init, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import 'echarts/lib/chart/line'
import 'echarts/lib/chart/bar'
import 'echarts/lib/chart/pie'
import 'echarts/lib/component/grid'
import 'echarts/lib/component/legend'
import 'echarts/lib/component/tooltip'
import 'echarts/lib/component/axisPointer'
import 'echarts/lib/component/aria'

use([CanvasRenderer])

export { init }
