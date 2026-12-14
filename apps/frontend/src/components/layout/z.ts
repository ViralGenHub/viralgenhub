// One z-index scale for the app shell. Keep in step with theme.extend.zIndex in
// apps/frontend/tailwind.config.cjs (classes: z-toolbar, z-menu, z-modal, z-toast).
// Floating menus are portalled to document.body and use `menu`, so they always
// draw above the calendar toolbar controls (`toolbar`).
export const Z = {
  toolbar: 500,
  menu: 1000,
  modal: 1100,
  toast: 1200,
} as const;
