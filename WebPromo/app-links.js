// Points every link marked with data-app-path (signup, login) at the shop app configured in config.js.
(function () {
  var appUrl = ((window.MASSAGEFLOW_CONFIG || {}).appUrl || '').replace(/\/+$/, '');
  if (!appUrl) return;
  document.querySelectorAll('a[data-app-path]').forEach(function (link) {
    link.href = appUrl + link.getAttribute('data-app-path');
  });
})();
