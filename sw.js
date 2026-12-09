/* Recipe Box offline helper.
   Keeps a copy of the app after your first visit so it opens with no connection.
   Your recipes themselves already live on your device; this just caches the page. */
var CACHE = 'recipe-box-shell-v2';
var EXT = 'recipe-box-libs-v1';
var IMG = 'recipe-box-images-v1';
var EXT_HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'tessdata.projectnaptha.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
var scope = self.registration.scope;
var PAGE = scope + 'index.html';

self.addEventListener('install', function(e){
  e.waitUntil(
    caches.open(CACHE).then(function(c){
      return fetch(PAGE, { cache: 'reload' }).then(function(res){ if(res && res.ok) return c.put(PAGE, res); });
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.filter(function(k){ return k !== CACHE && k !== EXT && k !== IMG; }).map(function(k){ return caches.delete(k); }));
    }).then(function(){ return self.clients.claim(); })
  );
});

function networkFirstPage(req){
  return new Promise(function(resolve){
    var settled = false;
    function fromCache(){
      return caches.open(CACHE).then(function(c){ return c.match(PAGE); });
    }
    var timer = setTimeout(function(){
      /* a slow connection shouldn't make you wait: show the saved copy, and keep updating in the background */
      fromCache().then(function(hit){ if(hit && !settled){ settled = true; resolve(hit); } });
    }, 4000);
    fetch(req).then(function(res){
      clearTimeout(timer);
      if(res && res.ok && res.type !== 'opaque'){
        var copy = res.clone();
        caches.open(CACHE).then(function(c){ c.put(PAGE, copy); });
      }
      if(!settled){ settled = true; resolve(res); }
    }).catch(function(){
      clearTimeout(timer);
      fromCache().then(function(hit){
        if(settled) return;
        settled = true;
        resolve(hit || new Response('<h3>Recipe Box is offline</h3><p>Open it once while online so it can save itself for offline use.</p>', { status: 503, headers: { 'Content-Type': 'text/html' } }));
      });
    });
  });
}

self.addEventListener('fetch', function(e){
  var req = e.request;
  if(req.method !== 'GET') return;
  var url = new URL(req.url);
  if(url.origin === self.location.origin){
    if(req.mode === 'navigate' || url.pathname === new URL(PAGE).pathname || url.pathname === new URL(scope).pathname){
      e.respondWith(networkFirstPage(req));
    }
    return;
  }
  if(req.destination === 'image'){
    /* recipe cover photos that live on other websites: keep the ones you've looked at so they still show offline */
    e.respondWith(
      caches.open(IMG).then(function(c){
        return c.match(req).then(function(hit){
          var net = fetch(req).then(function(res){
            if(res && (res.ok || res.type === 'opaque')){
              c.put(req, res.clone());
              c.keys().then(function(keys){ if(keys.length > 120) c.delete(keys[0]); });
            }
            return res;
          }).catch(function(){ return hit; });
          return hit || net;
        });
      })
    );
    return;
  }
  var isLib = EXT_HOSTS.indexOf(url.hostname) !== -1 || (url.hostname === 'www.gstatic.com' && url.pathname.indexOf('/firebasejs/') === 0);
  if(!isLib) return;
  /* helper libraries (sign-in and photo reading) - keep a copy the first time they're used so they work offline later */
  e.respondWith(
    caches.open(EXT).then(function(c){
      return c.match(req).then(function(hit){
        if(hit) return hit;
        return fetch(req).then(function(res){
          if(res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
          return res;
        });
      });
    })
  );
});
