(() => {
  const shadow = window.__QC && window.__QC.S.shadow;
  if (!shadow) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./theme.css', location.href).href;
  shadow.appendChild(link);
})();
