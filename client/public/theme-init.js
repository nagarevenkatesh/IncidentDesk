(() => {
  let preference = 'system';
  try {
    const saved = localStorage.getItem('incidentdesk-appearance');
    if (saved === 'light' || saved === 'dark' || saved === 'system') preference = saved;
  } catch {
    // The React theme provider will continue with a safe system default.
  }
  let systemDark = false;
  try { systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { /* Keep light as the safe fallback. */ }
  const resolved = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
})();
