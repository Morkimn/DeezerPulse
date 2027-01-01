import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";

const BLOCK_SIZE = 4 * 1024 * 1024;
export const HOOK_START = "\n;(function(){/*clean-deezer-hook:start*/";
export const HOOK_END = "/*clean-deezer-hook:end*/})();";

export function readAsarBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    throw new Error("Некорректный файл app.asar (слишком короткий).");
  }
  const headerSize = buffer.readUInt32LE(4);
  const jsonLength = buffer.readUInt32LE(12);
  const dataStart = 8 + headerSize;
  if (16 + jsonLength > buffer.length || dataStart > buffer.length) {
    throw new Error("Повреждённый заголовок app.asar.");
  }
  const header = JSON.parse(buffer.subarray(16, 16 + jsonLength).toString("utf8"));
  return { buffer, header, dataStart };
}

export async function readAsar(asarPath) {
  const buffer = await readFile(asarPath);
  return readAsarBuffer(buffer);
}

export function getMainEntry(asar) {
  const entry = asar?.header?.files?.build?.files?.["main.js"];
  if (!entry || entry.offset === undefined || entry.size === undefined) {
    throw new Error("В app.asar не найден build/main.js — неизвестная версия Deezer.");
  }
  return entry;
}

export function getMainSource(asar) {
  const entry = getMainEntry(asar);
  const start = asar.dataStart + Number(entry.offset);
  const end = start + Number(entry.size);
  if (end > asar.buffer.length) {
    throw new Error("Смещение build/main.js выходит за пределы app.asar.");
  }
  return asar.buffer.subarray(start, end).toString("utf8");
}

function computeIntegrity(contentBuf) {
  const hash = createHash("sha256").update(contentBuf).digest("hex");
  const blocks = [];
  for (let offset = 0; offset < contentBuf.length; offset += BLOCK_SIZE) {
    const slice = contentBuf.subarray(offset, Math.min(offset + BLOCK_SIZE, contentBuf.length));
    blocks.push(createHash("sha256").update(slice).digest("hex"));
  }
  if (!blocks.length) blocks.push(hash);
  return { algorithm: "SHA256", hash, blockSize: BLOCK_SIZE, blocks };
}

function canReplaceTail(files, main, offset) {
  for (const entry of Object.values(files)) {
    if (entry === main || entry.link || entry.unpacked) continue;
    if (entry.files) {
      if (!canReplaceTail(entry.files, main, offset)) return false;
    } else {
      const end = Number(entry.offset) + Number(entry.size);
      if (!Number.isSafeInteger(end) || end > offset) return false;
    }
  }
  return true;
}

export function buildPatchedAsarBuffer(asar, newMainSource) {
  const headerClone = structuredClone(asar.header);
  const mainBuf = Buffer.from(newMainSource, "utf8");
  let originalData = asar.buffer.subarray(asar.dataStart);

  const entry = headerClone.files.build.files["main.js"];
  const offset = Number(entry.offset);
  // Only discard the old script if no other packed entry needs those bytes.
  if (Number.isSafeInteger(offset) && offset >= 0 && offset <= originalData.length &&
      offset + Number(entry.size) === originalData.length &&
      canReplaceTail(headerClone.files, entry, offset)) {
    originalData = originalData.subarray(0, offset);
  }
  entry.offset = String(originalData.length);
  entry.size = mainBuf.length;
  entry.integrity = computeIntegrity(mainBuf);

  const jsonBuf = Buffer.from(JSON.stringify(headerClone), "utf8");
  const paddedLen = Math.ceil(jsonBuf.length / 4) * 4;
  const padLen = paddedLen - jsonBuf.length;
  const payloadSize = 4 + paddedLen;
  const headerSize = 4 + payloadSize;

  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(headerSize, 4);
  prefix.writeUInt32LE(payloadSize, 8);
  prefix.writeUInt32LE(jsonBuf.length, 12);

  return Buffer.concat([
    prefix,
    jsonBuf,
    padLen > 0 ? Buffer.alloc(padLen) : Buffer.alloc(0),
    originalData,
    mainBuf
  ]);
}

export function hasCleanDeezerHook(source) {
  return source.includes(HOOK_START) && source.includes(HOOK_END);
}

export function hasBetterDeezerHook(source) {
  return source.includes("/*better-deezer-hook*/");
}

