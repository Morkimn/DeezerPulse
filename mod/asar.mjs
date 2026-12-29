import { createHash, randomUUID } from "node:crypto";
import { copyFile, readFile, rename, rm, writeFile } from "node:fs/promises";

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

export function buildPatchedAsarBuffer(asar, newMainSource) {
  const headerClone = structuredClone(asar.header);
  const mainBuf = Buffer.from(newMainSource, "utf8");
  const originalData = asar.buffer.subarray(asar.dataStart);

  const entry = headerClone.files.build.files["main.js"];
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
  if(origin==="https://www.deezer.com"||origin==="https://deezer.com"){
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
  if(req.method==="GET"&&req.url==="/git-update-check"){
    var projRootU=path.resolve(pluginsDir,"..","..");
    var pkgVer="2.0.0";
    try{pkgVer=JSON.parse(fs.readFileSync(path.join(projRootU,"package.json"),"utf8")).version||pkgVer;}catch(_){}
    cp.execFile("git",["fetch","origin","--quiet"],{cwd:projRootU,windowsHide:true,timeout:12000},function(fetchErr){
      cp.execFile("git",["rev-parse","--short","HEAD"],{cwd:projRootU,windowsHide:true,timeout:4000},function(e1,localOut){
        cp.execFile("git",["rev-parse","--short","origin/main"],{cwd:projRootU,windowsHide:true,timeout:4000},function(e2,remOut){
          cp.execFile("git",["rev-list","--count","HEAD..origin/main"],{cwd:projRootU,windowsHide:true,timeout:4000},function(e3,cntOut){
            cp.execFile("git",["log","-1","--pretty=%s","origin/main"],{cwd:projRootU,windowsHide:true,timeout:4000},function(e4,msgOut){
              var behind=e3?0:(parseInt(String(cntOut||"0").trim(),10)||0);
              res.writeHead(200,{"Content-Type":"application/json"});
              res.end(JSON.stringify({
                ok:!fetchErr&&!e1&&!e2,
                error:fetchErr?String(fetchErr.message||"git fetch failed"):"",
                version:pkgVer,
                localSha:String(localOut||"").trim(),
                remoteSha:String(remOut||"").trim(),
                behind:behind,
                hasUpdate:behind>0,
                latestMessage:String(msgOut||"").trim()
              }));
            });
          });
        });
      });
    });
    return;
  }
  if(req.method==="POST"&&(req.url==="/autostart"||req.url==="/save-lrc"||req.url==="/open-plugins"||req.url==="/rpc-service"||req.url==="/power-save"||req.url==="/devtools"||req.url==="/titlebar-theme"||req.url==="/git-update-apply")){
    var raw="";
    req.on("data",function(c){raw+=c;if(raw.length>262144)req.destroy();});
    req.on("end",function(){
      var body={};try{body=JSON.parse(raw||"{}");}catch(_){}
      if(req.url==="/git-update-apply"){
        var projRootA=path.resolve(pluginsDir,"..","..");
        var nodeBinA=(savedNodePath&&fs.existsSync(savedNodePath))?savedNodePath:(process.platform==="win32"?"node.exe":"node");
        cp.execFile("git",["diff","--name-only","HEAD..origin/main"],{cwd:projRootA,windowsHide:true,timeout:5000},function(_de,diffOut){
          var needAsar=String(diffOut||"").indexOf("mod/asar.mjs")!==-1;
          cp.execFile("git",["pull","--ff-only"],{cwd:projRootA,windowsHide:true,timeout:15000},function(pullErr,pullOut){
            if(pullErr){
              res.writeHead(200,{"Content-Type":"application/json"});
              res.end(JSON.stringify({ok:false,error:String(pullErr.message||"git pull failed")}));
              return;
            }
            cp.execFile(nodeBinA,[path.join(projRootA,"mod","build.mjs")],{cwd:projRootA,windowsHide:true,timeout:15000},function(buildErr){
              if(buildErr){
                res.writeHead(200,{"Content-Type":"application/json"});
                res.end(JSON.stringify({ok:false,error:String(buildErr.message||"build failed")}));
                return;
              }
              res.writeHead(200,{"Content-Type":"application/json"});
              res.end(JSON.stringify({ok:true,mode:needAsar?"relaunch":"reload",output:String(pullOut||"").trim()}));
              if(needAsar){
                setTimeout(function(){
                  try{
                    var ch=cp.spawn(nodeBinA,[path.join(projRootA,"mod","patcher.mjs"),"install","--relaunch"],{cwd:projRootA,detached:true,stdio:"ignore",windowsHide:true});
                    ch.unref();
                  }catch(_){}
                },450);
              }
            });
          });
        });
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
          var wins=e.BrowserWindow.getAllWindows();
          var w=wins&&wins[0];
          if(w&&w.webContents&&!w.webContents.isDestroyed()){
            if(w.webContents.isDevToolsOpened())w.webContents.closeDevTools();
            else w.webContents.openDevTools({mode:"detach"});
          }
          res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:Boolean(w)}));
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
        var projRoot=path.resolve(pluginsDir,"..","..");
        var rpcScript=path.join(projRoot,"discord-rpc","start.mjs");
        var nodeBin=(savedNodePath&&fs.existsSync(savedNodePath))?savedNodePath:(process.platform==="win32"?"node.exe":"node");
        var runRpc=function(cmd,cb){
          cp.execFile(nodeBin,[rpcScript,cmd],{cwd:projRoot,windowsHide:true,timeout:10000},function(err,out){
            cb(!err,String(out||"").trim());
          });
        };
        if(act==="restart"){
          runRpc("stop",function(){
            setTimeout(function(){
              runRpc("start",function(ok,out){
                res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:ok,action:act,output:out}));
              });
            },450);
          });
        }else{
          runRpc(act,function(ok,out){
            res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({ok:ok,action:act,output:out}));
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
              bv.setBounds({x:0,y:32,width:Math.min(cs[0],wa.width),height:Math.max(200,wa.height-32)});
            }
          }else{
            bv.setBounds({x:0,y:32,width:cs[0],height:Math.max(200,cs[1]-32)});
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

function runFile(wc,file,done){
  fs.readFile(file,"utf8",function(err,src){
    if(err||!src||wc.isDestroyed()){if(done)done();return;}
    wc.executeJavaScript(src).catch(function(){}).finally(function(){if(done)done();});
  });
}
e.app.on("web-contents-created",function(_ev,wc){
  wc.on("dom-ready",function(){
    var url="";try{url=wc.getURL();}catch(_){}
    if(!re.test(url))return;
    whenBridgeReady(function(){
      if(wc.isDestroyed())return;
      var bootBridge="window.__CD_BRIDGE__="+JSON.stringify({url:bridgeUrl,token:bridgeToken})+";";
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
    await copyFile(tmpPath, asarPath);
  } finally {
    await rm(tmpPath, { force: true }).catch(() => {});
  }
}
