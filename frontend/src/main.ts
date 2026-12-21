import './styles/tokens.css'
import './styles/foundation.css'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { bindWorkbenchApp } from './plugins/workbench'
import { router } from './router'

// Single Vue app: startup loads only shared tokens + native foundation CSS. Element Plus subset, its styles and AppShell
// load on demand through src/plugins/workbench.ts before the first authenticated non-standalone ERP route renders.
const app = createApp(App)
app.use(createPinia())
bindWorkbenchApp(app)
app.use(router)
app.mount('#app')