export function stripCleanDeezerHook(source) {
  const start = source.indexOf(HOOK_START);
  if (start === -1) return { source, removed: false };
  const end = source.indexOf(HOOK_END, start);
  if (end === -1) {
    throw new Error("Найден повреждённый маркер CleanDeezer в build/main.js.");
  }
  return {
    source: source.slice(0, start) + source.slice(end + HOOK_END.length),
    removed: true
  };
}

export function buildHookSnippet(bundlePath, pluginsDir, nodePath = "") {
  const bundleLiteral = JSON.stringify(bundlePath);
  const pluginsLiteral = JSON.stringify(pluginsDir);
  const nodeLiteral = JSON.stringify(nodePath || "");
  return `${HOOK_START}try{
if(!process.env.DZ_DEVTOOLS)process.env.DZ_DEVTOOLS="yes";
var e=require("electron"),fs=require("fs"),path=require("path"),http=require("http"),crypto=require("crypto"),cp=require("child_process");
var bundlePath=${bundleLiteral};
var pluginsDir=${pluginsLiteral};
var savedNodePath=${nodeLiteral};
var re=/^https:\\/\\/([a-z0-9-]+\\.)*deezer\\.com\\//;
var startMinimized=process.argv.indexOf("--cd-minimized")!==-1;
var bridgeToken=crypto.randomBytes(24).toString("hex");
var bridgeUrl="";
var regKey="HKCU\\\\Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run";
var regName="CleanDeezerApp";
var powerBlockerId=null;
var miniWin=null;

function readAutostart(cb){
  if(process.platform!=="win32")return cb({enabled:false,minimized:false});
  cp.execFile("reg.exe",["query",regKey,"/v",regName],{windowsHide:true},function(err,out){
    if(err||!out)return cb({enabled:false,minimized:false});
    var s=String(out);
    cb({enabled:true,minimized:s.indexOf("--cd-minimized")!==-1});
  });
}

function writeAutostart(enabled,minimized,cb){
  if(process.platform!=="win32")return cb({enabled:false,minimized:false});
  if(!enabled){
    cp.execFile("reg.exe",["delete",regKey,"/v",regName,"/f"],{windowsHide:true},function(){cb({enabled:false,minimized:false})});
    return;
  }
  var val='"'+process.execPath+'"'+(minimized?" --cd-minimized":"");
  cp.execFile("reg.exe",["add",regKey,"/v",regName,"/t","REG_SZ","/d",val,"/f"],{windowsHide:true},function(err){
    cb({enabled:!err,minimized:Boolean(minimized)});
  });
}

var srv=http.createServer(function(req,res){
  var origin=req.headers.origin||"";
  if(origin==="https://www.deezer.com"||origin==="https://deezer.com"||((origin==="file://"||origin==="null")&&req.url==="/titlebar-action")){
    res.setHeader("Access-Control-Allow-Origin",origin);
  }
  res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers","Content-Type, X-CD-Token");
  res.setHeader("Access-Control-Allow-Private-Network","true");
  if(req.method==="OPTIONS"){res.writeHead(204);res.end();return;}
  if(req.headers["x-cd-token"]!==bridgeToken){res.writeHead(403);res.end();return;}

  if(req.method==="GET"&&req.url==="/autostart"){
    readAutostart(function(st){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(st));});
    return;
  }
  if(req.method==="GET"&&req.url==="/power-save"){
    var active=powerBlockerId!==null&&e.powerSaveBlocker.isStarted(powerBlockerId);
    res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({enabled:active}));
    return;
  }
  if(req.method==="GET"&&req.url==="/idle-time"){
    var idleSec=e.powerMonitor&&typeof e.powerMonitor.getSystemIdleTime==="function"?e.powerMonitor.getSystemIdleTime():null;
    res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({seconds:idleSec}));
    return;
  }
  function update(action,target){
    var root=path.resolve(pluginsDir,"..","..");
    var node=savedNodePath&&fs.existsSync(savedNodePath)?savedNodePath:"node";
    cp.execFile(node,[path.join(root,"mod","update.mjs"),action,String(target||"")],{cwd:root,windowsHide:true,timeout:45000},function(err,out){
      var result;
      try{result=JSON.parse(out);}catch(_){result={ok:false,error:err?err.message:"Ошибка обновления"};}
      res.writeHead(200,{"Content-Type":"application/json"});
      res.end(JSON.stringify(result));
      if(result.ok&&result.mode==="relaunch"){
        setTimeout(function(){
          var child=cp.spawn(node,[path.join(root,"mod","patcher.mjs"),"install","--deezer",process.execPath,"--relaunch"],{cwd:root,detached:true,stdio:"ignore",windowsHide:true});
          child.on("error",function(err){console.error(err);});
          child.unref();
        },500);
      }
    });
  }
  if(req.method==="GET"&&req.url==="/git-update-check")return update("check");
  if(req.method==="POST"&&(req.url==="/autostart"||req.url==="/save-lrc"||req.url==="/open-plugins"||req.url==="/rpc-service"||req.url==="/power-save"||req.url==="/devtools"||req.url==="/titlebar-theme"||req.url==="/titlebar-action"||req.url==="/miniplayer-pin"||req.url==="/git-update-apply"||req.url==="/uninstall-mod")){
    var raw="";
    req.on("data",function(c){raw+=c;if(raw.length>262144)req.destroy();});
    req.on("end",function(){
      var body={};try{body=JSON.parse(raw||"{}");}catch(_){}
      if(req.url==="/git-update-apply")return update(body.restore?"restore":"apply",body.target);
      if(req.url==="/uninstall-mod"){
        var uRoot=path.resolve(pluginsDir,"..","..");
        var uNode=savedNodePath&&fs.existsSync(savedNodePath)?savedNodePath:"node";
        res.writeHead(200,{"Content-Type":"application/json"});
        res.end(JSON.stringify({ok:true}));
        setTimeout(function(){
          var child=cp.spawn(uNode,[path.join(uRoot,"mod","patcher.mjs"),"uninstall","--deezer",process.execPath,"--relaunch"],{cwd:uRoot,detached:true,stdio:"ignore",windowsHide:true});
          child.on("error",function(err){console.error(err);});
          child.unref();
        },500);
        return;
      }
      if(req.url==="/miniplayer-pin"){
        var pinned=Boolean(body.pinned);
        try{
          if(miniWin&&!miniWin.isDestroyed()){
            miniWin.setAlwaysOnTop(pinned,"floating");
          }
          res.writeHead(200,{"Content-Type":"application/json"});
          res.end(JSON.stringify({ok:Boolean(miniWin&&!miniWin.isDestroyed()),pinned:pinned}));
        }catch(_){res.writeHead(500);res.end();}
        return;
      }
      if(req.url==="/titlebar-action"){
        var tbAct=String(body.action||"");
        var tbCode="";
        if(tbAct==="settings"){
          tbCode="(function(){var cd=window.CleanDeezer;if(!cd)return;if(cd._panelOpen)cd.closePanel();else cd.openPanel(cd._activeTab);})();";
        }else if(tbAct==="miniplayer"){
          tbCode="(function(){var cd=window.CleanDeezer;if(!cd)return;var m=cd.modules&&cd.modules.get('miniplayer');if(m&&m.active&&typeof m.toggle==='function')m.toggle();else if(cd.toast)cd.toast('Модуль «Мини-плеер» отключён в настройках');})();";
        }else if(tbAct!=="back"&&tbAct!=="forward"){
          res.writeHead(400);res.end();return;
        }
        try{
          var target=null;
          var allWc=e.webContents.getAllWebContents();
          for(var i=0;i<allWc.length;i++){
            var w=allWc[i];
            try{
              if(w&&!w.isDestroyed()&&re.test(String(w.getURL()||""))){target=w;break;}
            }catch(_){}
          }
          if(target){
            try{target.focus();}catch(_){}
            if(tbAct==="back"){
              if(typeof target.canGoBack==="function"&&target.canGoBack())target.goBack();
              else target.executeJavaScript("history.back()",true).catch(function(){});
            }else if(tbAct==="forward"){
              if(typeof target.canGoForward==="function"&&target.canGoForward())target.goForward();
              else target.executeJavaScript("history.forward()",true).catch(function(){});
            }else{
              target.executeJavaScript(tbCode,true).catch(function(){});
            }
          }
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:Boolean(target)}));
        }catch(_){res.writeHead(500);res.end();}
        return;
      }
      if(req.url==="/titlebar-theme"){
        var colorRe=/^#[0-9a-f]{6}$/i;
        var bg=colorRe.test(String(body.bg||""))?String(body.bg):"#121216";
        var fg=colorRe.test(String(body.fg||""))?String(body.fg):"#ffffff";
        var hv=colorRe.test(String(body.hover||""))?String(body.hover):"#23232d";
        var css="html,body{background:"+bg+" !important;color:"+fg+" !important;transition:background-color 180ms ease,color 180ms ease;}"
          +".topbar .svg-icon{fill:"+fg+" !important;}"
          +".topbar .button:hover{background:"+hv+" !important;}"
          +"#window-controls #btn-close:hover{background:#e81123 !important;}"
          +"#window-controls #btn-close:hover .svg-icon{fill:#ffffff !important;}";
        var js="(function(){var s=document.getElementById('cd-tb-theme');if(!s){s=document.createElement('style');s.id='cd-tb-theme';document.head.appendChild(s);}s.textContent="+JSON.stringify(css)+";})();";
        try{
          var wins=e.BrowserWindow.getAllWindows();
          wins.forEach(function(w){
            try{
              if(w&&!w.isDestroyed()&&w.webContents&&!w.webContents.isDestroyed()&&String(w.webContents.getURL()).indexOf("titlebar.html")!==-1){
                w.webContents.executeJavaScript(js).catch(function(){});
              }
            }catch(_){}
          });
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:true,bg:bg}));
        }catch(_){res.writeHead(500);res.end();}
        return;
      }
      if(req.url==="/autostart"){
        writeAutostart(Boolean(body.enabled),Boolean(body.minimized),function(st){
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify(st));
        });
        return;
      }
      if(req.url==="/power-save"){
        try{
          if(body.enabled){
            if(powerBlockerId===null||!e.powerSaveBlocker.isStarted(powerBlockerId)){
              powerBlockerId=e.powerSaveBlocker.start("prevent-display-sleep");
            }
          }else if(powerBlockerId!==null){
            if(e.powerSaveBlocker.isStarted(powerBlockerId))e.powerSaveBlocker.stop(powerBlockerId);
            powerBlockerId=null;
          }
          var isOn=powerBlockerId!==null&&e.powerSaveBlocker.isStarted(powerBlockerId);
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({enabled:isOn}));
        }catch(_){res.writeHead(500);res.end();}
        return;
      }
      if(req.url==="/devtools"){
        try{
          var targetWc=null;
          var dtWc=e.webContents.getAllWebContents();
          for(var di=0;di<dtWc.length;di++){
            var dw=dtWc[di];
            try{
              if(dw&&!dw.isDestroyed()&&re.test(String(dw.getURL()||""))){targetWc=dw;break;}
            }catch(_){}
          }
          if(!targetWc){
            var wins=e.BrowserWindow.getAllWindows();
            var w=wins&&wins[0];
            if(w&&w.webContents&&!w.webContents.isDestroyed())targetWc=w.webContents;
          }
          if(targetWc){
            if(targetWc.isDevToolsOpened())targetWc.closeDevTools();
            else targetWc.openDevTools({mode:"detach"});
          }
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:Boolean(targetWc)}));
        }catch(_){res.writeHead(500);res.end();}
        return;
      }
      if(req.url==="/open-plugins"){
        try{fs.mkdirSync(pluginsDir,{recursive:true});}catch(_){}
        e.shell.openPath(pluginsDir).then(function(errStr){
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:!errStr,path:pluginsDir}));
        }).catch(function(){res.writeHead(500);res.end();});
        return;
      }
      if(req.url==="/rpc-service"){
        var act=String(body.action||"");
        if(act!=="start"&&act!=="stop"&&act!=="restart"){res.writeHead(400);res.end();return;}
        var rawAppId=String(body.appId||"").trim();
        if(rawAppId&&!/^\\d{17,20}$/.test(rawAppId)){res.writeHead(400,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:false,error:"Некорректный Application ID (нужно 17–20 цифр)"}));return;}
        var projRoot=path.resolve(pluginsDir,"..","..");
        var rpcScript=path.join(projRoot,"discord-rpc","start.mjs");
        var nodeBin=(savedNodePath&&fs.existsSync(savedNodePath))?savedNodePath:(process.platform==="win32"?"node.exe":"node");
        var runRpc=function(cmd,extraArgs,cb){
          cp.execFile(nodeBin,[rpcScript,cmd].concat(extraArgs||[]),{cwd:projRoot,windowsHide:true,timeout:10000},function(err,out,errOut){
            var lines=String(errOut||"").trim().split(/\\r?\\n/).map(function(l){return l.trim();}).filter(Boolean);
            var errText=lines.find(function(l){return /^Error:/i.test(l);})||lines.find(function(l){return !/^at\\s/.test(l)&&!/^\\^+$/.test(l);})||(err?String(err.message||""):"");
            cb(!err,String(out||"").trim(),errText.replace(/^Error:\\s*/i,"").trim());
          });
        };
        if(act==="restart"){
          runRpc("stop",[],function(){
            setTimeout(function(){
              runRpc("start",rawAppId?["--app-id",rawAppId]:[],function(ok,out,errMsg){
                res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:ok,action:act,output:out,error:ok?"":errMsg}));
              });
            },450);
          });
        }else{
          runRpc(act,act==="start"&&rawAppId?["--app-id",rawAppId]:[],function(ok,out,errMsg){
            res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:ok,action:act,output:out,error:ok?"":errMsg}));
          });
        }
        return;
      }
      var safeName=String(body.filename||"lyrics.lrc").replace(/[<>:"/\\\\|?*]+/g,"_").slice(0,120);
      if(!safeName.endsWith(".lrc"))safeName+=".lrc";
      e.dialog.showSaveDialog({defaultPath:safeName,filters:[{name:"LRC Lyrics",extensions:["lrc"]}]}).then(function(r){
        if(r.canceled||!r.filePath){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({saved:false}));return;}
        fs.writeFile(r.filePath,String(body.content||""),"utf8",function(err){
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({saved:!err,path:r.filePath}));
        });
      }).catch(function(){res.writeHead(500);res.end();});
    });
    return;
  }
  res.writeHead(404);res.end();
});
var bridgeReadyCbs=[];
function whenBridgeReady(cb){
  if(bridgeUrl)return cb();
  bridgeReadyCbs.push(cb);
}
srv.listen(0,"127.0.0.1",function(){
  try{var a=srv.address();if(a&&a.port)bridgeUrl="http://127.0.0.1:"+a.port;}catch(_){}
  var cbs=bridgeReadyCbs.splice(0);
  cbs.forEach(function(fn){try{fn();}catch(_){}});
});

if(process.platform==="win32"){
  e.app.on("browser-window-created",function(_ev,win){
    var fixBounds=function(){
      setTimeout(function(){
        try{
          if(!win||win.isDestroyed())return;
          var bv=typeof win.getBrowserView==="function"?win.getBrowserView():null;
          if(!bv)return;
          var cs=win.getContentSize();
          if(!cs||cs[0]<=0||cs[1]<=100)return;
          if(win.isMaximized()){
            var wa=e.screen.getDisplayMatching(win.getBounds()).workArea;
            if(wa&&wa.width>0&&wa.height>100){
              bv.setBounds({x:0,y:32,width:Math.min(cs[0],wa.width),height:Math.max(1,Math.min(cs[1],wa.height)-32)});
            }
          }else{
            bv.setBounds({x:0,y:32,width:cs[0],height:Math.max(1,cs[1]-32)});
          }
        }catch(_){}
      },50);
    };
    win.on("maximize",fixBounds);
    win.on("unmaximize",fixBounds);
    win.on("resized",fixBounds);
    win.on("ready-to-show",fixBounds);
  });
}

if(startMinimized){
  var hidOnce=false;
  e.app.on("browser-window-created",function(_ev,win){
    if(hidOnce)return;
    hidOnce=true;
    win.once("ready-to-show",function(){try{win.minimize();}catch(_){}});
    win.once("show",function(){try{win.minimize();}catch(_){}});
  });
}

function injectTitlebar(wc){
  whenBridgeReady(function(){
    if(!wc||wc.isDestroyed())return;
    var css="#menu-controls #title{display:none !important;}"
      +"#menu-controls{left:auto !important;right:230px !important;opacity:1 !important;}"
      +"[dir='rtl'] #menu-controls{right:auto !important;left:230px !important;}"
      +"#cd-titlebar-actions{display:flex;align-items:center;right:138px;top:0;height:32px;user-select:none;cursor:default;}"
      +"[dir='rtl'] #cd-titlebar-actions{right:auto;left:138px;}"
      +"#cd-titlebar-nav{display:flex;align-items:center;left:6px;top:0;height:32px;user-select:none;cursor:default;}"
      +"[dir='rtl'] #cd-titlebar-nav{left:auto;right:6px;}"
      +"#cd-titlebar-actions .button{display:flex;justify-content:center;align-items:center;width:46px;height:32px;cursor:default;}"
      +"#cd-titlebar-nav .button{display:flex;justify-content:center;align-items:center;width:36px;height:32px;cursor:default;}"
      +"#cd-titlebar-actions .cd-tb-icon,#cd-titlebar-nav .cd-tb-icon{width:15px;height:15px;display:block;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;opacity:0.85;}"
      +"#cd-titlebar-actions .button:hover .cd-tb-icon,#cd-titlebar-nav .button:hover .cd-tb-icon{opacity:1;}";
    var html="<div class=\\"button\\" id=\\"cd-tb-settings\\" title=\\"Настройки мода (Alt+M)\\" role=\\"button\\" aria-label=\\"Настройки мода\\">"
      +"<svg class=\\"cd-tb-icon\\" viewBox=\\"0 0 24 24\\"><circle cx=\\"12\\" cy=\\"12\\" r=\\"3\\"></circle><path d=\\"M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z\\"></path></svg>"
      +"</div>"
      +"<div class=\\"button\\" id=\\"cd-tb-miniplayer\\" title=\\"Мини-плеер (Alt+P)\\" role=\\"button\\" aria-label=\\"Мини-плеер\\">"
      +"<svg class=\\"cd-tb-icon\\" viewBox=\\"0 0 24 24\\"><path d=\\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\\"></path><polyline points=\\"15 3 21 3 21 9\\"></polyline><line x1=\\"10\\" y1=\\"14\\" x2=\\"21\\" y2=\\"3\\"></line></svg>"
      +"</div>";
    var navHtml="<div class=\\"button\\" id=\\"cd-tb-back\\" title=\\"Назад\\" role=\\"button\\" aria-label=\\"Назад\\">"
      +"<svg class=\\"cd-tb-icon\\" viewBox=\\"0 0 24 24\\"><line x1=\\"19\\" y1=\\"12\\" x2=\\"5\\" y2=\\"12\\"></line><polyline points=\\"12 19 5 12 12 5\\"></polyline></svg>"
      +"</div>"
      +"<div class=\\"button\\" id=\\"cd-tb-forward\\" title=\\"Вперёд\\" role=\\"button\\" aria-label=\\"Вперёд\\">"
      +"<svg class=\\"cd-tb-icon\\" viewBox=\\"0 0 24 24\\"><line x1=\\"5\\" y1=\\"12\\" x2=\\"19\\" y2=\\"12\\"></line><polyline points=\\"12 5 19 12 12 19\\"></polyline></svg>"
      +"</div>";
    var js="(function(){"
      +"var s=document.getElementById('cd-tb-actions-style');"
      +"if(!s){s=document.createElement('style');s.id='cd-tb-actions-style';document.head.appendChild(s);}"
      +"s.textContent="+JSON.stringify(css)+";"
      +"var host=document.getElementById('headerbar')||document.body;"
      +"function send(act){"
      +"fetch("+JSON.stringify(bridgeUrl)+"+'/titlebar-action',{method:'POST',mode:'cors',credentials:'omit',headers:{'Content-Type':'application/json','X-CD-Token':"+JSON.stringify(bridgeToken)+"},body:JSON.stringify({action:act})}).catch(function(){});"
      +"}"
      +"if(!document.getElementById('cd-titlebar-actions')){"
      +"var wrap=document.createElement('div');"
      +"wrap.className='topbar not-draggable';"
      +"wrap.id='cd-titlebar-actions';"
      +"wrap.innerHTML="+JSON.stringify(html)+";"
      +"host.appendChild(wrap);"
      +"var bSet=document.getElementById('cd-tb-settings');"
      +"var bPip=document.getElementById('cd-tb-miniplayer');"
      +"if(bSet)bSet.addEventListener('click',function(ev){ev.stopPropagation();send('settings');});"
      +"if(bPip)bPip.addEventListener('click',function(ev){ev.stopPropagation();send('miniplayer');});"
      +"}"
      +"if(!document.getElementById('cd-titlebar-nav')){"
      +"var nav=document.createElement('div');"
      +"nav.className='topbar not-draggable';"
      +"nav.id='cd-titlebar-nav';"
      +"nav.innerHTML="+JSON.stringify(navHtml)+";"
      +"host.appendChild(nav);"
      +"var bBack=document.getElementById('cd-tb-back');"
      +"var bFwd=document.getElementById('cd-tb-forward');"
      +"if(bBack)bBack.addEventListener('click',function(ev){ev.stopPropagation();send('back');});"
      +"if(bFwd)bFwd.addEventListener('click',function(ev){ev.stopPropagation();send('forward');});"
      +"}"
      +"})();";
    wc.executeJavaScript(js).catch(function(){});
  });
}
function runFile(wc,file,done){
  fs.readFile(file,"utf8",function(err,src){
    if(err||!src||wc.isDestroyed()){if(done)done();return;}
    wc.executeJavaScript(src).catch(function(){}).finally(function(){if(done)done();});
  });
}
e.app.on("web-contents-created",function(_ev,wc){
  if(typeof wc.setWindowOpenHandler==="function"){
    var origWoh=wc.setWindowOpenHandler.bind(wc);
    wc.setWindowOpenHandler=function(handler){
      return origWoh(function(details){
        if(details&&details.frameName==="cd-lyrics-pip"){
          return {
            action:"allow",
            overrideBrowserWindowOptions:{
              width:460,
              height:148,
              minWidth:300,
              minHeight:104,
              frame:false,
              alwaysOnTop:true,
              autoHideMenuBar:true,
              maximizable:false,
              minimizable:false,
              resizable:true,
              backgroundColor:"#121216",
              title:"Deezer · Текст"
            }
          };
        }
        if(details&&details.frameName==="cd-miniplayer"){
          return {
            action:"allow",
            overrideBrowserWindowOptions:{
              width:280,
              height:368,
              minWidth:240,
              minHeight:175,
              frame:false,
              alwaysOnTop:true,
              autoHideMenuBar:true,
              maximizable:false,
              minimizable:false,
              resizable:true,
              backgroundColor:"#242426",
              title:"Deezer · Мини-плеер"
            }
          };
        }
        return typeof handler==="function"?handler(details):{action:"deny"};
      });
    };
    wc.on("did-create-window",function(childWin,details){
      if(details&&(details.frameName==="cd-miniplayer"||details.url==="about:blank")){
        miniWin=childWin;
        childWin.on("closed",function(){if(miniWin===childWin)miniWin=null;});
        try{
          childWin.setMenuBarVisibility(false);
          childWin.setAlwaysOnTop(true,"floating");
        }catch(_){}
      }
    });
  }
  wc.on("dom-ready",function(){
    var url="";try{url=wc.getURL();}catch(_){}
    if(url.indexOf("titlebar.html")!==-1){
      injectTitlebar(wc);
      return;
    }
    if(!re.test(url))return;
    whenBridgeReady(function(){
      if(wc.isDestroyed())return;
      var rpcPort=45721;
      try{
        var rpcDir=process.env.APPDATA||process.env.LOCALAPPDATA||process.cwd();
        var rpcConfig=JSON.parse(fs.readFileSync(path.join(rpcDir,"BetterDeezerRPC","config.json"),"utf8"));
        var port=Number(rpcConfig.controlPort);
        if(Number.isInteger(port)&&port>=1024&&port<=65535)rpcPort=port;
      }catch(_){}
      var bootBridge="window.__CD_BRIDGE__="+JSON.stringify({url:bridgeUrl,token:bridgeToken,rpcPort:rpcPort})+";";
      wc.executeJavaScript(bootBridge).catch(function(){}).finally(function(){
        runFile(wc,bundlePath,function(){
          fs.readdir(pluginsDir,function(err,files){
            if(err||!Array.isArray(files))return;
            files.filter(function(f){return f.endsWith(".js");}).sort().forEach(function(f){
              runFile(wc,path.join(pluginsDir,f));
            });
          });
        });
      });
    });
  });
});
}catch(_){}${HOOK_END}`;
}

export async function writePatchedAsar(asarPath, asar, newMainSource) {
  const patched = buildPatchedAsarBuffer(asar, newMainSource);
  const check = readAsarBuffer(patched);
  if (getMainSource(check) !== newMainSource) {
    throw new Error("Проверка целостности нового app.asar не пройдена. Файл не изменён.");
  }
  const tmpPath = `${asarPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmpPath, patched, { flag: "wx" });
    await rename(tmpPath, asarPath);
  } finally {
    await rm(tmpPath, { force: true }).catch(() => {});
  }
}
