/* Pre-paint theme. External file: the production CSP forbids inline scripts.
   Stored choice wins; otherwise follow the OS. Keep in sync with use-theme.ts. */
(function () {
  try {
    var stored = null;
    try {
      stored = window.localStorage.getItem('pdf-libre-theme');
    } catch (e) {}
    var dark =
      stored === 'dark' ||
      (stored !== 'light' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (e) {}
})();
