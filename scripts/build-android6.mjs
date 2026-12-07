import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const lightningcss = require('lightningcss');
const esbuild = require('esbuild');
const babel = require('@babel/core');
const presetEnv = require('@babel/preset-env');

const rootDir = path.resolve(import.meta.dirname, '..');
const distLegacyDir = path.join(rootDir, 'dist-android6');
const targetAssetsDir = path.join(rootDir, 'android', 'app-legacy6', 'src', 'main', 'assets', 'public');

/**
 * Unwraps top-level `@layer name { ... }` blocks and strips `@layer a, b;` statements
 * so Android 6 WebViews older than Chrome 99 (which ignore `@layer`) apply all styles cleanly.
 */
function unwrapAtLayers(css) {
  let out = '';
  let i = 0;
  const n = css.length;

  while (i < n) {
    if (css.startsWith('@layer', i) && (i === 0 || /[\s};]/.test(css[i - 1]))) {
      let j = i + 6;
      while (j < n && css[j] !== '{' && css[j] !== ';') {
        j++;
      }
      if (j < n && css[j] === ';') {
        i = j + 1;
        continue;
      }
      if (j < n && css[j] === '{') {
        let depth = 1;
        let k = j + 1;
        while (k < n && depth > 0) {
          const ch = css[k];
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
          k++;
        }
        const inner = css.slice(j + 1, k - 1);
        out += unwrapAtLayers(inner);
        i = k;
        continue;
      }
    }
    out += css[i];
    i++;
  }
  return out;
}

/**
 * Inlines static `:root,:host` theme variables (`--color-*`, `--spacing`, `--font-*`, `--text-*`,
 * `--radius-*`, etc., excluding dynamic `--tw-*` utility vars) so even stock Android 6.0 WebView
 * (Chrome 44-48, which lacks CSS custom properties `var(--...)`) renders colors, spacing, and fonts.
 */
function inlineStaticRootVars(minifiedCss) {
  const vars = new Map();
  const rootRe = /:root(?:,:host)?\{([^}]+)\}/g;
  let match;
  while ((match = rootRe.exec(minifiedCss)) !== null) {
    const body = match[1];
    for (const decl of body.split(';')) {
      const colonIdx = decl.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = decl.slice(0, colonIdx).trim();
      const val = decl.slice(colonIdx + 1).trim();
      if (key.startsWith('--') && !key.startsWith('--tw-') && val.length > 0) {
        vars.set(key, val);
      }
    }
  }
  if (vars.size === 0) return minifiedCss;

  let out = minifiedCss;
  for (let pass = 0; pass < 3; pass++) {
    const next = out.replace(/var\((--[a-zA-Z0-9_-]+)(?:\s*,\s*([^)]+))?\)/g, (full, name) => {
      if (vars.has(name)) {
        return vars.get(name);
      }
      return full;
    });
    if (next === out) break;
    out = next;
  }
  return out;
}

/**
 * Downlevels CSS for Android 6 WebView (Chrome 44-106):
 * 1) Unwraps `@layer` blocks (Chrome < 99)
 * 2) Runs lightningcss targeting Chrome 44 to convert `oklch(...)`, `#rrggbbaa`,
 *    logical `inset` properties, and modern media syntax into classic CSS.
 * 3) Inlines static `:root,:host` theme custom properties (`--color-*`, `--spacing`, etc.),
 *    strips ` in oklab` from gradient directions, and re-runs lightningcss so `calc(.25rem * 4)`
 *    and colors fold cleanly for Chrome 44+.
 */
function downlevelCssForAndroid6(rawCss) {
  const unwrapped = unwrapAtLayers(rawCss);
  const pass1 = lightningcss.transform({
    filename: 'android6-pass1.css',
    code: Buffer.from(unwrapped, 'utf8'),
    minify: true,
    targets: {
      chrome: 44 << 16,
    },
  });
  const pass1Css = Buffer.from(pass1.code).toString('utf8');
  const inlined = inlineStaticRootVars(pass1Css).replace(/\s+in\s+oklab\b/g, '');
  const pass2 = lightningcss.transform({
    filename: 'android6-pass2.css',
    code: Buffer.from(inlined, 'utf8'),
    minify: true,
    targets: {
      chrome: 44 << 16,
    },
  });
  return Buffer.from(pass2.code).toString('utf8');
}

