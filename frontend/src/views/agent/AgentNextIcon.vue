<script setup lang="ts">
// Shared line icons. Brand and conversation glyphs follow the user's original agent-web-console.html.
// `back` aliases `left`; `more` is the production secondary-menu glyph.
defineProps<{ name: string }>()
</script>

<template>
  <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <template v-if="name==='logo'"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="3.2"/></template>
    <template v-else-if="name==='chat'"><path d="M21 11.5a8.4 8.4 0 01-9 8.4 8.9 8.9 0 01-3.8-.9L3 21l1.9-5.1A8.4 8.4 0 013 11.5 8.4 8.4 0 0112 3a8.4 8.4 0 019 8.5z"/></template>
    <template v-else-if="name==='skill'"><path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></template>
    <template v-else-if="name==='kb'"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5"/></template>
    <template v-else-if="name==='role'"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20a6.5 6.5 0 0 0-4-6"/></template>
    <template v-else-if="name==='mcp'"><path d="M9 7V3M15 7V3"/><path d="M6 7h12v4a6 6 0 0 1-12 0z"/><path d="M12 17v4"/></template>
    <template v-else-if="name==='model'"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></template>
    <template v-else-if="name==='plus'"><path d="M12 5v14M5 12h14"/></template>
    <template v-else-if="name==='panel'"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></template>
    <template v-else-if="name==='sidebar'"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></template>
    <template v-else-if="name==='evidence'"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></template>
    <template v-else-if="name==='send'"><path d="M12 19V5M6 11l6-6 6 6"/></template>
    <template v-else-if="name==='stop'"><rect x="7" y="7" width="10" height="10" rx="1.5"/></template>
    <template v-else-if="name==='attach'"><path d="M20.5 11.5l-8.4 8.4a5 5 0 0 1-7.1-7.1l8.4-8.4a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/></template>
    <template v-else-if="name==='copy'"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></template>
    <template v-else-if="name==='refresh'"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/></template>
    <template v-else-if="name==='up'"><path d="M7 10v10H4V10z"/><path d="M7 10l4-7a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7"/></template>
    <g v-else-if="name==='down'" transform="rotate(180 12 12)"><path d="M7 10v10H4V10z"/><path d="M7 10l4-7a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7"/></g>
    <template v-else-if="name==='edit'"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></template>
    <template v-else-if="name==='search'"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></template>
    <template v-else-if="name==='file'"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></template>
    <template v-else-if="name==='folder'"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></template>
    <template v-else-if="name==='check'"><path d="M5 12.5l4.5 4.5L19 7.5"/></template>
    <template v-else-if="name==='x'"><path d="M6 6l12 12M18 6L6 18"/></template>
    <template v-else-if="name==='alert'"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.2v.3"/></template>
    <template v-else-if="name==='clock'"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></template>
    <template v-else-if="name==='trash'"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></template>
    <template v-else-if="name==='menu'"><path d="M4 7h16M4 12h16M4 17h16"/></template>
    <template v-else-if="name==='chev'"><path d="M6 9l6 6 6-6"/></template>
    <template v-else-if="name==='left' || name==='back'"><path d="M15 6l-6 6 6 6"/></template>
    <template v-else-if="name==='right'"><path d="M9 6l6 6-6 6"/></template>
    <template v-else-if="name==='info'"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.4"/></template>
    <template v-else-if="name==='db'"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/></template>
    <template v-else-if="name==='upload'"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></template>
    <template v-else-if="name==='tool'"><path d="M14.7 6.3a4 4 0 0 0 5.3 5.3l-8.6 8.6a2.1 2.1 0 0 1-3-3z"/><path d="M14.7 6.3L17.5 3.5"/></template>
    <template v-else-if="name==='spark'"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"/></template>
    <template v-else-if="name==='history'"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 8v4l3 2"/></template>
    <template v-else-if="name==='box'"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></template>
    <template v-else-if="name==='memory'"><path d="M7 4h10v16l-5-3.5L7 20z"/></template>
    <template v-else-if="name==='layers'"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></template>
    <template v-else-if="name==='user'"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></template>
    <template v-else-if="name==='branch'"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 7v10M6 12h4a4 4 0 0 0 4-4V7.5M16 12h-2"/></template>
    <template v-else-if="name==='more'"><path d="M5 12h.01M12 12h.01M19 12h.01"/></template>
  </svg>
</template>
