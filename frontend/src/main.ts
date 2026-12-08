import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { installElementPlus } from './plugins/elementPlus'
import './plugins/elementPlusStyles'
import { router } from './router'
import './styles/tokens.css'
import './styles/base.css'

// Element Plus: explicit subset (src/plugins) with the default zh-CN locale instead of the whole plugin + full CSS.
createApp(App).use(createPinia()).use(router).use(installElementPlus).mount('#app')