/**
 * Transpiles an ESM Vite bundle into a classic ES5-compatible IIFE script (Chrome 44+):
 * 1) esbuild converts ESM + modern syntax to ES2015 IIFE
 * 2) Babel @babel/preset-env lowers remaining ES2015+ syntax (arrow, const/let, classes,
 *    destructuring, for-of, spread, async/await -> native generators) for Chrome 44+
 *    without requiring regeneratorRuntime (Chrome 39+ supports native generators).
 */
function transpileJsForAndroid6(rawJs, fileName) {
  const step1 = esbuild.transformSync(rawJs, {
    target: 'es2015',
    format: 'iife',
    minify: false,
  });
  const step2 = babel.transformSync(step1.code, {
    filename: fileName,
    compact: true,
    comments: false,
    sourceType: 'script',
    presets: [
      [
        presetEnv,
        {
          targets: { chrome: '44' },
          modules: false,
          bugfixes: true,
        },
      ],
    ],
  });
  if (!step2 || !step2.code) {
    throw new Error(`Babel transform returned empty output for ${fileName}`);
  }
  const code = step2.code;

  // Validate classic ES5 script syntax and absence of unsupported constructs
  new Function(code);
  if (code.includes('regeneratorRuntime')) {
    throw new Error(`Unexpected regeneratorRuntime reference in ${fileName}`);
  }
  if (/\?\./.test(code)) {
    throw new Error(`Optional chaining (?.) still present in ${fileName}`);
  }
  if (/\basync\s+(function|\(|[a-zA-Z_$])/.test(code)) {
    throw new Error(`Async keyword still present in ${fileName}`);
  }
  return code;
}

/**
 * Rewrites index.html for Android 6 WebView (Chrome 44+):
 * - Injects classic-ES5 runtime polyfills (Object.assign/entries/values/fromEntries/hasOwn,
 *   Array.from/includes/find/findIndex/fill/flat/flatMap/at, String.padStart/padEnd/replaceAll,
 *   Promise.finally, queueMicrotask, AbortController, ResizeObserver, IntersectionObserver,
 *   URLSearchParams, NodeList.forEach, Element.append)
 * - Injects a classic-ES5 error & 6-second render watchdog overlay so failures never show a silent black screen
 * - Converts `<script type="module" crossorigin src="...">` to classic `<script src="..."></script>`
 *   placed right before `</body>` (after `<div id="root"></div>`)
 */
function transformHtmlForAndroid6(html) {
  const polyfillAndWatchdog = `<script>
(function(){
  if(typeof globalThis==='undefined'){window.globalThis=window;}
  if(!Object.assign){
    Object.assign=function(target){
      if(target==null){throw new TypeError('Cannot convert undefined or null to object');}
      var to=Object(target);
      for(var i=1;i<arguments.length;i++){
        var src=arguments[i];
        if(src!=null){
          for(var k in src){
            if(Object.prototype.hasOwnProperty.call(src,k)){to[k]=src[k];}
          }
        }
      }
      return to;
    };
  }
  if(!Object.hasOwn){
    Object.hasOwn=function(o,k){return Object.prototype.hasOwnProperty.call(o,k);};
  }
  if(!Object.entries){
    Object.entries=function(obj){
      var keys=Object.keys(obj),i=keys.length,res=new Array(i);
      while(i--){res[i]=[keys[i],obj[keys[i]]];}
      return res;
    };
  }
  if(!Object.values){
    Object.values=function(obj){
      var keys=Object.keys(obj),i=keys.length,res=new Array(i);
      while(i--){res[i]=obj[keys[i]];}
      return res;
    };
  }
  if(!Object.fromEntries){
    Object.fromEntries=function(iter){
      var obj={};
      if(!iter)return obj;
      if(Array.isArray(iter)){
        for(var i=0;i<iter.length;i++){if(iter[i])obj[iter[i][0]]=iter[i][1];}
      }else if(typeof iter.forEach==='function'){
        iter.forEach(function(v,k){obj[k]=v;});
      }
      return obj;
    };
  }
  if(!Array.from){
    Array.from=function(arrayLike,mapFn,thisArg){
      if(arrayLike==null){throw new TypeError('Array.from requires an array-like object');}
      var items=Object(arrayLike);
      var out=[];
      if(typeof Symbol!=='undefined'&&Symbol.iterator&&typeof items[Symbol.iterator]==='function'){
        var it=items[Symbol.iterator]();
        var step;
        var idx=0;
        while(!(step=it.next()).done){
          out.push(mapFn?mapFn.call(thisArg,step.value,idx):step.value);
          idx++;
        }
        return out;
      }
      var len=Number(items.length)||0;
      for(var i=0;i<len;i++){
        var val=items[i];
        out.push(mapFn?mapFn.call(thisArg,val,i):val);
      }
      return out;
    };
  }
  if(!Array.prototype.includes){
    Array.prototype.includes=function(val,from){
      var o=Object(this),len=o.length>>>0;
      if(len===0)return false;
      var n=from|0;
      var k=Math.max(n>=0?n:len-Math.abs(n),0);
      while(k<len){
        if(o[k]===val||(o[k]!==o[k]&&val!==val))return true;
        k++;
      }
      return false;
    };
  }
  if(!Array.prototype.find){
    Array.prototype.find=function(pred,thisArg){
      var o=Object(this),len=o.length>>>0;
      for(var i=0;i<len;i++){if(pred.call(thisArg,o[i],i,o))return o[i];}
      return undefined;
    };
  }
  if(!Array.prototype.findIndex){
    Array.prototype.findIndex=function(pred,thisArg){
      var o=Object(this),len=o.length>>>0;
      for(var i=0;i<len;i++){if(pred.call(thisArg,o[i],i,o))return i;}
      return -1;
    };
  }
  if(!Array.prototype.fill){
    Array.prototype.fill=function(val,start,end){
      var o=Object(this),len=o.length>>>0;
      var s=start>>0;
      var k=s<0?Math.max(len+s,0):Math.min(s,len);
      var e=end===undefined?len:end>>0;
      var fin=e<0?Math.max(len+e,0):Math.min(e,len);
      while(k<fin){o[k]=val;k++;}
      return o;
    };
  }
  if(!Array.prototype.flat){
    Array.prototype.flat=function(depth){
      var d=depth===undefined?1:Number(depth);
      var res=[];
      (function flatten(arr,lvl){
        for(var i=0;i<arr.length;i++){
          if(Array.isArray(arr[i])&&lvl>0){flatten(arr[i],lvl-1);}
          else{res.push(arr[i]);}
        }
      })(this,d);
      return res;
    };
  }
  if(!Array.prototype.flatMap){
    Array.prototype.flatMap=function(fn,thisArg){
      return this.map(fn,thisArg).flat(1);
    };
  }
  if(!Array.prototype.at){
    Array.prototype.at=function(n){
      n=Math.trunc?Math.trunc(n)||0:(n|0);
      if(n<0)n+=this.length;
      if(n<0||n>=this.length)return undefined;
      return this[n];
    };
  }
  if(!String.prototype.padStart){
    String.prototype.padStart=function(len,pad){
      var s=String(this);
      len=len>>0;
      if(s.length>=len)return s;
      pad=String(pad===undefined?' ':pad);
      if(!pad)return s;
      var fill='';
      while(fill.length+s.length<len){fill+=pad;}
      return fill.slice(0,len-s.length)+s;
    };
  }
  if(!String.prototype.padEnd){
    String.prototype.padEnd=function(len,pad){
      var s=String(this);
      len=len>>0;
      if(s.length>=len)return s;
      pad=String(pad===undefined?' ':pad);
      if(!pad)return s;
      var fill='';
      while(s.length+fill.length<len){fill+=pad;}
      return s+fill.slice(0,len-s.length);
    };
  }
  if(!String.prototype.replaceAll){
    String.prototype.replaceAll=function(s,r){
      if(s instanceof RegExp){return this.replace(s,r);}
      return this.split(String(s)).join(String(r));
    };
  }
  if(!String.prototype.includes){
    String.prototype.includes=function(search,start){return this.indexOf(search,start||0)!==-1;};
  }
  if(!String.prototype.startsWith){
    String.prototype.startsWith=function(search,pos){pos=pos||0;return this.substr(pos,search.length)===search;};
  }
  if(!String.prototype.endsWith){
    String.prototype.endsWith=function(search,len){
      if(len===undefined||len>this.length)len=this.length;
      return this.substring(len-search.length,len)===search;
    };
  }
  if(typeof Promise!=='undefined'&&!Promise.prototype.finally){
    Promise.prototype.finally=function(cb){
      var P=this.constructor;
      return this.then(
        function(v){return P.resolve(cb()).then(function(){return v;});},
        function(e){return P.resolve(cb()).then(function(){throw e;});}
      );
    };
  }
  if(typeof window.queueMicrotask!=='function'){
    window.queueMicrotask=function(cb){
      if(typeof Promise!=='undefined'){
        Promise.resolve().then(cb).catch(function(e){setTimeout(function(){throw e;},0);});
      }else{
        setTimeout(cb,0);
      }
    };
  }
  if(typeof window.AbortController==='undefined'){
    window.AbortController=function(){
      var listeners=[];
      this.signal={
        aborted:false,
        addEventListener:function(t,fn){if(t==='abort'&&typeof fn==='function')listeners.push(fn);},
        removeEventListener:function(t,fn){listeners=listeners.filter(function(x){return x!==fn;});}
      };
      var sig=this.signal;
      this.abort=function(){
        if(sig.aborted)return;
        sig.aborted=true;
        for(var i=0;i<listeners.length;i++){try{listeners[i]();}catch(e){}}
      };
    };
  }
  if(typeof window.ResizeObserver==='undefined'){
    window.ResizeObserver=function(){
      this.observe=function(){};
      this.unobserve=function(){};
      this.disconnect=function(){};
    };
  }
  if(typeof window.IntersectionObserver==='undefined'){
    window.IntersectionObserver=function(){
      this.observe=function(){};
      this.unobserve=function(){};
      this.disconnect=function(){};
    };
  }
  var needsUsp=typeof window.URLSearchParams==='undefined';
  if(!needsUsp){
    try{needsUsp=new window.URLSearchParams({a:'1'}).toString()!=='a=1';}
    catch(e){needsUsp=true;}
  }
  if(needsUsp){
    window.URLSearchParams=function(init){
      this._m={};
      if(typeof init==='string'){
        var q=init.replace(/^\\?/,'');
        if(q){
          var parts=q.split('&');
          for(var i=0;i<parts.length;i++){
            var kv=parts[i].split('=');
            var k=decodeURIComponent(kv[0]||'');
            var v=decodeURIComponent((kv[1]||'').replace(/\\+/g,' '));
            if(k)this._m[k]=v;
          }
        }
      }else if(Array.isArray(init)){
        for(var j=0;j<init.length;j++){
          if(init[j]&&init[j].length>=2){this._m[String(init[j][0])]=String(init[j][1]);}
        }
      }else if(init&&typeof init==='object'){
        if(typeof init.forEach==='function'){
          var self=this;
          init.forEach(function(v,k){self._m[String(k)]=String(v);});
        }else{
          for(var key in init){
            if(Object.prototype.hasOwnProperty.call(init,key)){
              this._m[String(key)]=String(init[key]);
            }
          }
        }
      }
      this.get=function(k){return Object.prototype.hasOwnProperty.call(this._m,k)?this._m[k]:null;};
      this.set=function(k,v){this._m[String(k)]=String(v);};
      this.append=function(k,v){this._m[String(k)]=String(v);};
      this.delete=function(k){delete this._m[String(k)];};
      this.has=function(k){return Object.prototype.hasOwnProperty.call(this._m,k);};
      this.forEach=function(cb,thisArg){
        for(var k in this._m){
          if(Object.prototype.hasOwnProperty.call(this._m,k)){cb.call(thisArg,this._m[k],k,this);}
        }
      };
      this.toString=function(){
        var arr=[];
        for(var k in this._m){
          if(Object.prototype.hasOwnProperty.call(this._m,k)){
            arr.push(encodeURIComponent(k)+'='+encodeURIComponent(this._m[k]));
          }
        }
        return arr.join('&');
      };
    };
  }
  if(typeof NodeList!=='undefined'&&NodeList.prototype&&!NodeList.prototype.forEach){
    NodeList.prototype.forEach=Array.prototype.forEach;
  }
  if(typeof Element!=='undefined'&&Element.prototype&&!Element.prototype.append){
    Element.prototype.append=function(){
      for(var i=0;i<arguments.length;i++){
        var arg=arguments[i];
        this.appendChild(arg instanceof Node?arg:document.createTextNode(String(arg)));
      }
    };
  }

  // Diagnostic fallback so Android 6 STB never stays silently black if an error occurs
  var errors=[];
  function showDiag(reason){
    try{
      var root=document.getElementById('root');
      if(root&&root.childNodes&&root.childNodes.length>0)return;
      var box=document.getElementById('jasma-legacy-diag');
      if(!box){
        box=document.createElement('div');
        box.id='jasma-legacy-diag';
        box.style.cssText='position:fixed;top:0;left:0;right:0;bottom:0;z-index:999999;background:#090d16;color:#f8fafc;font-family:sans-serif;padding:28px;overflow:auto;';
        document.body.appendChild(box);
      }
      var ua=navigator.userAgent||'unknown';
      var cm=ua.match(/Chrome\\/([0-9.]+)/);
      var ver=cm?cm[1]:'tidak terdeteksi';
      box.innerHTML=
        '<div style="max-width:760px;margin:0 auto;border:1px solid #334155;border-radius:12px;padding:20px;background:#0f172a;">'+
        '<h2 style="margin:0 0 8px 0;color:#34d399;font-size:20px;">Jasma v5.3 (Android 6) — Diagnostik WebView</h2>'+
        '<p style="margin:0 0 12px 0;color:#cbd5e1;font-size:14px;">Layar utama gagal dirender otomatis. Informasi di bawah membantu identifikasi kendala di STB:</p>'+
        '<div style="font-size:13px;line-height:1.6;background:#020617;padding:12px;border-radius:8px;border:1px solid #1e293b;word-break:break-word;">'+
        '<div><b>Alasan:</b> '+String(reason).replace(/</g,'&lt;')+'</div>'+
        '<div><b>WebView Chrome:</b> '+ver+'</div>'+
        '<div><b>URL:</b> '+location.href+'</div>'+
        '<div><b>User-Agent:</b> '+ua.replace(/</g,'&lt;')+'</div>'+
        (errors.length?'<div style="margin-top:8px;color:#fda4af;"><b>Log Error:</b><br/>'+errors.join('<br/>').replace(/</g,'&lt;')+'</div>':'')+
        '</div>'+
        '<p style="margin:12px 0 0 0;color:#94a3b8;font-size:12px;">Jika versi WebView Chrome sangat lama, perbarui <b>Android System WebView (maks. v106 untuk Android 6)</b> lalu buka ulang aplikasi.</p>'+
        '</div>';
    }catch(e){}
  }
  window.onerror=function(msg,src,line,col){
    errors.push(String(msg)+' @ '+(src||'')+':'+(line||0)+':'+(col||0));
    setTimeout(function(){showDiag('JavaScript Runtime Error');},400);
  };
  if(window.addEventListener){
    window.addEventListener('unhandledrejection',function(ev){
      var r=ev&&ev.reason?(ev.reason.message||String(ev.reason)):'Unhandled Promise Rejection';
      errors.push('Promise: '+r);
    });
  }
  setTimeout(function(){
    var root=document.getElementById('root');
    if(!root||!root.childNodes||root.childNodes.length===0){
      showDiag('Aplikasi tidak muncul dalam 6 detik (kemungkinan script belum tereksekusi).');
    }
  },6000);
})();
</script>`;

  let out = html;

  // Extract module script tag(s) and convert them to classic <script src="..."></script> at end of <body>
  const classicScripts = [];
  out = out.replace(
    /<script\s+[^>]*type=["']module["'][^>]*src=["']([^"']+)["'][^>]*><\/script>/gi,
    (_m, src) => {
      classicScripts.push(`<script src="${src}"></script>`);
      return '';
    }
  );
  // Also handle reversed attribute order (src before type="module")
  out = out.replace(
    /<script\s+[^>]*src=["']([^"']+)["'][^>]*type=["']module["'][^>]*><\/script>/gi,
    (_m, src) => {
      classicScripts.push(`<script src="${src}"></script>`);
      return '';
    }
  );

  // Remove crossorigin from local asset stylesheets so old WebView doesn't trip on CORS attributes
  out = out.replace(
    /<link\s+rel=["']stylesheet["']\s+crossorigin\s+href=["'](\/assets\/[^"']+)["']\s*\/?>/gi,
    '<link rel="stylesheet" href="$1">'
  );

  // Make external Google Fonts non-render-blocking so offline STBs never stall on a black screen waiting for DNS
  out = out.replace(
    /<link\s+[^>]*href=["']https:\/\/fonts\.googleapis\.com\/[^"']+["'][^>]*>/gi,
    (tag) => tag.replace(/rel=["']stylesheet["']/i, 'rel="stylesheet" media="print" onload="this.media=\'all\'"')
  );

  // Inject polyfills + watchdog at the very top of <head>
  if (out.includes('<head>')) {
    out = out.replace('<head>', `<head>\n    ${polyfillAndWatchdog}`);
  } else {
    out = `${polyfillAndWatchdog}\n${out}`;
  }

  // Place classic scripts right before </body> so <div id="root"></div> exists immediately
  if (classicScripts.length > 0) {
    const scriptsBlock = classicScripts.join('\n    ');
    if (out.includes('</body>')) {
      out = out.replace('</body>', `    ${scriptsBlock}\n  </body>`);
    } else {
      out += `\n${scriptsBlock}`;
    }
  }

  return out;
}

console.log('[Android 6] Building Vite bundle with legacy target...');
execSync('node ./node_modules/vite/bin/vite.js build', {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    JASMA_LEGACY6: 'true',
  },
});

const assetsDir = path.join(distLegacyDir, 'assets');

// 1. Transpile JS bundles to classic ES5-compatible IIFE (Chrome 44+)
const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
for (const file of jsFiles) {
  const filePath = path.join(assetsDir, file);
  const raw = fs.readFileSync(filePath, 'utf8');
  const transpiled = transpileJsForAndroid6(raw, file);
  fs.writeFileSync(filePath, transpiled, 'utf8');
  console.log(`[Android 6] Transpiled JS ${file}: ${raw.length} -> ${transpiled.length} bytes (classic ES5 IIFE, Chrome 44+)`);
}

// 2. Downlevel CSS bundles for Chrome 44+
const cssFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.css'));
for (const file of cssFiles) {
  const filePath = path.join(assetsDir, file);
  const raw = fs.readFileSync(filePath, 'utf8');
  const converted = downlevelCssForAndroid6(raw);
  fs.writeFileSync(filePath, converted, 'utf8');
  const oklchLeft = (converted.match(/oklch\(/g) || []).length;
  const layerLeft = (converted.match(/@layer[\s{]/g) || []).length;
  const hex8Left = (converted.match(/#[0-9a-fA-F]{8}\b/g) || []).length;
  console.log(
    `[Android 6] Downleveled CSS ${file}: ${raw.length} -> ${converted.length} bytes (oklch: ${oklchLeft}, @layer: ${layerLeft}, hex8: ${hex8Left})`
  );
  if (oklchLeft > 0 || layerLeft > 0 || hex8Left > 0) {
    throw new Error(`CSS downlevel incomplete for ${file}: oklch=${oklchLeft}, @layer=${layerLeft}, hex8=${hex8Left}`);
  }
}

// 3. Rewrite index.html (strip type="module", add ES5 polyfills + diagnostic watchdog)
const indexPath = path.join(distLegacyDir, 'index.html');
const indexHtml = fs.readFileSync(indexPath, 'utf8');
const transformedHtml = transformHtmlForAndroid6(indexHtml);
if (/type=["']module["']/i.test(transformedHtml)) {
  throw new Error('index.html still contains type="module" after Android 6 transform!');
}
fs.writeFileSync(indexPath, transformedHtml, 'utf8');
console.log('[Android 6] Transformed index.html to classic script mode + ES5 polyfills + watchdog');

// 4. Sync to android/app-legacy6/src/main/assets/public
fs.rmSync(targetAssetsDir, { recursive: true, force: true });
fs.mkdirSync(path.dirname(targetAssetsDir), { recursive: true });
fs.cpSync(distLegacyDir, targetAssetsDir, { recursive: true, force: true });
console.log(`[Android 6] Copied Android 6 web assets -> ${targetAssetsDir}`);
