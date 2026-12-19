// JavaScript strings injected into the WebView. Kept as pure builders so they can be tested.
// The page's own origin and cookies are used, so the httpOnly `auth` cookie is sent.

export type NativeFetchInit = {
  id: string;
  url: string;
  method: 'GET' | 'POST';
  body?: unknown;
  /** Extra request headers (e.g. x-vgh-mobile). Content-Type is added when there is a body. */
  headers?: Record<string, string>;
};

export function buildNativeFetchScript(init: NativeFetchInit): string {
  const payload = JSON.stringify({
    id: init.id,
    url: init.url,
    method: init.method,
    body: init.body === undefined ? null : JSON.stringify(init.body),
    headers: init.headers ?? {},
  });
  return `(function(){
  var p = ${payload};
  var send = function(ok, status, body){
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'native-result', id:p.id, ok:ok, status:status, body:body}));
  };
  var headers = {};
  for (var k in p.headers) { if (Object.prototype.hasOwnProperty.call(p.headers, k)) headers[k] = p.headers[k]; }
  if (p.body !== null) headers['Content-Type'] = 'application/json';
  fetch(p.url, {method:p.method, credentials:'include', headers:headers, body:p.body === null ? undefined : p.body})
    .then(function(r){
      return r.text().then(function(t){
        var parsed = null;
        try { parsed = t ? JSON.parse(t) : null; } catch(e) { parsed = null; }
        send(r.ok, r.status, parsed);
      });
    })
    .catch(function(){ send(false, 0, null); });
})();
true;`;
}

export function buildNavigateScript(url: string): string {
  return `window.location.assign(${JSON.stringify(url)}); true;`;
}

/** Runs before page load: marks the page as inside the app and reports location changes of SPA routes. */
export const REPORT_LOCATION_SCRIPT = `(function(){
  if (window.__vghNativeHooked) return;
  window.__vghNativeHooked = true;
  var report = function(){
    try { window.ReactNativeWebView.postMessage(JSON.stringify({type:'location', path: location.pathname + location.search})); } catch(e) {}
  };
  var wrap = function(name){
    var orig = history[name];
    history[name] = function(){ var r = orig.apply(this, arguments); setTimeout(report, 0); return r; };
  };
  wrap('pushState'); wrap('replaceState');
  window.addEventListener('popstate', report);
  window.addEventListener('hashchange', report);
  report();
})();
true;`;
