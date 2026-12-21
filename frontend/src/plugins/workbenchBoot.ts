// Lazy authenticated ERP workbench bundle: loads Element Plus component CSS first, then project ERP overrides (base.css),
// then installs Element Plus plugins and returns the AppShell wrapper before the first protected ERP route renders.
import './elementPlusStyles'
import '../styles/base.css'

export { WorkbenchShell, installWorkbench } from './workbenchCore'
