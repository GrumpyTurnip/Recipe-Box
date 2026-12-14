/* Recipe Box: helpers for reading a recipe from a web page link.
   Tries the page directly first; many sites block that, so it then falls back to
   public "CORS relay" services, and finally to the Jina reader (returns plain text). */
(function(){
"use strict";
window.rbFetchRawHtml = function(url){
  var attempts = [
    function(){ return fetch(url, { mode: "cors" }); },
    function(){ return fetch("https://api.allorigins.win/raw?url=" + encodeURIComponent(url)); },
    function(){ return fetch("https://corsproxy.io/?" + encodeURIComponent(url)); },
    function(){ return fetch("https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(url)); }
  ];
  function tryAttempt(i){
    if(i >= attempts.length) return Promise.reject(new Error("RAW_FETCH_FAILED"));
    return attempts[i]().then(function(res){
      if(!res.ok) throw new Error("HTTP " + res.status);
      return res.text();
    }).catch(function(){ return tryAttempt(i + 1); });
  }
  return tryAttempt(0);
};
window.rbFetchReadableText = function(url){
  return fetch("https://r.jina.ai/" + url).then(function(res){
    if(!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  });
};
/* strips markdown marks (links, images, headings, rules, quotes, bold, italics) from one line of reader text */
window.rbCleanMarkdown = function(line){
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/, '')
    .replace(/^[-*_]{3,}$/, '')
    .replace(/^[>|]+\s*/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
};
})();
