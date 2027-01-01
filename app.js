import * as Tour from './tournament.js?v=20270101-v3';
import {uxData,uxStageOrder as baseStageOrder} from './ux-data.js?v=20261203-uxrate';
import {firebaseConfig} from './firebase-config.js';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import {getAuth,createUserWithEmailAndPassword,signInWithEmailAndPassword,setPersistence,browserLocalPersistence,browserSessionPersistence,onAuthStateChanged,signOut,EmailAuthProvider,reauthenticateWithCredential} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import {getFirestore,doc,setDoc,collection,addDoc,getDocs,deleteDoc,updateDoc,serverTimestamp,onSnapshot,query,orderBy,limit,runTransaction} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import {cloudinaryConfig} from './cloudinary-config.js';
const $=id=>document.getElementById(id), show=(id,on=true)=>$(id).classList.toggle('hidden',!on);
let auth,db,user=null,uxPosts=[],uxMode=false,uxPage='home',uxStageIndex=0,uxProfileUid=null,uxEditing=null,uxTeam=[null,null,null,null],uxPhotoUrl='',uxProfileView='ux',uxRankingView='clear',uxStageView='posts',roadProfileView='road',posts=[],profiles={},period='all',page='home',profileUid=null,cardInfo=null,creatingAccount=false,isAdmin=false,adminMode=false,profileSort='new';
const categories=['混合編成','リレーラッシュ編成','その他'];
const categoryLabel=cat=>cat==='混合編成'?'コンボ編成':cat;
const notify=(s)=>{const e=$('notice');e.textContent=s;show('notice');setTimeout(()=>show('notice',false),4500);for(const id of ['adminStageDialog','announcementDialog','chatDialog']){const dialog=$(id);if(!dialog?.open)continue;const status=dialog.querySelector('.dialog-feedback');if(status){status.textContent=s;setTimeout(()=>{if(status.textContent===s)status.textContent=''},4500)}}};
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateStr=d=>new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(d);
const dateOf=p=>p.createdAt?.toDate?.()||new Date(0);
const monthKey=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
const imageUrl=u=>u&&/^https:\/\//.test(u)?u:'';
// Avatar borders are based on the owner's completions in the current calendar month.
const monthlyFinishCount=uid=>uid?posts.filter(p=>p.uid===uid&&monthKey(dateOf(p))===monthKey(new Date())).length:0;
const avatar=(p,uid,big=false)=>{
 const count=monthlyFinishCount(uid);
 const tier=count>=30?'tier-30':count>=20?'tier-20':count>=10?'tier-10':'';
 const src=safe(imageUrl(p?.avatar||p?.icon||p?.photoURL)||'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22%3E%3Crect width=%2280%22 height=%2280%22 fill=%22%234a6590%22/%3E%3Ctext x=%2240%22 y=%2255%22 font-size=%2245%22 text-anchor=%22middle%22%3E👤%3C/text%3E%3C/svg%3E');
 return `<span class="avatar-frame ${big?'big':''} ${tier}"><img class="avatar ${big?'big':''}" src="${src}" alt="アイコン"></span>`;
};
function busy(btn,yes){btn.disabled=yes;}
// Goal experience: device-local, per signed-in account. No new Firestore reads/writes.
const GOAL_XP_PER_RUN=3900,GOAL_KEY='pokeroad-xp-goal-v1:',GOAL_MAX=Number.MAX_SAFE_INTEGER-1;
let goalLastRender='',goalSubmitBusy=false;
const goalNumber=n=>n.toLocaleString('ja-JP');
function goalParse(value){
 const n=Number(value);
 return String(value).trim()!==''&&Number.isSafeInteger(n)&&n>0&&n<=GOAL_MAX?n:null;
}
function goalRuns(balance){return Math.max(0,Math.floor(balance/GOAL_XP_PER_RUN)+1)}
function goalRead(uid){
 const raw=localStorage.getItem(GOAL_KEY+uid);
 if(raw===null)return null;
 const g=JSON.parse(raw);
 if(!g||typeof g.id!=='string'||goalParse(g.initial)===null||!Number.isSafeInteger(g.balance)||g.balance< -1||g.balance>g.initial||!Number.isSafeInteger(g.posted)||g.posted<0||!Number.isSafeInteger(g.manual)||g.manual<0||g.manual>g.initial+1||!['active','paused','achieved'].includes(g.status)||!Array.isArray(g.credited)||g.credited.some(x=>typeof x!=='string')||(g.status==='achieved')!==(goalRuns(g.balance)===0))throw Error('目標データが正しくありません');
 return g;
}
function goalWrite(uid,g){if(g===null)localStorage.removeItem(GOAL_KEY+uid);else localStorage.setItem(GOAL_KEY+uid,JSON.stringify(g))}
function goalLock(uid,fn){
 // Serialize same-browser tabs where Web Locks is supported; otherwise each
 // synchronous change still reads the latest saved record before writing.
 if(typeof navigator!=='undefined'&&navigator.locks?.request)return navigator.locks.request(GOAL_KEY+uid,fn);
 return Promise.resolve().then(fn);
}
function goalStart(uid,xp){
 return goalLock(uid,()=>{if(goalParse(xp)===null||goalRead(uid))return false;
 goalWrite(uid,{id:crypto.randomUUID(),initial:xp,balance:xp,posted:0,manual:0,status:'active',credited:[]});return true});
}
function goalCredit(uid,xp,postId=null,expectedId=null){
 return goalLock(uid,()=>{
  const g=goalRead(uid);
  if(!g||g.status!=='active'||goalParse(xp)===null||(expectedId!==null&&g.id!==expectedId)||(postId!==null&&g.credited.includes(postId)))return false;
  g.balance=Math.max(-1,g.balance-xp);
  if(postId!==null){g.posted++;g.credited.push(postId)}else g.manual=Math.min(g.initial+1,g.manual+xp);
  if(goalRuns(g.balance)===0)g.status='achieved';
  goalWrite(uid,g);return true;
 });
}
function goalTransition(uid,action,expectedId){
 return goalLock(uid,()=>{
  const g=goalRead(uid);if(!g||g.id!==expectedId)return false;
  if(action==='pause'&&g.status==='active')g.status='paused';
  else if(action==='resume'&&g.status==='paused')g.status='active';
  else if((action==='clear'&&g.status==='paused')||(action==='finish'&&g.status==='achieved')){goalWrite(uid,null);return true}
  else return false;
  goalWrite(uid,g);return true;
 });
}
function goalPostToken(uid){
 try{const g=goalRead(uid);return g?.status==='active'?g.id:null}catch(e){return null}
}
async function goalPostSaved(uid,id,postId){
 // This hook is called only after Firestore acknowledges an actual PokéRoad post.
 if(!id)return true;
 try{await goalCredit(uid,GOAL_XP_PER_RUN,postId,id);return true}
 catch(e){console.warn('Goal progress save failed',e);return false}
}

function renderGoal(force=false){
 if(!user)return;
 const el=$('homeGoal');if(!el)return;
 let g;try{g=goalRead(user.uid)}catch(e){
  el.innerHTML='<div class="goal-heading"><h2>目標経験値</h2></div><p class="muted">この端末で目標を保存できません。ブラウザの保存設定を確認してください。</p>';
  goalLastRender='';return;
 }
 const key=user.uid+':'+JSON.stringify(g);
 if(!force&&goalLastRender===key&&el.innerHTML)return;
 goalLastRender=key;
 if(!g){
  el.innerHTML='<div class="goal-heading"><h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>目標経験値</h2></div><form id="goalStartForm" class="goal-input-form"><label for="goalInput">目標経験値を入力</label><div class="goal-input-row"><input id="goalInput" type="number" inputmode="numeric" min="1" max="9007199254740990" step="1" placeholder="例：39000" required><button class="goal-primary" type="submit">設定</button></div><div class="goal-estimate"><span>目標完走回数</span><strong id="goalEstimate">— 回</strong></div></form><p class="goal-device-note muted">この端末の投稿を集計します。</p>';
  return;
 }
 const remaining=goalRuns(g.balance),total=goalRuns(g.initial),pct=Math.min(100,Math.max(0,(total-remaining)/total*100)),paused=g.status==='paused',achieved=g.status==='achieved';
 const heading='<div class="goal-heading"><h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>目標経験値</h2>'+(achieved?'':('<span class="goal-state '+(paused?'paused':'active')+'">'+(paused?'停止中':'集計中')+'</span>'))+'</div>';
 if(achieved){
  el.innerHTML=heading+'<div class="goal-achieved" role="status"><span class="goal-achieved-title">目標達成！</span><span class="goal-achieved-detail">目標経験値 '+goalNumber(g.initial)+' EXP</span><div class="goal-achieved-progress"><span></span></div><span class="goal-achieved-detail">残り目標完走回数　0回</span></div><button type="button" class="goal-primary goal-finish" data-goal-action="finish">完了</button>';
  return;
 }
 el.innerHTML=heading+'<div class="goal-stats"><div><small>残り目標経験値</small><strong>'+goalNumber(Math.max(0,g.balance))+'<span> EXP</span></strong></div><div class="goal-remaining"><small>目標完走回数（残り）</small><strong>'+goalNumber(remaining)+'<span> / '+goalNumber(total)+' 回</span></strong></div></div><div class="goal-progress" role="progressbar" aria-label="目標完走回数の進捗" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+(total-remaining)+'"><span style="width:'+pct+'%"></span></div><div class="goal-progress-meta"><span>完走投稿 '+goalNumber(g.posted)+' 回</span><span>手動加算 '+goalNumber(g.manual)+' EXP</span></div>'+(g.balance===0?'<p class="goal-boundary muted">計算式の「＋1」により、残り1回です。</p>':'')+(paused?'<p class="goal-paused-note muted">集計を停止しています。停止中の投稿はカウントされません。</p><div class="goal-bottom"><button class="goal-primary" type="button" data-goal-action="resume">集計を再開</button><button class="goal-secondary" type="button" data-goal-action="clear">目標を解除</button></div>':'<form id="goalManualForm" class="goal-input-form goal-manual"><label for="goalManualInput">未完走で獲得した経験値を入力</label><div class="goal-input-row goal-manual-row"><input id="goalManualInput" type="number" inputmode="numeric" min="1" max="9007199254740990" step="1" placeholder="獲得経験値" required><button type="submit" class="goal-primary">減らす</button><button type="button" class="goal-secondary goal-stop" data-goal-action="pause">集計を停止</button></div></form>');
}

function bindGoal(){
 const el=$('homeGoal');
 el.addEventListener('input',e=>{
  if(e.target.id!=='goalInput')return;
  const n=goalParse(e.target.value);
  $('goalEstimate').textContent=n===null?'— 回':goalNumber(goalRuns(n))+' 回';
 });
 el.addEventListener('submit',async e=>{
  if(e.target.id!=='goalStartForm'&&e.target.id!=='goalManualForm')return;
  e.preventDefault();if(!user||goalSubmitBusy)return;
  const uid=user.uid,starting=e.target.id==='goalStartForm',n=goalParse($(starting?'goalInput':'goalManualInput').value);
  if(n===null){notify('1以上の整数を入力してください。');return}
  goalSubmitBusy=true;
  try{
   const g=starting?null:goalRead(uid);
   const ok=starting?await goalStart(uid,n):g&&await goalCredit(uid,n,null,g.id);
   if(user?.uid!==uid)return;
   if(ok){renderGoal(true);notify(starting?'目標経験値の集計を開始しました。':goalNumber(n)+' EXP を反映しました。')}
   else{renderGoal(true);notify('目標の状態が変わりました。もう一度確認してください。')}
  }catch(e){if(user?.uid===uid)notify('目標経験値を保存できませんでした。端末の保存設定を確認してください。')}
  finally{goalSubmitBusy=false}
 });
 el.addEventListener('click',async e=>{
  const b=e.target.closest('[data-goal-action]');if(!b||!user||b.disabled)return;
  const uid=user.uid,action=b.dataset.goalAction;
  try{
   const g=goalRead(uid);if(!g)return;
   if(action==='clear'&&!confirm('設定中の目標を解除しますか？'))return;
   b.disabled=true;
   const ok=await goalTransition(uid,action,g.id);
   if(user?.uid===uid){renderGoal(true);if(!ok)notify('目標の状態が変わりました。もう一度確認してください。')}
  }catch(e){if(user?.uid===uid)notify('目標経験値を保存できませんでした。')}
  finally{b.disabled=false}
 });
 window.addEventListener('storage',e=>{
  if(user&&(e.key===GOAL_KEY+user.uid||e.key===null)&&page==='home'&&!uxMode)renderGoal();
 });
}
// End goal experience integration.


// Prefer the HTML decoder; validate actual pixels before accepting any decoder.
function imageHasPixels(source){
  const c=document.createElement('canvas');c.width=64;c.height=64;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0,64,64);
  const d=ctx.getImageData(0,0,64,64).data;
  let visible=0,bright=0;
  for(let i=0;i<d.length;i+=4){if(d[i+3]>16){visible++;if(Math.max(d[i],d[i+1],d[i+2])>16)bright++;}}
  return visible>0&&bright>0;
}
async function decodeImage(file){
  const load=src=>new Promise((resolve,reject)=>{
    const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('画像を読み込めませんでした'));img.src=src;
  });
  const dataURL=()=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(file)});
  const url=URL.createObjectURL(file);
  try{
    for(const method of [()=>load(url),async()=>load(await dataURL()),()=>createImageBitmap(file)]){
      let img;
      try{img=await method();if(img.width>0&&img.height>0&&imageHasPixels(img))return img;}
      catch(e){console.warn('Image decode attempt failed',e)}
      img?.close?.();
    }
    throw Error('画像を正常に読み込めませんでした（黒画像または非対応形式）。JPEGまたはPNGで再保存してください');
  }finally{URL.revokeObjectURL(url)}
}
async function compress(file,max=1400){
  const img=await decodeImage(file);
  try{
    const scale=Math.min(1,max/Math.max(img.width,img.height));
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
    const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
    if(!imageHasPixels(c))throw Error('画像変換後に黒画像を検出しました');
    const blob=await new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('画像変換に失敗')),'image/jpeg',.82));
    const checked=await decodeImage(blob);checked.close?.();return blob;
  }finally{img.close?.()}
}
async function uploadImage(file,path,{original=false}={}){
  if(!file || !file.type.startsWith('image/'))throw Error('画像ファイルを選択してください');
  const {cloudName,uploadPreset}=cloudinaryConfig;
  if(!cloudName||!uploadPreset)throw Error('Cloudinaryの設定がありません');
  let blob=file;
  if(!original)try{blob=await compress(file)}catch(e){
    if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw e;
    const original=await decodeImage(file);original.close?.();blob=file;
  }
  const data=new FormData();
  data.append('file',blob,original?file.name:(blob.type==='image/png'?'image.png':blob.type==='image/webp'?'image.webp':'image.jpg'));
  data.append('upload_preset',uploadPreset);
  const response=await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`,{method:'POST',body:data});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!result.secure_url)throw Error(result.error?.message||`Cloudinaryへの画像アップロードに失敗しました (${response.status})`);
  if(!result.secure_url.startsWith(`https://res.cloudinary.com/${cloudName}/`))throw Error('画像URLが正しくありません');
  return result.secure_url;
}
const rememberedIdKey='pokeroad-ranking-account-id';
const rememberedId=()=>localStorage.getItem(rememberedIdKey)||'';
function refreshLoginId(){/* ID is internal; use saved account on this device. */}
const idEmail=id=>`${id.toLowerCase()}@ranking-account.invalid`;
function accountId(){return 'p'+Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('')}
async function persistence(){await setPersistence(auth,$('stay').checked?browserLocalPersistence:browserSessionPersistence)}
async function createAccount(){
 const b=$('createBtn'),name=$('newName').value.trim(),pass=$('newPassword').value,file=$('newAvatar').files[0];
 if(!name)return notify('名前を入力してください');
 if(!/^(?=.*[a-zA-Z])(?=.*\d)[a-zA-Z0-9]{8,}$/.test(pass))return notify('パスワードは英字と数字を含む8文字以上にしてください');
 busy(b,true);creatingAccount=true;
 try{
  await setPersistence(auth,browserSessionPersistence);
  const id=accountId();
  const cred=await createUserWithEmailAndPassword(auth,idEmail(id),pass);
  // Save the account mapping immediately so logout/login works even if the avatar upload fails.
  localStorage.setItem(rememberedIdKey,id);
  let url='';
  if(file){try{url=await uploadImage(file,`avatars/${cred.user.uid}/${Date.now()}.jpg`)}catch(e){notify('アイコンのアップロードに失敗しました。設定から後で変更できます')}}
  await setDoc(doc(db,'profiles',cred.user.uid),{name,avatar:url,accountId:id,createdAt:serverTimestamp()});
  profiles[cred.user.uid]={name,avatar:url,accountId:id};
  cardInfo={id,pass};
  $('cardPassword').textContent=pass;
  try{
    if(typeof QRCode!=='function')throw Error('QRコード作成ライブラリを読み込めませんでした。通信環境を確認して再読み込みしてください');
    const target=$('qrGenerator');target.innerHTML='';
    new QRCode(target,{text:JSON.stringify({type:'finish-ranking-login',id,pass}),width:300,height:300,correctLevel:QRCode.CorrectLevel.M});
    const qrCanvas=target.querySelector('canvas'),qrImg=target.querySelector('img');
    const dataUrl=qrCanvas?.toDataURL('image/png')||qrImg?.src;
    if(!dataUrl?.startsWith('data:image/'))throw Error('QRコードの画像生成に失敗しました');
    $('cardQr').src=dataUrl;show('cardQr',true);
  }catch(e){show('cardQr',false);notify('ログインカードのQRコード生成に失敗：'+errorText(e))}
  show('auth',false);show('app',false);show('nav',false);show('cardSection',true);
  await saveCard();
 }catch(e){notify('作成に失敗しました：'+errorText(e));creatingAccount=false}
 finally{busy(b,false)}
}
function errorText(e){return ({'resource-exhausted':'Firestoreの無料利用枠に達しました。利用枠の回復後に再試行してください','auth/email-already-in-use':'アカウントIDが重複しました','auth/invalid-credential':'ログイン情報が違います','auth/weak-password':'パスワードが短すぎます','permission-denied':'Firebaseのアクセスルールを確認してください','storage/unauthorized':'Storageのアクセスルールを確認してください'})[e.code]||e.message||'不明なエラー'}
async function login(id,pass){
 if(!pass)return notify('パスワードを入力してください');
 if($('loginBtn').disabled)return;
 const account=id||rememberedId();
 if(!account)return notify('この端末にアカウント情報がありません。初回は保存したログインカード画像からログインしてください');
 busy($('loginBtn'),true);
 try{
  await persistence();
  page='home';profileUid=null;
  await signInWithEmailAndPassword(auth,idEmail(account.trim()),pass);
  localStorage.setItem(rememberedIdKey,account.trim());
  cardInfo=null;creatingAccount=false;
  // onAuthStateChanged initializes the shared data subscriptions once.
 }catch(e){notify('ログインできません：'+errorText(e))}finally{busy($('loginBtn'),false)}
}
async function loginFromImage(file){try{if(typeof jsQR!=='function')throw Error('QRコード読み取り機能を読み込めませんでした。再読み込みしてください');const bitmap=await decodeImage(file),c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;c.getContext('2d').drawImage(bitmap,0,0);bitmap.close?.();const data=c.getContext('2d').getImageData(0,0,c.width,c.height),code=jsQR(data.data,c.width,c.height);if(!code)throw Error('QRコードが見つかりません。画像全体が写っているか確認してください');const obj=JSON.parse(code.data);if(obj.type!=='finish-ranking-login'||!obj.id||!obj.pass)throw Error('このサイトのログインカードではありません');await login(obj.id,obj.pass)}catch(e){notify('画像ログインに失敗：'+errorText(e))}}
async function saveCard(){
  try{
    if(!cardInfo)throw Error('ログインカードの情報がありません');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    canvas.width=840;canvas.height=1020;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,840,1020);
    ctx.fillStyle='#152038';ctx.textAlign='center';
    ctx.font='bold 38px system-ui,sans-serif';ctx.fillText('ポケロードランキング',420,85);
    ctx.font='26px system-ui,sans-serif';ctx.fillText('ログインカード',420,133);
    ctx.font='20px system-ui,sans-serif';ctx.fillText('ログイン情報を含む大切なカードです',420,225);
    ctx.font='22px system-ui,sans-serif';ctx.fillText('パスワード',420,308);
    ctx.font='bold 28px monospace';ctx.fillText(cardInfo.pass,420,350);
    if(!$('cardQr').src.startsWith('data:image/')||$('cardQr').classList.contains('hidden'))throw Error('QRコードがありません。ページを再読み込みしてからカードを作成してください');
    {const qr=new Image();qr.src=$('cardQr').src;await qr.decode();ctx.imageSmoothingEnabled=false;ctx.drawImage(qr,220,390,400,400);ctx.imageSmoothingEnabled=true;}
    ctx.font='20px system-ui,sans-serif';ctx.fillText('QRコードからログインできます',420,845);
    ctx.fillStyle='#b42336';ctx.font='bold 21px system-ui,sans-serif';ctx.fillText('このカードを他人に共有しないでください',420,915);
    const url=canvas.toDataURL('image/png');
    const wrap=document.createElement('div');wrap.className='saved-preview';
    const img=document.createElement('img');img.src=url;img.alt='ログインカード（スマホでは長押しで保存）';
    img.style.cssText='display:block;width:100%;max-width:340px;margin:14px auto;border-radius:12px';
    wrap.append(img);$('cardSection').querySelector('.saved-preview')?.remove();$('cardSection').append(wrap);
    notify('ログインカード画像を長押しして保存してください');
  }catch(e){notify('画像生成に失敗：'+errorText(e))}
}
// Share one Firestore listener per collection for this signed-in session.
// Do not persist the private authenticated dataset on disk.
const CORE_COLLECTIONS=['posts','profiles','uxReports'];
const CORE_RETRY_DELAY=60000, CORE_WAIT_LIMIT=15000;
let coreSession=null,coreRenderTimer=null;
function coreCurrent(s){return coreSession===s&&user?.uid===s.uid}
function coreStatus(){
 const el=$('dataSyncStatus');if(!el)return;
 if(!user||!coreSession){el.hidden=true;return}
 const states=Object.values(coreSession.sources),all=states.every(s=>s.status==='live');
 el.hidden=all;
 if(all){el.textContent='';return}
 const error=states.find(s=>s.status==='error')?.error;
 const cached=states.some(s=>s.ready);
 el.textContent=error?(error.code==='resource-exhausted'?'Firestoreの無料利用枠に達しました。回復後に更新してください。':'データの取得に失敗しました。ホームの更新から再試行してください。')+(cached?' 最後に取得した記録を表示しています。':''):(cached?'データの同期を待っています。最後に取得した記録を表示中です。':'データを読み込み中です…');
}
function coreWake(s){for(const fn of [...s.waiters])fn();if(coreCurrent(s))coreStatus()}
function stopCoreData(){
 const old=coreSession;coreSession=null;
 if(coreRenderTimer!==null){clearTimeout(coreRenderTimer);coreRenderTimer=null}
 if(old){for(const src of Object.values(old.sources)){src.attempt++;try{src.stop?.()}catch{}}coreWake(old)}
 posts=[];profiles={};uxPosts=[];unreadLoaded=false;podiumUxReady=false;
 const el=$('dataSyncStatus');if(el){el.hidden=true;el.textContent=''}
 const result=$('bestRatingResult');if(result)result.hidden=true;
 const img=$('bestRatingImage');if(img)img.removeAttribute('src');
 const status=$('bestRatingStatus');if(status)status.textContent='';
}
function scheduleCoreRender(s){
 if(!coreCurrent(s)||coreRenderTimer!==null)return;
 coreRenderTimer=setTimeout(()=>{
  coreRenderTimer=null;if(!coreCurrent(s)||creatingAccount||cardInfo)return;
  // Never replace an active form's inputs while someone is editing.
  if(uxMode){
   if(['form','settings'].includes(uxPage)){updateHeaderAvatar();updateUnread()}
   else{uxRender();updateUnread()}
  }else if(page==='settings'){updateHeaderAvatar();updateUnread()}
  else render();
  if($('logsDialog').open)renderHomeLogs();
 },75);
}
function applyCoreSnapshot(s,name,snap){
 if(!coreCurrent(s))return;
 if(name==='posts')posts=snap.docs.map(d=>({id:d.id,...d.data()})).filter(p=>categories.includes(p.category)&&Number.isInteger(p.moves));
 else if(name==='profiles')profiles=Object.fromEntries(snap.docs.map(d=>[d.id,d.data()]));
 else uxPosts=snap.docs.map(d=>({id:d.id,...d.data()}));
 unreadLoaded=s.sources.posts.ready&&s.sources.profiles.ready;podiumUxReady=s.sources.uxReports.ready;
 scheduleCoreRender(s);
}
function subscribeCore(s,name){
 const src=s.sources[name],attempt=++src.attempt;
 src.status='loading';src.error=null;
 const current=()=>coreCurrent(s)&&src.attempt===attempt;
 const failed=error=>{
  if(!current())return;
  src.stop=null;src.status='error';src.error=error;src.retryAt=Date.now()+CORE_RETRY_DELAY;
  console.warn('Firestore sync failed',name,error);coreWake(s);
 };
 try{
  src.stop=onSnapshot(collection(db,name),{includeMetadataChanges:true},snap=>{
   if(!current())return;
   // A new login must wait for a server-confirmed snapshot rather than treating an
   // empty or stale local SDK cache as the complete dataset.
   if(snap.metadata?.fromCache){src.status='loading';src.sawPending=true;coreWake(s);return}
   if(snap.metadata?.hasPendingWrites){src.sawPending=true;return}
   const changed=!src.ready||src.sawPending||!snap.docChanges||snap.docChanges().length>0;
   src.sawPending=false;src.ready=true;src.status='live';src.error=null;
   if(changed)applyCoreSnapshot(s,name,snap);
   coreWake(s);
  },failed);
 }catch(error){failed(error)}
}
function ensureCoreData(retry=false){
 if(!user)throw Error('ログインしてください');
 if(!coreSession||coreSession.uid!==user.uid){
  stopCoreData();coreSession={uid:user.uid,sources:Object.fromEntries(CORE_COLLECTIONS.map(n=>[n,{status:'idle',ready:false,stop:null,attempt:0,retryAt:0,sawPending:false}])),waiters:new Set()};
 }
 const s=coreSession;
 for(const name of CORE_COLLECTIONS){
  const src=s.sources[name];
  if(src.status==='idle'||(retry&&src.status==='error'&&Date.now()>=src.retryAt))subscribeCore(s,name);
 }
 coreStatus();return s;
}
function waitCore(s,names=CORE_COLLECTIONS){
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=(error)=>{clearTimeout(timer);s.waiters.delete(check);error?reject(error):resolve()};
  const check=()=>{
   if(!coreCurrent(s))return finish(Error('アカウントが変更されました'));
   const states=names.map(n=>s.sources[n]);
   const error=states.find(x=>x.status==='error')?.error;
   if(error)return finish(error);
   if(states.every(x=>x.status==='live'))return finish();
  };
  s.waiters.add(check);timer=setTimeout(()=>finish(Error('データの同期を待っています。通信状態や利用枠を確認してください。')),CORE_WAIT_LIMIT);check();
 });
}
async function load({retry=false}={}){const s=ensureCoreData(retry);await waitCore(s)}
async function refreshCoreFromButton(button,done){
 if(button.disabled||!user)return;
 busy(button,true);
 try{await load({retry:true});await recoverAuxiliaryData();if(uxMode)uxRender();else render();notify(done)}
 catch(e){notify('更新できません：'+errorText(e))}
 finally{busy(button,false)}
}
function sorted(arr){return [...arr].sort((a,b)=>b.moves-a.moves||dateOf(a)-dateOf(b))}
function ranking(cat,month=null,bestOnly=false){
 const filtered=sorted(posts.filter(p=>(!cat||p.category===cat)&&(!month||monthKey(dateOf(p))===month)));
 if(!bestOnly)return filtered.slice(0,100);
 const seen=new Set();return filtered.filter(p=>{if(seen.has(p.uid))return false;seen.add(p.uid);return true}).slice(0,100);
}
// All-time rating: 80–100 points per post, best 100 posts only.
// Rate points depend on the team category; cap each post at 100.0pt.
function pointsForPost(p){
 const moves=Math.max(0,Number(p.moves)||0);
 return p.category==='その他'?84+0.4*Math.min(40,moves):80+0.4*Math.min(50,moves);
}
function bestRatePosts(items){
 return [...items].sort((a,b)=>pointsForPost(b)-pointsForPost(a)||b.moves-a.moves||dateOf(a)-dateOf(b)).slice(0,100);
}
function sumPostRates(items){
 return Math.round(items.reduce((sum,p)=>sum+pointsForPost(p),0)*10)/10;
}
function ratingFor(uid){
 const mine=bestRatePosts(posts.filter(p=>p.uid===uid));
 return sumPostRates(mine);
}
// Always show exactly one decimal place, with Japanese thousands separators.
const formatRate=rate=>Number(rate).toLocaleString('ja-JP',{minimumFractionDigits:1,maximumFractionDigits:1});
// Visual rating tiers; ranking and score calculations are unchanged.
function rateColorClass(rate){
 if(rate>=10000)return 'rate-ultra-max';
 if(rate>=9500)return 'rate-ultra';
 if(rate>=9000)return 'rate-rainbow-3';
 if(rate>=8500)return 'rate-rainbow-2';
 if(rate>=8000)return 'rate-rainbow-1';
 if(rate>=7000)return 'rate-gold-3';
 if(rate>=6000)return 'rate-gold-2';
 if(rate>=5000)return 'rate-gold-1';
 if(rate>=4000)return 'rate-bronze-2';
 if(rate>=3000)return 'rate-bronze-1';
 if(rate>=2000)return 'rate-blue-2';
 if(rate>=1000)return 'rate-blue-1';
 return 'rate-default';
}
// Reconstruct the rate gain at the time of each submission (best 100 records).
function postRateGains(uid){
 const mine=posts.filter(p=>p.uid===uid).sort((a,b)=>dateOf(a)-dateOf(b)||a.id.localeCompare(b.id));
 const gains=new Map();let top=[],prior=0;
 for(const p of mine){
  top=bestRatePosts([...top,p]);
  const next=sumPostRates(top);
  gains.set(p.id,Math.max(0,Math.round((next-prior)*10)/10));prior=next;
 }
 return gains;
}
const rateTiers=[{threshold:1000,label:'青レート Lv1'},{threshold:2000,label:'青レート Lv2'},{threshold:3000,label:'銅レート Lv1'},{threshold:4000,label:'銅レート Lv2'},{threshold:5000,label:'金レート Lv1'},{threshold:6000,label:'金レート Lv2'},{threshold:7000,label:'金レート Lv3'},{threshold:8000,label:'虹レート Lv1'},{threshold:8500,label:'虹レート Lv2'},{threshold:9000,label:'虹レート Lv3'},{threshold:9500,label:'極虹レート'},{threshold:10000,label:'極虹レート（理論値）'}];
function notificationEvents(){
 const mine=posts.filter(p=>p.uid===user.uid).sort((a,b)=>dateOf(a)-dateOf(b)||a.id.localeCompare(b.id));
 let top=[],prior=0;const events=[];const monthCounts=new Map();
 for(const p of mine){
   top=bestRatePosts([...top,p]);
   const next=sumPostRates(top);
   const delta=Math.round((next-prior)*10)/10;
   if(delta>0){
     const time=dateStr(dateOf(p));
     events.push({time,sort:dateOf(p).getTime(),id:p.id,html:`<div class="notice-title notice-gain">投稿が反映されました：<strong>+${formatRate(delta)}pt</strong></div><span class="notice-time">${safe(time)}</span>`});
     for(const tier of rateTiers){
       if(prior<tier.threshold&&next>=tier.threshold){
         events.push({time,sort:dateOf(p).getTime(),id:p.id,html:`<div class="notice-title"><b>RATING UP!</b><div><span class="notice-rate rate-number ${rateColorClass(tier.threshold)}">${formatRate(tier.threshold)}</span><span class="notice-tier">${tier.label}到達！</span></div></div><span class="notice-time">${safe(time)}</span>`});
       }
     }
   }
   const month=monthKey(dateOf(p));
   const monthly=(monthCounts.get(month)||0)+1;
   monthCounts.set(month,monthly);
   if([10,20,30].includes(monthly)){
     const time=dateStr(dateOf(p));
     const owner=profiles[user.uid]||{};
     const borderTier=monthly>=30?'tier-30':monthly>=20?'tier-20':'tier-10';
     const borderedAvatar=avatar(owner,null).replace('avatar-frame  ','avatar-frame '+borderTier+' ');
     events.push({time,sort:dateOf(p).getTime(),id:p.id,html:`<div class="notice-title notice-monthly"><div class="notice-monthly-copy"><b>MONTHLY COMPLETE!</b><div>今月の完走回数が<strong>${monthly}回</strong>に達しました！</div><div>アイコンのふちの色が変わります！</div></div><button type="button" class="notice-monthly-avatar person" data-uid="${safe(user.uid)}" aria-label="プロフィールを見る">${borderedAvatar}</button></div><span class="notice-time">${safe(time)}</span>`});
   }
   prior=next;
 }
 for(const t of earnedTitles(user.uid))events.push({sort:t.time,html:`<div class="notice-title title-earned">称号獲得！</div>${titlePlate(t)}<span class="notice-time">${safe(dateStr(new Date(t.time)))}</span>`});
 for(const month of [...new Set([previousMonth(),...mine.map(p=>monthKey(dateOf(p)))])].filter(m=>m>='2026-11'&&m<currentSeasonMonth())){
 const [y,m]=month.split('-').map(Number),sort=new Date(y,m,1).getTime();
 events.push({sort,html:`<div class="notice-title">SEASON RESULT!</div><div>${safe(seasonForMonth(month))}が終了しました！</div><button class="secondary" data-season-result="${month}">最終結果を見る</button><span class="notice-time">${safe(dateStr(new Date(sort)))}</span>`});
 }
 return events;
}
function renderNotifications(){
 const events=notificationEvents();
 $('notificationsList').innerHTML=events.length?events.sort((a,b)=>b.sort-a.sort).map(e=>`<div class="notice-entry">${e.html}</div>`).join(''):'まだお知らせはありません。投稿によってレートが上がると表示されます。';
}
function monthlyPoints(p){return Math.round(((p.category==='その他'?84:80)+0.4*Math.max(0,Number(p.moves)||0))*20)/10;}
function monthlyBest(uid,month=currentSeasonMonth()){return posts.filter(p=>p.uid===uid&&monthKey(dateOf(p))===month).sort((a,b)=>monthlyPoints(b)-monthlyPoints(a)||dateOf(a)-dateOf(b)).slice(0,5);}
function monthlyRate(uid,month=currentSeasonMonth()){return Math.round(monthlyBest(uid,month).reduce((a,p)=>a+monthlyPoints(p),0)*10)/10;}
function monthlyTier(rate){return rate>=1000?'極虹レート（LIMIT BREAK）':([...rateTiers].reverse().find(t=>rate>=t.threshold/10)?.label||'通常');}
function monthlyDisplay(rate){return `<strong class="rate-number ${rateColorClass(rate*10)}">${formatRate(rate)}pt</strong>`;}
function monthlySlots(uid,month=currentSeasonMonth()){const rows=monthlyBest(uid,month);return `<div class="muted">${rows.length} / 5枠</div>${rows.map(p=>postHtml(p,null,null,monthlyPoints(p))).join('')}${Array.from({length:5-rows.length},()=>'<div class="monthly-row muted">未登録</div>').join('')}<div class="monthly-row"><b>合計</b>${monthlyDisplay(monthlyRate(uid,month))}</div>`;}
function renderRateRanking(monthly=false){
 const scope=monthly?posts.filter(p=>monthKey(dateOf(p))===currentSeasonMonth()):posts;
 const ids=[...new Set(scope.map(p=>p.uid))];
 const rows=ids.map(uid=>({uid,rate:monthly?monthlyRate(uid):ratingFor(uid),count:scope.filter(p=>p.uid===uid).length}))
   .sort((a,b)=>b.rate-a.rate||b.count-a.count||a.uid.localeCompare(b.uid)).slice(0,100);
 $('rankingList').innerHTML=rows.length?rows.map((r,i)=>{
   const owner=profiles[r.uid]||{};
   return `<div class="item"><div class="rank ${rankClass(competitionRank(rows,i,r=>r.rate))}">${competitionRank(rows,i,r=>r.rate)}位</div><button class="secondary mini person" data-uid="${safe(r.uid)}" aria-label="プロフィールを見る" style="padding:3px">${avatar(owner,r.uid)}</button><div class="grow"><b>${safe(owner.name||'ユーザー')}</b><div class="muted">${r.count} 投稿</div></div><div class="rate-score"><span class="small">レート </span><strong class="rate-number ${rateColorClass(r.rate*(monthly?10:1))}">${formatRate(r.rate)}</strong><span class="small">pt</span></div></div>`;
 }).join(''):'まだ投稿がありません。';
}
function competitionRank(rows,index,score){let first=index;while(first>0&&score(rows[first-1])===score(rows[index]))first--;return first+1}
function rankClass(rank){return rank===1?'rank-gold':rank===2?'rank-silver':rank===3?'rank-bronze':'rank-regular'}
function postHtml(p,rank=null,rateGain=null,monthPoints=null){const owner=profiles[p.uid]||{};const canDelete=user&&((isAdmin&&adminMode)||p.uid===user.uid);return `<div class="item">${rank!==null?`<div class="rank ${rankClass(rank)}">${rank}位</div>`:''}<button class="secondary mini person" data-uid="${safe(p.uid)}" aria-label="プロフィールを見る" style="padding:3px">${avatar(owner,p.uid)}</button><div class="grow"><b>${safe(owner.name||'ユーザー')}</b><div><span class="pill">残り ${p.moves} 手</span> <span class="small">${safe(categoryLabel(p.category))}</span></div><div class="muted">${dateStr(dateOf(p))}</div>${monthPoints!==null?`<div class="post-rate-gain">獲得ポイント：<strong>+${formatRate(monthPoints)}pt</strong></div>`:''}${rateGain===null?'':`<div class="post-rate-gain">レート増加：<strong>+${formatRate(rateGain)}pt</strong></div><div class="muted">獲得ポイント：${formatRate(pointsForPost(p))}pt</div>`}</div><button class="secondary mini viewphoto" data-url="${safe(imageUrl(p.image))}">画像を見る</button>${canDelete?`<button class="danger mini deletepost" data-id="${safe(p.id)}">削除</button>`:''}</div>`}

// Season A begins in November 2026; subsequent seasons advance each calendar month.
const SEASON_EPOCH=2026*12+10;
function seasonForMonth(key){
 const [y,m]=key.split('-').map(Number);
 const offset=y*12+(m-1)-SEASON_EPOCH;
 if(offset<0)return null;
 const letter=String.fromCharCode(65+offset%26);
 const cycle=Math.floor(offset/26)+1;
 return 'シーズン'+letter+(cycle===1?'':cycle);
}
function currentSeasonMonth(){return monthKey(new Date())}
function seasonDates(key){
 const [year,month]=key.split('-').map(Number);
 const end=new Date(year,month,0).getDate();
 return `${year}/${month}/${key==='2026-11'?15:1}〜${year}/${month}/${end}`;
}
function updateSeasonHeader(){
 const key=currentSeasonMonth();
 $('currentSeasonName').textContent=seasonForMonth(key)||'シーズン開始前';
 $('currentSeasonDates').textContent=`開催期間：${seasonDates(key)}`;
}
let archiveMonth=null,archiveMode='month',archiveCategory='混合編成';
function archiveRows(month,mode,cat){
 const scoped=sorted(posts.filter(p=>monthKey(dateOf(p))===month&&(!cat||p.category===cat)));
 if(mode==='rate'){
  const ids=[...new Set(posts.filter(p=>monthKey(dateOf(p))===month).map(p=>p.uid))];
  return ids.map(uid=>{
   const mine=monthlyBest(uid,month);
   const rate=monthlyRate(uid,month);
   return {uid,rate,count:posts.filter(p=>p.uid===uid&&monthKey(dateOf(p))===month).length};
  }).sort((a,b)=>b.rate-a.rate||b.count-a.count||a.uid.localeCompare(b.uid)).slice(0,100);
 }
 if(mode==='best'){
  const seen=new Set();
  return scoped.filter(p=>{if(seen.has(p.uid))return false;seen.add(p.uid);return true}).slice(0,100);
 }
 return scoped.slice(0,100);
}
function renderPastRankings(){
 const now=currentSeasonMonth();
 const months=[...new Set(posts.map(p=>monthKey(dateOf(p))))].filter(m=>m>= '2026-11'&&m<now).sort().reverse();
 const content=$('pastRankingContent');
 if(!months.length){
  content.innerHTML='<p class="past-empty">過去のランキングがありません</p>';
  return;
 }
 if(!months.includes(archiveMonth))archiveMonth=months[0];
 const choices=months.map(m=>`<option value="${safe(m)}" ${m===archiveMonth?'selected':''}>${safe(seasonForMonth(m))}（${safe(seasonDates(m))}）</option>`).join('');
 const modes=[['month','編成別ランキング'],['rate','月間レート']];
 if(!modes.some(([id])=>id===archiveMode))archiveMode='month';
 const tabs=modes.map(([id,label])=>`<button type="button" class="${archiveMode===id?'active':'secondary'}" data-archive-mode="${id}">${label}</button>`).join('');
 const rows=archiveRows(archiveMonth,archiveMode,archiveMode==='rate'?null:archiveCategory);
 const entries=rows.map((r,i)=>{
  const owner=profiles[r.uid]||{};
  const rank=competitionRank(rows,i,r=>archiveMode==='rate'?r.rate:r.moves);
  if(archiveMode!=='rate')return postHtml(r,rank);
  return `<div class="item"><div class="rank ${rankClass(rank)}">${rank}位</div><button class="secondary mini person" data-uid="${safe(r.uid)}" aria-label="プロフィールを見る">${avatar(owner,r.uid)}</button><div class="grow"><b>${safe(owner.name||'ユーザー')}</b><div class="muted">${r.count} 投稿</div></div><div class="rate-score">月間レート ${monthlyDisplay(r.rate)}</div></div>`;
 }).join('');
 content.innerHTML=`<label for="pastSeasonSelect">シーズンを選択</label><select id="pastSeasonSelect">${choices}</select><div class="past-mode-tabs">${tabs}</div>${archiveMode==='rate'?'':`<label for="pastCategorySelect">編成カテゴリー</label><select id="pastCategorySelect">${categories.map(c=>`<option value="${safe(c)}" ${c===archiveCategory?'selected':''}>${safe(categoryLabel(c))}</option>`).join('')}</select>`}<div>${entries||'<p class="past-empty">このシーズンの投稿はありません</p>'}</div>`;
}

function renderRanking(){updateSeasonHeader();const isRate=period==='rate'||period==='monthly-rate';const monthly=period==='month'||period==='monthly-rate';document.querySelectorAll('[data-rank-scope]').forEach(b=>b.classList.toggle('active',b.dataset.rankScope===(monthly?'month':'all')));document.querySelectorAll('[data-period]').forEach(b=>{b.classList.toggle('hidden',b.dataset.scope!==(monthly?'month':'all'));b.classList.toggle('active',b.dataset.period===period)});show('rankCategoryWrap',!isRate&&period!=='best');$('rankingPage').classList.toggle('rate-mode',isRate);if(isRate){renderRateRanking(monthly);return;}const month=period==='month'?monthKey(new Date()):null;const bestOnly=period==='best';const arr=ranking(bestOnly?null:$('rankCategory').value,month,bestOnly);$('rankingList').innerHTML=arr.length?arr.map((p,i)=>postHtml(p,competitionRank(arr,i,r=>r.moves))).join(''):'まだ投稿がありません。'}


function socialLinks(owner){const links=Array.isArray(owner.snsLinks)?owner.snsLinks:[];return links.filter(u=>typeof u==='string'&&/^https:\/\//i.test(u)).slice(0,3).map(u=>{try{const url=new URL(u);const display=(url.hostname.replace(/^www\./,'')+url.pathname.replace(/\/$/,'')).slice(0,48);return `<a href="${safe(url.href)}" target="_blank" rel="noopener noreferrer" class="social-link">${safe(display)} ↗</a>`;}catch{return '';}}).join('');}
  
  
function profileIdentity(uid,owner,subtitle){return `<div class="shared-profile-identity">${avatar(owner,uid,true)}<div class="shared-profile-person"><h2>${safe(owner.name||'ユーザー')}</h2><div class="muted">${safe(subtitle)}</div></div></div>`;}
function populateSettings(){const profile=profiles[user.uid]||{};$('editName').value=profile.name||'';for(let i=0;i<3;i++)$('social'+(i+1)).value=(profile.snsLinks||[])[i]||''}
// Titles are derived from completed seasons, using record-based ranking.
function earnedTitles(uid){
 const now=currentSeasonMonth(), mine=posts.filter(p=>p.uid===uid), months=[...new Set(mine.map(p=>monthKey(dateOf(p))))].filter(m=>m>= '2026-11'&&m<now).sort().reverse();
 const result=[];
 for(const month of months){
  const season=seasonForMonth(month);const [y,m]=month.split('-').map(Number);const time=new Date(y,m,1).getTime();
  for(const cat of categories){
   const rows=ranking(cat,month),i=rows.findIndex(p=>p.uid===uid);if(i<0)continue;
   const rank=competitionRank(rows,i,p=>p.moves);if(rank>3)continue;
   result.push({month,time,level:4-rank,label:season+' '+categoryLabel(cat).replace(/編成$/,'')+rank+'位',emoji:['🥇','🥈','🥉'][rank-1]});
  }
  const count=mine.filter(p=>monthKey(dateOf(p))===month).length;
  for(const n of [Math.min(30,Math.floor(count/10)*10)])if(n>=10)result.push({month,time,level:n/10,label:season+' 完走'+n+'回達成',emoji:['🎖️','🏆','👑'][n/10-1]});
 }
 return result;
}
function titlePlate(t){return `<div class="title-plate title-level-${t.level}"><span class="title-label">${safe(t.label)}</span><span class="title-emoji">${t.emoji}</span></div>`}
function renderProfile(targetId='profileContent',uid=profileUid||user.uid,view=roadProfileView){
 if(view==='ux'){renderUxProfileInto(targetId,uid);return;}
 const target=$(targetId),prefix=targetId==='profileContent'?'':'ni-';target.classList.add('road-profile-content');
 const owner=profiles[uid]||{},mine=posts.filter(p=>p.uid===uid),best=sorted(mine)[0];
 const currentMonth=monthKey(new Date());
 const thisMonthPosts=mine.filter(p=>monthKey(dateOf(p))===currentMonth).length;
 const months=[...new Set(posts.map(p=>monthKey(dateOf(p))))].filter(m=>m>='2026-11'&&m<currentMonth).sort().reverse();
 const rateGains=postRateGains(uid);
 const history=months.map(month=>{
  const rows=categories.map(cat=>{
   const arr=ranking(cat,month),pos=arr.findIndex(p=>p.uid===uid),rank=pos<0?null:competitionRank(arr,pos,r=>r.moves);
   const record=pos<0?null:arr[pos];
   return `<div class="monthly-row"><span>${safe(categoryLabel(cat))}</span><b class="${rankClass(rank)}">${rank===null?'／':rank+'位'}</b></div>${record?postHtml(record,null,rateGains.get(record.id)??0):''}`;
  }).join('');
  const mr=monthlyRate(uid,month);return `<div class="monthly-group"><b>${safe(seasonForMonth(month)||month)}（${safe(month)}）</b>${rows}<div class="monthly-row"><span>月間レート</span>${monthlyDisplay(mr)}</div><div class="rate-number ${rateColorClass(mr*10)}">${safe(monthlyTier(mr))}</div><details><summary>ベスト枠</summary>${monthlySlots(uid,month)}</details></div>`;
 });
 const opened=new Set([...target.querySelectorAll('details[open]')].map(x=>x.id));
 const historyPosts=(profileSort==='points'?[...mine].sort((a,b)=>pointsForPost(b)-pointsForPost(a)||dateOf(b)-dateOf(a)):profileSort==='new'?[...mine].sort((a,b)=>dateOf(b)-dateOf(a)):sorted(mine)).map(p=>postHtml(p,null,rateGains.get(p.id)??0)).join('')||'<p class="muted">まだ投稿がありません</p>';
 target.innerHTML=`${profileIdentity(uid,owner,uid===user.uid?'自分のプロフィール':'ユーザープロフィール')}<div class="profile-rating shared-profile-rating">レート <strong class="rate-number ${rateColorClass(ratingFor(uid))}">${formatRate(ratingFor(uid))}</strong>pt</div><div class="profile-rating shared-profile-rating">月間レート ${monthlyDisplay(monthlyRate(uid))}</div>${socialLinks(owner)?`<div class="social-links">${socialLinks(owner)}</div>`:''}<hr><div>投稿数（完走回数）</div><div class="stat">${mine.length} 回</div><div style="margin-top:12px">今月の投稿数</div><div class="stat">${thisMonthPosts} 回</div><h3>自己ベスト（最高残り手数）</h3>${best?postHtml(best):'<p class="muted">まだ記録がありません</p>'}<details id="${prefix}roadMonthlyBest" ${opened.has(prefix+'roadMonthlyBest')?'open':''}><summary>今月のベスト枠</summary>${monthlySlots(uid)}</details><details id="${prefix}roadMonthlyDetails" ${opened.has(prefix+'roadMonthlyDetails')?'open':''}><summary>月毎の記録</summary>${history.join('')||'<p class="muted">ランキング履歴がありません</p>'}</details><details id="${prefix}roadTitleDetails" ${opened.has(prefix+'roadTitleDetails')?'open':''}><summary>称号一覧</summary>${earnedTitles(uid).map(titlePlate).join('')||'<p class="muted">まだ称号がありません</p>'}</details><details id="${prefix}roadHistoryDetails" ${opened.has(prefix+'roadHistoryDetails')?'open':''}><summary>投稿履歴</summary><label for="${prefix}profileSort">並び順</label><select id="${prefix}profileSort" class="profile-sort"><option value="new" ${profileSort==='new'?'selected':''}>新しい順</option><option value="moves" ${profileSort==='moves'?'selected':''}>残り手数の多い順</option><option value="points" ${profileSort==='points'?'selected':''}>獲得ポイント順</option></select><div id="${prefix}profilePosts">${historyPosts}</div></details>`;
}
function roadHistoricalFeed(){
 const gains=new Map(),tierEvents=[],monthlyEvents=[];
 // Rebuild historical rates from all saved posts, using the same top-100 rule as the profile.
 for(const uid of new Set(posts.map(p=>p.uid))){
  const history=posts.filter(p=>p.uid===uid).sort((a,b)=>dateOf(a)-dateOf(b)||a.id.localeCompare(b.id));
  let top=[],prior=0;
  const monthlyCounts=new Map();
  for(const p of history){
   const month=monthKey(dateOf(p)), count=(monthlyCounts.get(month)||0)+1;monthlyCounts.set(month,count);
   if([10,20,30].includes(count))monthlyEvents.push({type:"monthly",uid,post:p,count,time:dateOf(p).getTime()});
   top=bestRatePosts([...top,p]);
   const next=sumPostRates(top);
   gains.set(p.id,Math.max(0,Math.round((next-prior)*10)/10));
   for(const tier of rateTiers){
    if(prior<tier.threshold&&next>=tier.threshold){
     tierEvents.push({uid,post:p,tier,rate:next,time:dateOf(p).getTime()});
    }
   }
   prior=next;
  }
 }
 const feed=posts.map(p=>({type:'post',post:p,time:dateOf(p).getTime()}));
 for(const event of tierEvents)feed.push({type:'tier',...event});
 feed.push(...monthlyEvents);
 feed.sort((a,b)=>b.time-a.time||(a.type==='monthly'?-2:a.type==='tier'?-1:1)-(b.type==='monthly'?-2:b.type==='tier'?-1:1)||String(b.post?.id||'').localeCompare(String(a.post?.id||'')));
 return {feed,gains,tierEvents,monthlyEvents};
}
let feedKind="road";
function syncYoutubeHeader(){const active=!uxMode&&page==='feed'&&feedKind==='youtube';$('youtubeHeader').classList.toggle('active',active);$('youtubeHeader').setAttribute('aria-pressed',String(active));document.querySelectorAll('#siteHeader [data-page="feed"]').forEach(b=>b.classList.toggle('active',!uxMode&&page==='feed'&&!active));}
function renderRoadFeed(){
 syncYoutubeHeader();
 $('feedTitle').textContent=feedKind==='youtube'?'YouTube付き投稿':'みんなの投稿';
 show('feedTabs',feedKind!=='youtube');
 document.querySelectorAll('[data-feed-kind]').forEach(b=>b.classList.toggle('active',b.dataset.feedKind===feedKind));
 updateUnread();
 if(feedKind==='ux'||feedKind==='youtube'){renderUxFeed();return;}
 const target=$('roadFeedList');if(!target)return;
 const {feed,gains,tierEvents,monthlyEvents}=roadHistoricalFeed();
 $('roadFeedCount').textContent=`全${posts.length}件の投稿・レート帯変更${tierEvents.length}件・完走達成${monthlyEvents.length}件`;
 target.innerHTML=feed.length?feed.map(item=>{
  if(item.type==='monthly'){
   const owner=profiles[item.uid]||{};
   return `<article class="road-chat-message road-chat-tier-message"><button type="button" class="road-chat-avatar person" data-uid="${safe(item.uid)}" aria-label="${safe(owner.name||'ユーザー')}のプロフィール">${avatar(owner,item.uid)}</button><div class="road-chat-content"><div class="road-chat-byline"><button type="button" class="road-chat-author person" data-uid="${safe(item.uid)}">${safe(owner.name||'ユーザー')}</button><time>${dateStr(dateOf(item.post))}</time></div><div class="road-chat-tier-event"><span class="tier-icon" aria-hidden="true">🏁</span><div class="tier-details"><strong style="color:#eaff36">MONTHLY COMPLETE!</strong><div>今月の完走回数が${item.count}回に達しました！</div></div></div></div></article>`;
  }
  if(item.type==='tier'){
   const owner=profiles[item.uid]||{};
   return `<article class="road-chat-message road-chat-tier-message"><button type="button" class="road-chat-avatar person" data-uid="${safe(item.uid)}" aria-label="${safe(owner.name||'ユーザー')}のプロフィール">${avatar(owner,item.uid)}</button><div class="road-chat-content"><div class="road-chat-byline"><button type="button" class="road-chat-author person" data-uid="${safe(item.uid)}">${safe(owner.name||'ユーザー')}</button><time>${dateStr(dateOf(item.post))}</time></div><div class="road-chat-tier-event"><span class="tier-icon" aria-hidden="true">🏅</span><div class="tier-details"><strong>RATING UP! <span class="rate-number ${rateColorClass(item.tier.threshold)}">${safe(item.tier.label)}</span> に到達！</strong><div class="muted">レート <strong class="rate-number ${rateColorClass(item.rate)}">${formatRate(item.rate)}</strong>pt</div></div></div></div></article>`;
  }
  const p=item.post,owner=profiles[p.uid]||{},photo=imageUrl(p.image),gain=gains.get(p.id);
  return `<article class="road-chat-message"><button type="button" class="road-chat-avatar person" data-uid="${safe(p.uid)}" aria-label="${safe(owner.name||'ユーザー')}のプロフィール">${avatar(owner,p.uid)}</button><div class="road-chat-content"><div class="road-chat-byline"><button type="button" class="road-chat-author person" data-uid="${safe(p.uid)}">${safe(owner.name||'ユーザー')}</button><time>${p.createdAt?.toDate?.()?dateStr(dateOf(p)):'投稿日時不明'}</time></div><div class="road-chat-bubble"><div class="road-chat-metrics"><span class="pill">${safe(categoryLabel(p.category))}</span><strong>残り ${p.moves} 手</strong></div><div class="road-chat-gain">レート増加：<strong>+${formatRate(gain??0)}pt</strong></div>${photo?`<img class="road-chat-image" src="${safe(photo)}" alt="${safe(owner.name||'ユーザー')}の完走記録画像" loading="lazy">`:'<p class="muted">画像を表示できません</p>'}</div></div></article>`;
 }).join(''):'<p class="muted">まだ投稿がありません。</p>';
}

function renderAdmin(){if(!isAdmin||!adminMode)return;renderAdminSections();renderAccounts();const all=[...posts].sort((a,b)=>dateOf(b)-dateOf(a));$('adminList').innerHTML=all.length?all.map(p=>postHtml(p)).join(''):'投稿はありません';}
async function displayLoginCard(){
 if(!user)return;
 const pass=$('cardVerifyPassword').value;
 if(!pass)return notify('パスワードを入力してください');
 const id=profiles[user.uid]?.accountId||rememberedId();
 if(!id)return notify('アカウントIDが見つかりません。保存済みのログインカードを使用してください');
 const btn=$('generateLoginCard');busy(btn,true);
 try{
  await reauthenticateWithCredential(user,EmailAuthProvider.credential(idEmail(id),pass));
  if(typeof QRCode!=='function')throw Error('QRコード作成ライブラリが読み込まれていません');
  const target=$('qrGenerator');target.innerHTML='';
  new QRCode(target,{text:JSON.stringify({type:'finish-ranking-login',id,pass}),width:300,height:300,correctLevel:QRCode.CorrectLevel.M});
  const qrCanvas=target.querySelector('canvas'),qrImg=target.querySelector('img');
  const qrSrc=qrCanvas?.toDataURL('image/png')||qrImg?.src;
  if(!qrSrc)throw Error('QRコードの生成に失敗しました');
  const qr=new Image();qr.src=qrSrc;await qr.decode();
  const canvas=document.createElement('canvas');canvas.width=840;canvas.height=1020;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,840,1020);
  ctx.fillStyle='#152038';ctx.textAlign='center';
  ctx.font='bold 38px system-ui,sans-serif';ctx.fillText('ポケロードランキング',420,85);
  ctx.font='26px system-ui,sans-serif';ctx.fillText('ログインカード',420,133);
  ctx.font='20px system-ui,sans-serif';ctx.fillText('ログイン情報を含む大切なカードです',420,225);
  ctx.font='22px system-ui,sans-serif';ctx.fillText('パスワード',420,308);
  ctx.font='bold 28px monospace';ctx.fillText(pass,420,350);
  ctx.imageSmoothingEnabled=false;ctx.drawImage(qr,220,390,400,400);ctx.imageSmoothingEnabled=true;
  ctx.font='20px system-ui,sans-serif';ctx.fillText('QRコードからログインできます',420,845);
  ctx.fillStyle='#b42336';ctx.font='bold 21px system-ui,sans-serif';ctx.fillText('このカードを他人に共有しないでください',420,915);
  $('loginCardPreview').src=canvas.toDataURL('image/png');show('loginCardPreview');show('loginCardHelp');
  $('cardVerifyPassword').value='';target.innerHTML='';
 }catch(e){notify('カード表示に失敗：'+errorText(e))}finally{busy(btn,false)}
}
async function verifyDeletionCard(){
 const input=$('deleteCardImage');input.value='';
 const file=await new Promise((resolve,reject)=>{
  const dialog=$('deleteCardDialog');dialog.showModal();
  const cancel=()=>{cleanup();reject(Error('削除をキャンセルしました'))};
  const confirm=()=>{if(!input.files[0]){notify('ログインカード画像を選択してください');return}const f=input.files[0];cleanup();resolve(f)};
  const cleanup=()=>{dialog.close();$('confirmDeleteCard').removeEventListener('click',confirm);$('cancelDeleteCard').removeEventListener('click',cancel);dialog.removeEventListener('cancel',onCancel)};
  const onCancel=e=>{e.preventDefault();cancel()};
  $('confirmDeleteCard').addEventListener('click',confirm);$('cancelDeleteCard').addEventListener('click',cancel);dialog.addEventListener('cancel',onCancel);
 });
 if(typeof jsQR!=='function')throw Error('QRコード読み取り機能を読み込めませんでした');
 const bitmap=await decodeImage(file);let code;
 try{const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);const d=ctx.getImageData(0,0,c.width,c.height);code=jsQR(d.data,c.width,c.height)}finally{bitmap.close?.()}
 if(!code)throw Error('ログインカードのQRコードを読み取れませんでした');
 let info;try{info=JSON.parse(code.data)}catch{throw Error('正しいログインカードではありません')}
 if(info.type!=='finish-ranking-login'||!info.id||!info.pass)throw Error('正しいログインカードではありません');
 const currentUid=user.uid;
 const currentAccountId=profiles[currentUid]?.accountId||rememberedId();
 if(info.id!==currentAccountId)throw Error('この投稿のアカウントのログインカードではありません');
 const credential=EmailAuthProvider.credential(idEmail(info.id),info.pass);
 await reauthenticateWithCredential(user,credential);
 if(auth.currentUser?.uid!==currentUid)throw Error('ログイン中のアカウントが変更されました。もう一度ログインしてください');
}
async function deletePost(id){if(!user)return;const p=posts.find(x=>x.id===id);if(!p||(!(isAdmin&&adminMode)&&p.uid!==user.uid))return;if(!confirm(`この投稿を削除しますか？\n${profiles[p.uid]?.name||'ユーザー'} / ${categoryLabel(p.category)} / 残り${p.moves}手\n削除すると元に戻せません。`))return;try{await verifyDeletionCard();await deleteDoc(doc(db,'posts',id));/* Cloudinary上の画像削除にはサーバー側の認証処理が必要です。Firestoreの投稿のみ削除します。 */notify('投稿を削除しました')}catch(err){notify('削除に失敗：'+errorText(err))}}
function renderRewards(){
 const mine=posts.filter(p=>p.uid===user.uid),select=$('rewardMonth'),selected=select.value||'all';
 const months=[...new Set([monthKey(new Date()),...mine.filter(p=>dateOf(p).getTime()>0).map(p=>monthKey(dateOf(p)))])].sort().reverse();
 select.innerHTML='<option value="all">全期間</option>'+months.map(m=>'<option value="'+m+'">'+m.replace('-','年')+'月</option>').join('');
 select.value=months.includes(selected)?selected:'all';
 const n=mine.filter(p=>select.value==='all'||(dateOf(p).getTime()>0&&monthKey(dateOf(p))===select.value)).length;
 for(const [id,m] of [['rewardS',6],['rewardM',8],['rewardL',2]])$(id).textContent='×'+(n*m).toLocaleString('ja-JP');
 $('rewardExp').textContent=(n*3900).toLocaleString('ja-JP');
}
let unreadLoaded=false;
let noticeTab="road";
let announcementStop=null,announcementRows=[],announcementReady=false,announcementRetryAt=0;
function renderAccounts(){
 if(!isAdmin||!adminMode)return;
 const rows=Object.entries(profiles).sort((a,b)=>dateOf(b[1])-dateOf(a[1])||a[0].localeCompare(b[0]));
 $('adminAccountCount').textContent='全'+rows.length+'人';
 const q=$('adminAccountSearch').value.trim().toLowerCase();
 $('adminAccounts').innerHTML=rows.filter(([uid,p])=>String(p.name||'').toLowerCase().includes(q)).map(([uid,p])=>`<div class="admin-account-row"><button type="button" class="person secondary mini" data-uid="${safe(uid)}" aria-label="プロフィールを見る">${avatar(p,uid)}</button><b>${safe(p.name||'ユーザー')}</b></div>`).join('')||'<p class="muted">該当するアカウントはありません</p>';
}
function updateUnread(){
 if(!user||!unreadLoaded)return;
 const feed=roadHistoricalFeed().feed.map(e=>JSON.stringify([e.type,e.post.id,e.tier?.threshold||e.count||0]));
 const notices=notificationEvents().map(e=>JSON.stringify([e.id||'',e.sort,e.html.includes('RATING UP!')?'tier:'+ (e.html.match(/notice-tier[^>]*>([^<]+)/)?.[1]||''):e.html.includes('MONTHLY COMPLETE!')?'monthly':e.id?'gain':e.html]));
 let totalFeed=0,totalNotices=0;
 const updates=[...document.querySelectorAll("[data-update-id]")].map(e=>e.dataset.updateId);
 for(const [kind,ids] of [['feed',feed],...(podiumUxReady?[['uxfeed',uxPosts.map(p=>String(p.id))]]:[]),['notifications',notices],['updates',updates]]){
  const key='pokeroad-read-v1:'+user.uid+':'+kind;
  let prior;try{prior=JSON.parse(localStorage.getItem(key)||'null')}catch{}
  if(!Array.isArray(prior))prior=kind==='updates'?[]:ids;
  const reading=!uxMode&&(kind==='uxfeed'?page==='feed'&&feedKind==='ux':kind==='feed'?page==='feed'&&feedKind==='road':page==='notifications'&&noticeTab===(kind==='updates'?'updates':'road'));
  const seen=new Set(prior);const count=reading?0:ids.filter(id=>!seen.has(id)).length;
  try{localStorage.setItem(key,JSON.stringify(reading?[...new Set([...ids,...(kind==='updates'&&!announcementReady?prior.filter(id=>String(id).startsWith('announcement:')):[])])]:prior.filter(id=>ids.includes(id)||(kind==='updates'&&!announcementReady&&String(id).startsWith('announcement:')))))}catch{}
  if(kind==='feed'||kind==='uxfeed'){totalFeed+=count;const tab=document.querySelector('[data-feed-kind="'+(kind==='feed'?'road':'ux')+'"]');if(tab){let b=tab.querySelector('.feed-tab-unread');if(!b){b=document.createElement('span');b.className='feed-tab-unread';tab.append(b)}b.hidden=!count;b.textContent=String(count);b.setAttribute('aria-label','未読'+count+'件')}continue;}
  totalNotices+=count;
  const tab=document.querySelector('[data-notice-tab="'+(kind==='updates'?'updates':'road')+'"]');
  if(tab){let badge=tab.querySelector('.feed-tab-unread');if(!badge){badge=document.createElement('span');badge.className='feed-tab-unread';tab.append(badge)}badge.hidden=!count;badge.textContent=String(count);badge.setAttribute('aria-label','未読'+count+'件');}
 }
 const noticeButton=document.querySelector('#siteHeader [data-page=notifications]');if(noticeButton){let badge=noticeButton.querySelector('.unread-count');if(!badge){badge=document.createElement('span');badge.className='unread-count';noticeButton.append(badge)}badge.hidden=!totalNotices;badge.textContent=String(totalNotices);badge.setAttribute('aria-label','未読'+totalNotices+'件');}
 const button=document.querySelector('#siteHeader [data-page=feed]');let badge=button.querySelector('.unread-count');if(!badge){badge=document.createElement('span');badge.className='unread-count';button.append(badge)}badge.hidden=!totalFeed;badge.textContent=String(totalFeed);badge.setAttribute('aria-label','未読'+totalFeed+'件');
}
let podiumUxReady=false;
function podiumCounts(items){const counts=new Map();for(const p of items)if(p.uid)counts.set(p.uid,(counts.get(p.uid)||0)+1);return [...counts].map(([uid,value])=>({uid,value}));}
let podiumTab='road';
function podiumCard(label,rows,format,ux=false){
 const sorted=[...rows].sort((a,b)=>b.value-a.value||a.uid.localeCompare(b.uid)).slice(0,5);
 return `<div class="podium-card compact-five"><div class="podium-label">${label}</div>${Array.from({length:5},(_,i)=>{const r=sorted[i],rank=r?sorted.findIndex(x=>x.value===r.value)+1:i+1,c=['#ffdc70','#d7dfed','#dfa57a'][rank-1]||'#aab7ce';return `<div class="five-row" style="--medal:${c}"><b>${rank}位</b>${r?`<button class="person five-person" data-uid="${safe(r.uid)}" data-podium-view="${ux?'ux':'road'}">${avatar(profiles[r.uid]||{},r.uid)}<span>${safe(profiles[r.uid]?.name||'ユーザー')}</span></button>`:'<span class="five-person">—</span>'}<strong>${r?format(r.value):'—'}</strong></div>`}).join('')}</div>`;
}
function renderPodiums(){const el=$('podiumContent');if(!el)return;const counts=podiumCounts(posts.filter(p=>monthKey(dateOf(p))===currentSeasonMonth()));const unique=[...new Map(uxPosts.filter(p=>activeStage(p.stageIndex)).map(p=>[JSON.stringify([p.uid,p.stageIndex]),p])).values()];el.innerHTML=podiumTab==='road'?podiumCard('今月の完走数',counts,n=>n+'回')+podiumCard('自己ベスト（残り手数）',ranking(null,null,true).map(p=>({uid:p.uid,value:p.moves})),n=>n+'手'):podiumCard('クリア数',podiumUxReady?podiumCounts(unique):[],n=>n+' / '+uxStageOrder.length,true)+podiumCard('レート',podiumUxReady?uxRateRows():[],n=>n.toFixed(2)+'pt',true);document.querySelectorAll('[data-podium-tab]').forEach(b=>{const active=b.dataset.podiumTab===podiumTab;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});}
function render(){if(!user)return;updateHeaderAvatar();renderAnnouncements();updateUnread();renderRewards();if(page==='home'&&!uxMode){renderPodiums();renderHomeLogs();renderGoal();renderHomeTournament();renderChatPreview();}if(page==='ranking')renderRoadView();if(page==='feed')renderRoadFeed();if(page==='notifications')renderNotifications();if(page==='admin')renderAdmin();if(page==='profile')renderProfile();if(page==='settings')populateSettings()}
function openUserProfile(uid,view='road'){
 if(!user||!uid)return;
 profileUid=uid;roadProfileView=view==='ux'?'ux':'road';
 for(const id of ['logsDialog','chatDialog'])if($(id)?.open)$(id).close();
 go('profile');
}
function go(next){if(uxMode){uxMode=false;document.body.classList.remove('ux-active');show('uxRoot',false);show('uxTopBar',false);show('uxNav',false);show('nav');} if(next==='admin'&&!(isAdmin&&adminMode)){notify('運営管理を開くには運営モードに切り替えてください');return}page=next;startChat();show('roadPostFab',next==='home');show('siteHeader');show('nav',next!=='composer');$('globalUx').classList.remove('active');updateHeaderAvatar();closePostMenu();if(next==='profile'){document.querySelectorAll('#roadProfileToggle [data-profile-view]').forEach(b=>b.classList.toggle('active',b.dataset.profileView===roadProfileView));const mine=(profileUid||user.uid)===user.uid;show('profileSettingsBtn',mine);show('showLoginCardBtn',mine);show('logout',mine);show('adminModeBtn',mine&&isAdmin);}for(const n of ['home','tools','ranking','feed','profile','notifications','settings','admin'])show(n+'Page',n===next);show('roadComposerPage',next==='composer');document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===next));syncYoutubeHeader();render();scrollTo(0,0)}
function previousMonth(){const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-1);return monthKey(d)}
async function buildLastMonthImage(last,results){
 const c=document.createElement('canvas');c.width=900;c.height=1190;
 const ctx=c.getContext('2d');ctx.fillStyle='#101827';ctx.fillRect(0,0,900,1190);
 ctx.fillStyle='#1b2941';ctx.beginPath();ctx.roundRect(45,45,810,1100,28);ctx.fill();
 ctx.textAlign='center';ctx.fillStyle='#eaf1ff';ctx.font='bold 46px system-ui,sans-serif';ctx.fillText('🏆 ポケロードランキング',450,145);
 ctx.font='bold 42px system-ui,sans-serif';ctx.fillText(`${seasonForMonth(last)||last} 最終結果`,450,235);
 ctx.fillStyle='#acbad1';ctx.font='26px system-ui,sans-serif';ctx.fillText(`${last.replace('-','年')}月の各編成の最高順位`,450,292);
 ctx.fillStyle='#fff';ctx.font='bold 32px system-ui,sans-serif';
 const name=profiles[user.uid]?.name||'ユーザー';
 const shortName=[...name].slice(0,18).join('');ctx.fillText(shortName,450,375);
 results.forEach((r,i)=>{
   const y=485+i*145;
   ctx.fillStyle='#30425e';ctx.fillRect(90,y+45,720,2);
   ctx.textAlign='left';ctx.fillStyle='#eaf1ff';ctx.font='bold 31px system-ui,sans-serif';ctx.fillText(categoryLabel(r.cat),100,y);
   ctx.textAlign='right';ctx.fillStyle=r.rank===1?'#ffd700':r.rank===2?'#c0c0c0':r.rank===3?'#cd7f32':'#eaf1ff';ctx.font='bold 37px system-ui,sans-serif';ctx.fillText(r.rank===null?'ランク外':`${r.rank}位`,790,y);
 });
 ctx.textAlign='center';ctx.fillStyle='#acbad1';ctx.font='24px system-ui,sans-serif';ctx.fillText('月間レート',450,970);ctx.font='bold 48px system-ui,sans-serif';
 const rate=monthlyRate(user.uid,last),value=`${formatRate(rate)} pt`,width=ctx.measureText(value).width;
 const colors={'rate-blue-1':['#8df4ff','#1875ee'],'rate-blue-2':['#9af4ff','#6853df'],'rate-bronze-1':['#ffac50','#884521'],'rate-bronze-2':['#e8b88c','#99402d'],'rate-gold-1':['#fff47b','#ff9429'],'rate-gold-2':['#fff97e','#ff8916'],'rate-gold-3':['#ffffa4','#ff7800'],'rate-rainbow-1':['#2779ff','#ff8acb'],'rate-rainbow-2':['#176dff','#ff65c3'],'rate-rainbow-3':['#075bff','#ff42b1'],'rate-ultra':['#ff5c91','#ffe45f','#6bf5b0','#65d6ff','#a47bff','#ff6acb']};colors['rate-ultra-max']=colors['rate-ultra'];
 const stops=colors[rateColorClass(rate)];ctx.fillStyle='#fff';if(stops){const g=ctx.createLinearGradient(450-width/2,0,450+width/2,0);stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));ctx.fillStyle=g;}ctx.fillText(value,450,1040);
 return c.toDataURL('image/png');
}
async function showLastMonthOnce(){
 const current=monthKey(new Date()),key=`finish-ranking-last-month-${user.uid}`;
 if(localStorage.getItem(key)===current)return;
 const last=previousMonth();
 if(last<'2026-11')return;
 await showSeasonResult(last);
 localStorage.setItem(key,current);
}
async function showSeasonResult(last){
 if(!user||!/^\d{4}-\d{2}$/.test(last)||last<'2026-11'||last>=currentSeasonMonth())return;
 const results=categories.map(cat=>{
   const arr=ranking(cat,last),index=arr.findIndex(p=>p.uid===user.uid);
   return {cat,rank:index<0?null:competitionRank(arr,index,r=>r.moves)};
 });
 $('lastMonthTitle').textContent=`${seasonForMonth(last)} 最終結果（${last.replace('-','年')}月）`;
 $('lastMonthContent').innerHTML=results.map(r=>`<div class="item"><div class="grow"><b>${safe(categoryLabel(r.cat))}</b></div><b class="${rankClass(r.rank)}">${r.rank===null?'ランク外':`${r.rank}位`}</b></div>`).join('')+`<div class="item"><div class="grow"><b>月間レート</b></div>${monthlyDisplay(monthlyRate(user.uid,last))}</div>`;
 try{
   $('lastMonthImage').src=await buildLastMonthImage(last,results);
   if(!$('lastMonthDialog').open)$('lastMonthDialog').showModal();
 }catch(e){console.warn('順位画像生成に失敗',e);$('lastMonthImage').removeAttribute('src');if(!$('lastMonthDialog').open)$('lastMonthDialog').showModal();}
}

// Detect dark status/navigation bars only at the outer edges; keep the upload unchanged.
function finishOCRBounds(bitmap){
  const w=bitmap.width,h=bitmap.height;
  const c=document.createElement('canvas');c.width=Math.min(w,256);c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(bitmap,0,0,c.width,h);
  const data=ctx.getImageData(0,0,c.width,h).data;
  const dark=y=>{let n=0;for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4;if(Math.max(data[i],data[i+1],data[i+2])<45)n++;}return n/c.width>=.72;};
  const limit=Math.floor(h*.12), minimum=Math.max(4,Math.round(h*.008));
  function edge(reverse){let last=0,run=0;for(let i=0;i<limit;i++){if(dark(reverse?h-1-i:i)){last=i+1;run=0;}else if(++run>=Math.max(5,Math.round(h*.006)))break;}return last>=minimum&&last<limit?last:0;}
  const top=edge(false),bottom=edge(true);
  return {top,height:h-top-bottom};
}

async function verifyFinishImage(file){
  if(!file || !file.type.startsWith('image/'))throw Error('画像を選択してください');
  if(file.size>12*1024*1024)throw Error('画像は12MB以下にしてください');
  if(typeof Tesseract==='undefined')throw Error('文字認識ライブラリを読み込めません。通信環境を確認して再読み込みしてください');

  // A small edit-distance allowance helps with OCR errors, but avoids matching unrelated words.
  function editDistance(a,b){
    const prev=Array.from({length:b.length+1},(_,i)=>i);
    for(let i=1;i<=a.length;i++){
      let diagonal=prev[0];prev[0]=i;
      for(let j=1;j<=b.length;j++){
        const old=prev[j];
        prev[j]=Math.min(prev[j]+1,prev[j-1]+1,diagonal+(a[i-1]===b[j-1]?0:1));
        diagonal=old;
      }
    }
    return prev[b.length];
  }
  function recognized(text,type){
    const compact=String(text||'').normalize('NFKC').replace(/[\s　・.,，。:：\-ー_]/g,'').toUpperCase();
    if(type==='pr'){
      // PR60 / PR6O / PR６０ and one-character OCR mistakes.
      const latin=compact.replace(/[^A-Z0-9]/g,'');
      for(let i=0;i+4<=latin.length;i++){
        const token=latin.slice(i,i+4).replace(/O/g,'0').replace(/I/g,'1');
        if((editDistance(token,'PR60')<=1 && token.slice(0,2)!=='00') || editDistance(token,'SM60')<=1)return true;
      }
      return false;
    }
    if(type==='mega-eng'){
      const latin=compact.replace(/[^A-Z]/g,'');
      const target='MEGARAYQUAZA';
      if(latin.includes(target))return true;
      for(const size of [target.length-1,target.length,target.length+1]){
        for(let i=0;i+size<=latin.length;i++){
          if(editDistance(latin.slice(i,i+size),target)<=1)return true;
        }
      }
      return false;
    }
    const japanese=compact.replace(/[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu,'');
    const target='メガレックウザ';
    if(japanese.includes(target))return true;
    // Require a near-complete word: allow at most one substitution/omission.
    for(const size of [target.length-1,target.length,target.length+1]){
      for(let i=0;i+size<=japanese.length;i++){
        if(editDistance(japanese.slice(i,i+size),target)<=1)return true;
      }
    }
    return false;
  }

  const bitmap=await decodeImage(file);
  try{
    const w=bitmap.width,fullHeight=bitmap.height;
    if(w<250||fullHeight<400)throw Error('画像の解像度が低すぎます');
    // Relative coordinates work with different phone and tablet resolutions.
    const regions=[
      // English stage label at the upper-left of the supplied screenshot.
      {x:0,y:.035,w:.30,h:.065,lang:'eng',type:'pr'},
      {x:0,y:.055,w:.30,h:.065,lang:'eng',type:'pr'},
      {x:.60,y:.42,w:.40,h:.065,lang:'jpn',type:'mega'},
      {x:0,y:.045,w:.31,h:.13,lang:'eng',type:'pr'},
      // English boss name in the middle-right label.
      {x:.64,y:.332,w:.34,h:.058,lang:'eng',type:'mega-eng'},
      {x:.60,y:.32,w:.40,h:.14,lang:'eng',type:'mega-eng'},
      {x:0,y:0,w:.55,h:.25,lang:'eng',type:'pr'},
      {x:.56,y:.37,w:.44,h:.15,lang:'jpn',type:'mega'},
      {x:.54,y:.30,w:.46,h:.20,lang:'eng',type:'mega-eng'},
      {x:.30,y:.10,w:.70,h:.68,lang:'jpn',type:'mega'}
    ];
    let successfulOCR=0,lastOCRError;
    let bounds={top:0,height:fullHeight};
    try{bounds=finishOCRBounds(bitmap)}catch(e){console.warn("Black bar detection failed",e)}
    const frames=[bounds];
    if(bounds.top||bounds.height!==fullHeight)frames.push({top:0,height:fullHeight});
    for(const frame of frames){
    const h=frame.height;
    for(const r of regions){
      const x=Math.round(w*r.x),y=Math.round(h*r.y);
      const rw=Math.min(w-x,Math.round(w*r.w)),rh=Math.min(h-y,Math.round(h*r.h));
      const scale=Math.min(2.5,1600/rw,1600/rh);
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(rw*scale));
      canvas.height=Math.max(1,Math.round(rh*scale));
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      if(!ctx)throw Error('画像を処理できませんでした');
      ctx.drawImage(bitmap,x,y+frame.top,rw,rh,0,0,canvas.width,canvas.height);
      const original=ctx.getImageData(0,0,canvas.width,canvas.height);
      for(const mode of ['normal','brighten','contrast']){
        if(mode!=='normal'){
          // Restore the source before each preprocessing pass.
          ctx.putImageData(original,0,0);
          const pixels=new Uint8ClampedArray(original.data);
          for(let i=0;i<pixels.length;i+=4){
            const gray=.299*pixels[i]+.587*pixels[i+1]+.114*pixels[i+2];
            if(mode==='brighten'){
              // Gamma brightening reveals lettering under translucent dark overlays.
              for(let c=0;c<3;c++)pixels[i+c]=Math.min(255,255*Math.pow(pixels[i+c]/255,.48));
            }else{
              const adjusted=Math.max(0,Math.min(255,(gray-128)*1.7+128));
              pixels[i]=pixels[i+1]=pixels[i+2]=adjusted;
            }
          }
          ctx.putImageData(new ImageData(pixels,canvas.width,canvas.height),0,0);
        }
        try{
          // A PNG blob avoids passing a live canvas across worker boundaries.
          const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('OCR画像変換に失敗')),'image/png'));
          const result=await Tesseract.recognize(blob,r.lang,{logger:()=>{}});
          successfulOCR++;
          if(recognized(result.data?.text,r.type))return true;
        }catch(e){lastOCRError=e;console.warn('OCR attempt failed',e)}
      }
    }
    }
    if(!successfulOCR&&lastOCRError)throw Error('文字認識処理に失敗しました：'+(lastOCRError.message||lastOCRError));
    throw Error('「PR60」「SM60」「メガレックウザ」「Mega Rayquaza」を確認できませんでした。ステージ名かボス名がはっきり写った完走画像を選択してください');
  }finally{bitmap.close?.()}
}

async function submitPost(){const b=$('submitPost'),file=$('postImage').files[0],num=Number($('moves').value),cat=$('category').value;if(!file)return notify('完走した瞬間の画像を選んでください');if($('moves').value.trim()===''||!Number.isInteger(num)||num<0||num>9999)return notify('残り手数を0〜9999の整数で入力してください');if(!categories.includes(cat)||b.disabled||!user)return;const uid=user.uid,goalId=goalPostToken(uid);busy(b,true);notify('投稿画像の文字を確認しています…');try{await verifyFinishImage(file);if(user?.uid!==uid)throw Error('アカウントが変更されました');const image=await uploadImage(file,`posts/${uid}/${crypto.randomUUID()}.jpg`,{original:true});if(user?.uid!==uid)throw Error('アカウントが変更されました');const ref=await addDoc(collection(db,'posts'),{uid,image,moves:num,category:cat,createdAt:serverTimestamp()});const goalSaved=await goalPostSaved(uid,goalId,ref.id);if(user?.uid!==uid)return;$('postImage').value='';$('moves').value='';show('postPreview',false);notify(goalSaved?'投稿しました！':'投稿しましたが、目標経験値の更新を保存できませんでした。');go('ranking')}catch(e){notify('投稿に失敗：'+errorText(e))}finally{busy(b,false)}}
async function saveProfile(){const b=$('saveProfile'),name=$('editName').value.trim(),file=$('editAvatar').files[0];if(!name)return notify('名前を入力してください');const links=[];for(let i=1;i<=3;i++){const raw=$('social'+i).value.trim();if(!raw)continue;try{const url=new URL(raw);if(url.protocol!=='https:'||!url.hostname.includes('.'))throw Error();if(raw.length>500)throw Error();links.push(url.href)}catch{return notify('SNSリンク '+i+' は https:// から始まる正しいURLを入力してください')}}busy(b,true);try{const old=profiles[user.uid]||{};let avatarUrl=old.avatar||'';if(file)avatarUrl=await uploadImage(file,`avatars/${user.uid}/${Date.now()}.jpg`);await setDoc(doc(db,'profiles',user.uid),{name,avatar:avatarUrl,snsLinks:links},{merge:true});if(uxMode)openUserProfile(user.uid,'ux');notify('設定を保存しました')}catch(e){notify('保存に失敗：'+errorText(e))}finally{busy(b,false)}}

function setupRateCalculator(){
 const rateTab=$('calcRateTab'),movesTab=$('calcMovesTab');
 const cats=[['コンボ編成','混合編成'],['リレーラッシュ編成','リレーラッシュ編成'],['その他編成','その他']];
 const calc=(category,moves)=>pointsForPost({category,moves});
 function nearest(category,target){
  const base=calc(category,0),cap=category==='その他'?40:50;
  // Always meet or exceed the requested rate when possible.
  // A tiny epsilon avoids floating-point errors at exact 0.4pt steps.
  const raw=(target-base)/0.4;
  const n=Math.max(0,Math.min(cap,Math.ceil(raw-1e-9)));
  return {moves:n,rate:calc(category,n),reachable:target<=calc(category,cap)+1e-9};
 }
 function renderCalc(){
  const mv=$('calcMoves').value.trim(),points=$('calcPoints').value.trim();
  if(mv===''||!$('calcCategory').value){$('calcRateResult').textContent='編成と残り手数を入力してください';}
  else if(!Number.isSafeInteger(Number(mv))||Number(mv)<0){$('calcRateResult').textContent='0以上の整数を入力してください';}
  else{const cat=$('calcCategory').value;const val=calc(cat,Number(mv));$('calcRateResult').innerHTML=`<div class="calc-small">この記録の獲得レート</div><div class="calc-big">+${formatRate(val)}pt</div><div class="calc-small">${cat==='その他'?'84 ＋ 残り手数 × 0.4（最大40手）':'80 ＋ 残り手数 × 0.4（最大50手）'}</div>`;}
  if(points===''||!Number.isFinite(Number(points))){$('calcMovesResult').textContent='レートを数値で入力してください';return;}
  const target=Number(points);
  $('calcMovesResult').innerHTML='<div class="calc-small">入力したレート以上になる最小の残り手数と実際のレート</div>'+cats.map(([name,cat])=>{const r=nearest(cat,target);return `<div class="calc-row"><div>${name}</div><div class="calc-line"><strong>${r.reachable?r.moves+'手':'達成不可'}</strong><span class="calc-pt">${formatRate(r.rate)}pt${r.reachable?'（獲得）':'（最大）'}</span></div></div>`}).join('');
 }
 function switchTab(rate){$('calcRateInputs').classList.toggle('hidden',!rate);$('calcMovesInputs').classList.toggle('hidden',rate);rateTab.classList.toggle('active',rate);movesTab.classList.toggle('active',!rate);rateTab.setAttribute('aria-pressed',String(rate));movesTab.setAttribute('aria-pressed',String(!rate));renderCalc()}
 rateTab.addEventListener('click',()=>switchTab(true));movesTab.addEventListener('click',()=>switchTab(false));
 ['calcCategory','calcMoves','calcPoints'].forEach(id=>$(id).addEventListener('input',renderCalc));renderCalc();
}


const STAGE_RANKS=['F','F+','E','E+','D','D+','C','C+','B','B+','A','A+','S','S+','SS'];
const DEFAULT_POINTS={F:80,'F+':81.5,E:83,'E+':84.5,D:86,'D+':87.5,C:89,'C+':90.5,B:92,'B+':94,A:96,'A+':97,S:98,'S+':99,SS:100};
const baseUxStages=uxData.stages.map(st=>({...st,points:st.difficulty==='A'?96:st.points,kind:'NI',deleted:false}));
let uxStages=baseUxStages.slice(),uxStageOrder=[...baseStageOrder];
const uxMons=uxData.mons;
const activeStage=i=>!!uxStages[i]&&!uxStages[i].deleted;
function uxClearProgress(uid){
 const ids=new Set(uxStageOrder.filter(activeStage));
 const cleared=new Set(uxPosts.filter(p=>p.uid===uid&&ids.has(p.stageIndex)).map(p=>p.stageIndex));
 const byTier=new Map(STAGE_RANKS.map(d=>[d,{count:0,total:0,complete:false}]));
 for(const i of ids){
  const tier=byTier.get(uxStages[i].difficulty);
  if(!tier)continue;
  tier.total++;
  if(cleared.has(i))tier.count++;
 }
 for(const tier of byTier.values())tier.complete=tier.total>0&&tier.count===tier.total;
 return {cleared,byTier,total:ids.size};
}
function uxTierHeading(s,progress){
 const {count,total,complete}=progress.byTier.get(s.difficulty);
 return `<div class="ux-tier-heading${complete?' complete':''}" data-difficulty="${s.difficulty}"><span class="ux-tier-label">${s.difficulty}</span>${complete?'<span class="ux-tier-conquest">✓ 制覇</span>':''}<span class="ux-tier-count">${count} / ${total}</span><span class="ux-tier-points">${s.points}pt</span></div>`;
}
function stageKind(st){return '<span class="ux-kind '+(st.kind==='NIS'?'nis':'')+'">'+(st.kind==='NIS'?'NIS':'NIクリア')+'</span>'+(st.deleted?'<span class="ux-kind archived">対象外</span>':'')}
function stageChoiceLabel(st){return st.name+' '+st.stage+'（'+(st.kind==='NIS'?'NIS':'NIクリア')+'）'}
function stageName(st){return '<span class="ux-stage-name"><b>'+safe(st.name)+'</b></span>'}
function stageType(st){return '<span class="ux-stage-type">'+stageKind(st)+'</span>'}
const stageNameCollator=new Intl.Collator('ja',{numeric:true,sensitivity:'base'});
function normalizeSearchText(value){
 return String(value??'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60)).trim();
}
function stageMatchesSearch(st,q){return normalizeSearchText(stageChoiceLabel(st)).includes(normalizeSearchText(q))}
function stageNumber(st){const m=String(st.stage).match(/\d+/);return m?Number(m[0]):Infinity}
function sortStageIds(ids,mode='points'){
 return [...ids].sort((a,b)=>{
  const x=uxStages[a],y=uxStages[b];
  const stageOrder=()=>{const n=stageNumber(x)-stageNumber(y);return n||stageNameCollator.compare(x.stage,y.stage)||stageNameCollator.compare(x.name,y.name)||a-b};
  if(mode==='stage')return stageOrder();
  if(mode==='name')return stageNameCollator.compare(x.name,y.name)||stageOrder();
  return y.points-x.points||STAGE_RANKS.indexOf(y.difficulty)-STAGE_RANKS.indexOf(x.difficulty)||a-b;
 });
}
function sortStagesByPoints(ids){return sortStageIds(ids,'points')}

function uxBest(uid){return [...new Set(uxPosts.filter(p=>p.uid===uid).map(p=>p.stageIndex))].filter(activeStage).sort((a,b)=>uxStages[b].points-uxStages[a].points||uxStageOrder.indexOf(a)-uxStageOrder.indexOf(b)).slice(0,10)}
function uxBase(set){return [...set].filter(activeStage).map(i=>uxStages[i].points).sort((a,b)=>b-a).slice(0,10).reduce((a,b)=>a+b,0)}
function uxRate(uid){return uxBest(uid).reduce((n,i)=>n+uxStages[i].points,0)}
function uxRateRows(){return [...new Set(uxPosts.filter(p=>p.uid&&activeStage(p.stageIndex)).map(p=>p.uid))].map(uid=>({uid,value:uxRate(uid)}))}
function uxDifficulty(s){return `<span class="ux-difficulty" data-difficulty="${s.difficulty}">${s.difficulty}</span>`}
const uxDate=p=>p.createdAt?.toDate?.()||new Date(0);
const uxImg=src=>src&&(/^(https:\/\/res\.cloudinary\.com\/|data:image\/)/.test(src))?src:'';
function uxStageButton(i){const s=uxStages[i];const count=uxPosts.filter(p=>p.stageIndex===i).length;return `<button class="ux-entry" data-ux-stage="${i}">${uxDifficulty(s)}<span class="ux-entry-count">${count}</span><img src="${safe(s.img)}" alt="">${stageName(s)}${stageType(s)}<small class="ux-stage-meta">${safe(s.stage)}<br>${s.points}pt</small><span>›</span></button>`}
function uxRenderStages(){
 const q=$('uxSearch').value.trim(),mode=$('uxStageSort').value||'points';
 const filtered=sortStageIds(uxStageOrder.filter(i=>stageMatchesSearch(uxStages[i],q)),mode);
 const progress=uxClearProgress(user?.uid);
 $('uxStageCount').textContent=`${filtered.length}件表示中（全${uxStageOrder.length}件）`;
 $('uxStages').innerHTML=filtered.map((i,j)=>{
  const s=uxStages[i],prev=uxStages[filtered[j-1]];
  return (mode==='points'&&(!prev||prev.difficulty!==s.difficulty||prev.points!==s.points)?uxTierHeading(s,progress):'')+uxStageButton(i);
 }).join('');
}

function uxAvatar(p,uid,big=false){return avatar(p,uid,big)}
function uxEnter(){if(!user)return;show('roadPostFab',false);uxMode=true;uxPage='home';uxProfileUid=user.uid;document.body.classList.add('ux-active');show('siteHeader');for(const n of ['home','tools','ranking','feed','profile','notifications','settings','admin'])show(n+'Page',false);show('roadComposerPage',false);show('nav');show('uxRoot');show('uxTopBar',false);show('uxNav',false);uxRender();scrollTo(0,0)}
function uxExit(){uxMode=false;document.body.classList.remove('ux-active');show('uxRoot',false);show('uxTopBar',false);show('uxNav',false);show('nav');profileUid=user.uid;roadProfileView='road';go('home')}
function uxGo(p){if(p==='profile'){openUserProfile(uxProfileUid||user.uid,uxProfileView);return}uxPage=p;uxRender();scrollTo(0,0)}
function uxRender(){syncYoutubeHeader();show('siteHeader');show('nav',uxPage!=='form');show('uxMainTabs',['home','ranking','rates'].includes(uxPage));$('globalUx').classList.add('active');document.querySelectorAll('#nav [data-page]').forEach(b=>b.classList.remove('active'));updateHeaderAvatar();closePostMenu();show('uxTopBar',uxPage==='home');show('uxReturn',uxPage==='home');show('settingsPage',uxPage==='settings');show('uxRoot',uxPage!=='settings');if(uxPage==='settings')populateSettings();for(const n of ['uxHome','uxStage','uxForm','uxProfile','uxRanking','uxRates'])show(n,uxPage===n.slice(2).toLowerCase());if(uxPage==='home')uxRenderStages();if(uxPage==='stage')uxRenderStage();if(uxPage==='profile')uxRenderProfile();if(uxPage==='ranking'){uxRenderRanking()}if(uxPage==='rates'){uxRenderRates();$('uxRankingUsageList').innerHTML=uxUsageHtml();show('uxRankingUsagePanel');}document.querySelectorAll('[data-ux-page]').forEach(b=>b.classList.toggle('active',b.dataset.uxPage===(uxPage==='settings'?'profile':uxPage)))}
function uxOpenStage(i){if(!uxStages[i])return;if(!uxMode)uxEnter();uxStageIndex=i;uxStageView='posts';uxGo('stage')}
function uxProfileStageRow(i){const st=uxStages[i];return `<button type="button" class="ux-entry ux-profile-stage" data-ux-stage="${i}">${uxDifficulty(st)}<img src="${safe(st.img)}" alt="">${stageName(st)}${stageType(st)}<small class="ux-stage-meta">${safe(st.stage)}<br>${st.points}pt</small><span>›</span></button>`}
function uxProfileHtml(uid){const owner=profiles[uid]||{};const mine=uxPosts.filter(p=>p.uid===uid);const unique=[...new Set(mine.map(p=>p.stageIndex))].filter(i=>Number.isInteger(i)&&uxStages[i]);return `${profileIdentity(uid,owner,'NIクリア報告場')}${socialLinks(owner)?`<div class="social-links">${socialLinks(owner)}</div>`:''}<div class="panel ux-profile-progress">${uxProgressHtml(uid,"profile")}</div><details class="ux-profile-fold"><summary>ベスト枠 <small>${uxBest(uid).length} / 10枠</small></summary>${uxBest(uid).map(uxProfileStageRow).join('')||'<p class="muted">まだクリア報告がありません</p>'}</details><details class="ux-profile-fold"><summary>クリアしたステージ <small>${unique.length}件</small></summary>${unique.length?sortStagesByPoints(unique).map(uxProfileStageRow).join(''):'<p class="muted">まだクリア報告がありません</p>'}</details>`}
function renderUxProfileInto(id,uid){$(id).classList.remove('road-profile-content');$(id).innerHTML=uxProfileHtml(uid)}
function uxRenderProfile(){const uid=uxProfileUid||user.uid;const mine=uid===user.uid;show('uxAccountActions',mine);$('uxProfile').querySelectorAll('[data-profile-view]').forEach(b=>b.classList.toggle('active',b.dataset.profileView===uxProfileView));if(uxProfileView==='road')renderProfile('uxProfileContent',uid,'road');else renderUxProfileInto('uxProfileContent',uid)}
function uxUsageCounts(stageIndex=null){
 const counts=new Map();
 for(const post of uxPosts){
  if(stageIndex!==null&&post.stageIndex!==stageIndex)continue;
  if(!(stageIndex===null?activeStage(post.stageIndex):uxStages[post.stageIndex])||!Array.isArray(post.team))continue;
  for(const j of post.team){
   if(!Number.isInteger(j)||!uxMons[j])continue;
   counts.set(j,(counts.get(j)||0)+1);
  }
 }
 return [...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
}
function uxUsageHtml(stageIndex=null){
 const ranks=uxUsageCounts(stageIndex);
 if(!ranks.length)return '<p class="muted">まだ使用ポケモンの記録がありません。</p>';
 return `<p class="muted">投稿された4匹の編成を集計しています。同じポケモンを複数回使用した場合は、その回数分カウントします。</p>`+
 ranks.map(([j,n],i)=>{const mon=uxMons[j];return `<button type="button" class="ux-usage-item ux-usage-open" data-ux-usage-mon="${j}"><strong class="ux-usage-position">${competitionRank(ranks,i,r=>r[1])}位</strong><img src="${mon.img}" alt=""><span class="ux-usage-name">${safe(mon.name)}</span><strong class="ux-usage-count">${n}回 ›</strong></button>`}).join('');
}
function uxShowUsageStages(monIndex){
 const mon=uxMons[monIndex];if(!mon)return;
 const byStage=new Map();
 for(const p of uxPosts){if(!activeStage(p.stageIndex)||!Array.isArray(p.team))continue;const uses=p.team.filter(j=>j===monIndex).length;if(uses)byStage.set(p.stageIndex,(byStage.get(p.stageIndex)||0)+uses)}
 const rows=[...byStage.entries()].sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
 $('uxUsageDetailTitle').textContent=mon.name+' の使用ステージ';
 $('uxUsageDetailList').innerHTML=rows.length?rows.map(([idx,count],i)=>{const st=uxStages[idx];return `<button type="button" class="ux-usage-stage" data-ux-usage-stage="${idx}"><strong>${competitionRank(rows,i,r=>r[1])}位</strong><img src="${safe(st.img)}" alt=""><span><b>${safe(st.name)}</b><small>${safe(st.stage)}</small></span><strong>${count}回 ›</strong></button>`}).join(''):'<p class="muted">使用されたステージがありません。</p>';
 $('uxUsageDetail').showModal();
}
function uxRenderStage(){
 const ranking=uxStageView==='usage';
 show('uxPosts',!ranking);
 show('uxStageUsage',ranking);
 show('uxAdd',false);
 document.querySelectorAll('[data-ux-stage-view]').forEach(b=>b.classList.toggle('active',b.dataset.uxStageView===uxStageView));
 if(ranking){
  const st=uxStages[uxStageIndex];$('uxStageTitle').innerHTML=safe(st.name+'　'+st.stage)+' '+stageKind(st);
  $('uxStageUsage').innerHTML=uxUsageHtml(uxStageIndex);
 }else uxRenderPosts();
}
function uxRenderPosts(){const s=uxStages[uxStageIndex];$('uxStageTitle').innerHTML=safe(s.name+'　'+s.stage)+' '+stageKind(s);const list=uxPosts.filter(p=>p.stageIndex===uxStageIndex).sort((a,b)=>uxDate(b)-uxDate(a));$('uxPosts').innerHTML=list.length?list.map(p=>{const owner=profiles[p.uid]||{};const name=safe(owner.name||'ユーザー');return `<article class="ux-post"><button class="ux-poster" data-ux-user="${safe(p.uid)}">${uxAvatar(owner,p.uid)}<span><b>${name}</b><br><small>プロフィールを見る ›</small></span></button>${p.uid===user.uid?`<button class="secondary mini" data-ux-edit="${safe(p.id)}">✎ 編集</button> <button class="danger mini" data-ux-delete="${safe(p.id)}">削除</button>`:''}<p class="muted">クリア達成日：${safe(p.clearDate||'未入力')}</p><img class="ux-photo" src="${safe(uxImg(p.image))}" alt="クリア画像"><div class="ux-team">${(p.team||[]).map(j=>{const m=uxMons[j];return `<div>${m?`<img src="${m.img}" alt=""><span>${safe(m.name)}</span>`:'—'}</div>`}).join('')}</div><div class="ux-post-comment">${uxCommentHtml(p.comment||'')}</div></article>`}).join(''):'<p class="muted">まだクリア報告がありません。右下の＋から投稿できます。</p>'}
function uxRenderRanking(){
 const rate=uxRankingView==='rate';document.querySelectorAll('[data-ux-ranking-view]').forEach(b=>b.classList.toggle('active',b.dataset.uxRankingView===uxRankingView));
 const map=new Map();for(const p of uxPosts){if(!activeStage(p.stageIndex)||!p.uid)continue;const set=map.get(p.uid)||new Set();set.add(p.stageIndex);map.set(p.uid,set)}
 const rows=[...map].map(([uid,stages])=>({uid,count:stages.size,value:rate?uxRate(uid):stages.size})).sort((a,b)=>b.value-a.value||a.uid.localeCompare(b.uid));
 $('uxRankTitle').textContent=rate?'レートランキング':'クリア数ランキング';$('uxRankExplain').textContent=rate?'異なるステージの獲得pt上位10枠の合計（全期間）':'クリア報告のあるステージの種類数で順位を決定します（同じステージは1件）。';
 $('uxRankingList').innerHTML=rows.length?rows.map((r,i)=>{const owner=profiles[r.uid]||{},rank=competitionRank(rows,i,r=>r.value);return `<button class="ux-rank-person" data-ux-user="${safe(r.uid)}"><b class="ux-rank-num ${['','rank-gold','rank-silver','rank-bronze'][rank]||''}">${rank}位</b>${uxAvatar(owner,r.uid)}<span class="ux-rank-name">${safe(owner.name||'ユーザー')}</span><strong>${rate?r.value.toFixed(2)+'pt':r.count+' / '+uxStageOrder.length+' ステージ'}</strong></button>`}).join(''):'<p class="muted">まだクリア報告がありません。</p>';

}
function uxProgressHtml(uid,scope){
 const {cleared,byTier,total}=uxClearProgress(uid);
 const pct=total?100*cleared.size/total:0, length=2*Math.PI*63;
 return `<div class="ux-progress-top"><svg viewBox="0 0 150 150" role="img" aria-label="クリア達成率 ${pct.toFixed(1)}%"><defs><linearGradient id="uxProgressGradient-${scope}"><stop stop-color="var(--theme-accent,#57d5f5)"/><stop offset="1" stop-color="var(--theme-end,#2854d5)"/></linearGradient></defs><circle cx="75" cy="75" r="63" fill="none" stroke="#303c53" stroke-width="11"/>${pct?`<circle cx="75" cy="75" r="63" fill="none" stroke="url(#uxProgressGradient-${scope})" stroke-width="11" stroke-linecap="round" stroke-dasharray="${length*pct/100} ${length}" transform="rotate(-90 75 75)"/>`:''}<text x="75" y="49" font-size="12" text-anchor="middle" fill="#b2c1d8">クリア達成率</text><text x="75" y="80" font-size="28" font-weight="bold" text-anchor="middle" fill="#f2f5ff">${pct.toFixed(1)}%</text><text x="75" y="102" font-size="13" text-anchor="middle" fill="#b2c1d8">${cleared.size} / ${total}</text></svg><div class="ux-progress-rate"><span>NIレート</span><strong>${uxRate(uid).toFixed(2)}<small>pt</small></strong><span>ベスト枠 ${uxBest(uid).length} / 10</span></div></div><div class="ux-progress-grid">${STAGE_RANKS.filter(d=>!d.endsWith('+')||byTier.get(d).total>0).map(d=>{const {count,total,complete}=byTier.get(d);return `<button type="button" data-progress-tier="${d}" data-progress-uid="${safe(uid)}" data-difficulty="${d}" class="ux-progress-tier${complete?' complete':''}" aria-label="${d}ランク ${count} / ${total}${complete?' 制覇済み':''}"><span class="ux-difficulty" data-difficulty="${d}">${d}</span><b>${count} / ${total}</b><small class="ux-tier-conquest-status">${complete?'✓ 制覇':''}</small></button>`}).join('')}</div>`;
}
function uxRenderRates(){$('uxProgress').innerHTML=uxProgressHtml(user.uid,"stats");$('uxStatsBest').innerHTML=uxBest(user.uid).map(uxProfileStageRow).join('')||'<p class="muted">まだクリア報告がありません</p>';
 const counts=Object.fromEntries(uxStageOrder.map(i=>[i,uxPosts.filter(p=>p.stageIndex===i).length]));
 const max=Math.max(1,...Object.values(counts));
 const order=[...uxStageOrder].sort((a,b)=>counts[b]-counts[a]||a-b);
 $('uxRatesList').innerHTML=order.map(i=>{const st=uxStages[i];const n=counts[i];return `<button class="ux-rate-row" data-ux-stage="${i}"><img src="${safe(st.img)}" alt=""><span class="ux-rate-main"><span class="ux-rate-label"><b>${safe(st.name)}</b><small>${safe(st.stage)}</small></span><span class="ux-rate-track"><span class="ux-rate-fill" style="width:${100*n/max}%"></span></span></span><strong>${n}件</strong></button>`}).join('');
}
async function uxDeletePost(id){
 const post=uxPosts.find(p=>p.id===id);
 if(!post||!user||post.uid!==user.uid){notify('自分の投稿のみ削除できます');return}
 if(!confirm('このクリア報告を削除しますか？この操作は取り消せません。'))return;
 try{await deleteDoc(doc(db,'uxReports',id));notify('クリア報告を削除しました')}catch(e){notify('削除できません：'+errorText(e))}
}
function uxFormOpen(post=null){$('uxStageInput').value=uxStages[uxStageIndex]?stageChoiceLabel(uxStages[uxStageIndex]):'';show('uxStageChoices',false);$('uxStageInput').readOnly=!!post;uxEditing=post?.id||null;uxPhotoUrl=post?.image||'';uxTeam=post?.team?.map(j=>Number.isInteger(j)?j:null)||[null,null,null,null];$('uxPhoto').value='';$('uxDate').value=post?.clearDate||'';$('uxComment').value=post?.comment||'';$('uxFormTitle').textContent=post?'クリア報告を編集':'クリア報告を投稿';$('uxSubmit').textContent=post?'変更を保存':'投稿する';$('uxPhotoExisting').textContent=post?'登録済みの画像を使用します（変更可能）':'';$('uxTeamInputs').innerHTML=[0,1,2,3].map(i=>`<div class="ux-stage-row"><label>${i+1}枠目</label><input data-ux-team-input="${i}" placeholder="ポケモン名で検索" value="${safe(uxMons[uxTeam[i]]?.name||'')}" autocomplete="off"><div class="ux-suggest" id="uxSuggest${i}"></div></div>`).join('');uxGo('form')}
function uxSuggest(i){const input=document.querySelector(`[data-ux-team-input="${i}"]`);uxTeam[i]=null;const q=input.value.trim().toLowerCase();$('uxSuggest'+i).innerHTML=q?uxMons.map((m,j)=>({...m,j})).filter(m=>normalizeSearchText(m.name).includes(normalizeSearchText(q))).slice(0,15).map(m=>`<button data-ux-pick="${i}" data-ux-mon="${m.j}"><img src="${m.img}" alt="">${safe(m.name)}</button>`).join(''):''}
async function uxSubmit(){if(!user)return;if(!uxStages[uxStageIndex]||(!uxEditing&&!activeStage(uxStageIndex)))return notify('クリア対象のステージを選択してください');const f=$('uxPhoto').files[0];if(!f&&!uxPhotoUrl)return notify('クリアした瞬間の画像を選択してください');if(uxTeam.length!==4||uxTeam.some(j=>!Number.isInteger(j)))return notify('編成を4枠とも検索結果から選択してください');const btn=$('uxSubmit');busy(btn,true);try{const image=f?await uploadImage(f,`ux/${user.uid}/${Date.now()}.jpg`):uxPhotoUrl;const payload={uid:user.uid,stageIndex:uxStageIndex,image,clearDate:$('uxDate').value,team:[...uxTeam],comment:$('uxComment').value.trim()};if(uxEditing){const old=uxPosts.find(p=>p.id===uxEditing);if(!old||old.uid!==user.uid)throw Error('自分の投稿だけ編集できます');await updateDoc(doc(db,'uxReports',uxEditing),payload)}else await addDoc(collection(db,'uxReports'),{...payload,createdAt:serverTimestamp()});uxGo('stage');notify(uxEditing?'投稿を更新しました':'クリア報告を投稿しました')}catch(e){notify('保存できません：'+errorText(e))}finally{busy(btn,false)}}
function uxWire(){ $('uxUsageDetailClose').onclick=()=>$('uxUsageDetail').close();$('uxEnter').onclick=uxEnter;$('uxReturn').onclick=uxExit;$('uxSearch').oninput=uxRenderStages;$('uxStageSort').onchange=uxRenderStages;$('uxBack').onclick=()=>uxGo('home');$('uxFormBack').onclick=()=>uxGo(uxStages[uxStageIndex]?'stage':'home');$('uxAdd').onclick=()=>uxFormOpen();$('uxSubmit').onclick=uxSubmit;$('uxCard').onclick=()=>{$('showLoginCardBtn').click()};$('uxLogout').onclick=()=>signOut(auth);$('uxSettings').onclick=()=>uxGo('settings');document.querySelectorAll('[data-ux-page]').forEach(b=>b.onclick=()=>{if(b.dataset.uxPage==='profile'){uxProfileUid=user.uid;uxProfileView='ux'}uxGo(b.dataset.uxPage)});document.body.addEventListener('click',e=>{const usageStage=e.target.closest('[data-ux-usage-stage]');if(usageStage){$('uxUsageDetail').close();uxOpenStage(Number(usageStage.dataset.uxUsageStage));return}const usageMon=e.target.closest('[data-ux-usage-mon]');if(usageMon){uxShowUsageStages(Number(usageMon.dataset.uxUsageMon));return}const rv=e.target.closest('[data-ux-ranking-view]');if(rv){uxRankingView=rv.dataset.uxRankingView;uxRenderRanking();return}const sv=e.target.closest('[data-ux-stage-view]');if(sv){uxStageView=sv.dataset.uxStageView;uxRenderStage();return}if(e.target.closest('a.ux-youtube-link'))return;const stage=e.target.closest('[data-ux-stage]');if(stage){uxOpenStage(Number(stage.dataset.uxStage));return}const pick=e.target.closest('[data-ux-pick]');if(pick){const i=Number(pick.dataset.uxPick),j=Number(pick.dataset.uxMon);uxTeam[i]=j;document.querySelector(`[data-ux-team-input="${i}"]`).value=uxMons[j].name;$('uxSuggest'+i).innerHTML='';return}const del=e.target.closest('[data-ux-delete]');if(del){uxDeletePost(del.dataset.uxDelete);return}const edit=e.target.closest('[data-ux-edit]');if(edit){const post=uxPosts.find(p=>p.id===edit.dataset.uxEdit&&p.uid===user.uid);if(post)uxFormOpen(post);return}const person=e.target.closest('[data-ux-user]');if(person){openUserProfile(person.dataset.uxUser,'ux');return}const toggle=e.target.closest('[data-profile-view]');if(toggle){if(uxMode){uxProfileView=toggle.dataset.profileView;uxRenderProfile()}else{roadProfileView=toggle.dataset.profileView;document.querySelectorAll('#roadProfileToggle button').forEach(b=>b.classList.toggle('active',b.dataset.profileView===roadProfileView));renderProfile()}}});$('uxTeamInputs').addEventListener('input',e=>{if(e.target.matches('[data-ux-team-input]'))uxSuggest(Number(e.target.dataset.uxTeamInput))})}

function closePostMenu(){show('postMenu',false);show('postShade',false);$('globalPlus').textContent='＋';$('globalPlus').setAttribute('aria-expanded','false')}
function updateHeaderAvatar(){
 if(!user)return;
 const b=document.querySelector('#siteHeader [data-page=profile]');if(!b)return;
 const owner=profiles[user.uid]||{},svg=b.querySelector('svg');
 const prior=b.querySelector('.avatar-frame');if(prior)prior.remove();
 b.querySelector('img')?.remove();
 b.insertAdjacentHTML('beforeend',avatar(owner,user.uid));if(svg)svg.style.display='none';
}
function stageChoices(){const q=$('uxStageInput').value.trim().toLowerCase();$('uxStageChoices').innerHTML=sortStageIds(uxStageOrder,$('uxStageSort').value||'points').map(i=>({st:uxStages[i],i})).filter(({st})=>stageMatchesSearch(st,q)).map(({st,i})=>`<button type="button" data-stage-choice="${i}"><img src="${safe(st.img)}" alt="">${safe(st.name)} ${safe(st.stage)} ${stageKind(st)}</button>`).join('')||'<p>該当するステージがありません</p>';show('uxStageChoices')}
// Type matchup integration: no database access.
// Attack rows follow the user's supplied 18-type chart.
// The chart's triangle and X are intentionally merged into いまひとつ.
const matchupTypes=[
 ['normal','ノーマル','#767a83'],['fire','ほのお','#b8473c'],['water','みず','#28649f'],['electric','でんき','#967219'],
 ['grass','くさ','#477d37'],['ice','こおり','#217c92'],['fighting','かくとう','#a86432'],['poison','どく','#8e4b91'],
 ['ground','じめん','#926638'],['flying','ひこう','#536ca6'],['psychic','エスパー','#b54d76'],['bug','むし','#587e2d'],
 ['rock','いわ','#8b7048'],['ghost','ゴースト','#635097'],['dragon','ドラゴン','#4c57a5'],['dark','あく','#554d55'],
 ['steel','はがね','#647988'],['fairy','フェアリー','#a34c80']
];
const matchupChart={
 normal:{strong:[],weak:['rock','steel','ghost']},
 fire:{strong:['grass','ice','bug','steel'],weak:['fire','water','rock','dragon']},
 water:{strong:['fire','ground','rock'],weak:['water','grass','dragon']},
 electric:{strong:['water','flying'],weak:['electric','grass','dragon','ground']},
 grass:{strong:['water','ground','rock'],weak:['fire','grass','poison','flying','bug','dragon','steel']},
 ice:{strong:['grass','ground','flying','dragon'],weak:['fire','water','ice','steel']},
 fighting:{strong:['normal','ice','rock','dark','steel'],weak:['poison','flying','psychic','bug','fairy','ghost']},
 poison:{strong:['grass','fairy'],weak:['poison','ground','rock','ghost','steel']},
 ground:{strong:['fire','electric','poison','rock','steel'],weak:['grass','bug','flying']},
 flying:{strong:['grass','fighting','bug'],weak:['electric','rock','steel']},
 psychic:{strong:['fighting','poison'],weak:['psychic','steel','dark']},
 bug:{strong:['grass','psychic','dark'],weak:['fire','fighting','poison','flying','ghost','steel','fairy']},
 rock:{strong:['fire','ice','flying','bug'],weak:['fighting','ground','steel']},
 ghost:{strong:['psychic','ghost'],weak:['dark','normal']},
 dragon:{strong:['dragon'],weak:['steel','fairy']},
 dark:{strong:['psychic','ghost'],weak:['fighting','dark','fairy']},
 steel:{strong:['ice','rock','fairy'],weak:['fire','water','electric','steel']},
 fairy:{strong:['fighting','dragon','dark'],weak:['fire','poison','steel']}
};
const matchupById=new Map(matchupTypes.map(t=>[t[0],t]));
const matchupText={strong:'ばつぐん',weak:'いまひとつ',neutral:'等倍'};
function typeEffect(attack,defense){
 const row=matchupChart[attack];
 if(!row||!matchupById.has(defense))return null;
 return row.strong.includes(defense)?'strong':row.weak.includes(defense)?'weak':'neutral';
}
function typeBadge(id){
 const t=matchupById.get(id);
 return t?'<span class="type-badge" style="--type-color:'+t[2]+'">'+t[1]+'</span>':'';
}
function setupTypeMatchup(){
 const tool=document.getElementById('typeMatchupTool');
 if(!tool)return;
 const slots=Array.from({length:4},(_,i)=>document.getElementById('typeSlot'+i));
 const reset=document.getElementById('typeReset'),results=document.getElementById('typeResults'),
 status=document.getElementById('typeSelectionStatus'),head=document.getElementById('typeTableHead'),body=document.getElementById('typeTableBody');
 const options='<option value="">タイプを選択</option>'+matchupTypes.map(t=>'<option value="'+t[0]+'">'+t[1]+'</option>').join('');
 slots.forEach(s=>{s.innerHTML=options;s.value='';s.addEventListener('change',update)});
 reset.addEventListener('click',()=>{slots.forEach(s=>s.value='');update();slots[0].focus()});
 function update(){
  const chosen=slots.map(s=>matchupById.has(s.value)?s.value:'');
  slots.forEach((s,i)=>{
   const selected=matchupById.get(chosen[i]);
   s.style.setProperty('--type-color',selected?selected[2]:'var(--type-line)');
   s.classList.toggle('type-selected',!!selected);
  });
  const count=chosen.filter(Boolean).length;
  reset.disabled=count===0;
  const ready=count===4;
  status.textContent=ready?'4枠の相性を表示しています。':(count?count+' / 4枠 選択済み — 残り'+(4-count)+'枠を選択':'4枠を選択すると相性を表示します。');
  results.hidden=!ready;
  if(!ready){head.innerHTML='';body.innerHTML='';return}
  head.innerHTML='<tr><th scope="col" class="type-def-head">防御側<br>タイプ</th>'+chosen.map((id,i)=>'<th scope="col"><small>'+(i+1)+'枠目</small>'+typeBadge(id)+'</th>').join('')+'</tr>';
  body.innerHTML=matchupTypes.map(([defense])=>'<tr><th scope="row">'+typeBadge(defense)+'</th>'+chosen.map(attack=>{const effect=typeEffect(attack,defense);return '<td class="type-'+effect+'">'+matchupText[effect]+'</td>'}).join('')+'</tr>').join('');
 }
 update();
}

// End type matchup integration.
function wire(){
 bindGoal();
 setupTypeMatchup();
 $('globalUx').onclick=uxEnter;$('globalPlus').onclick=()=>{if(!$('postMenu').classList.contains('hidden'))return closePostMenu();show('postMenu');show('postShade');$('globalPlus').textContent='×';$('globalPlus').setAttribute('aria-expanded','true')};$('postShade').onclick=closePostMenu;$('postRoad').onclick=()=>go('composer');$('postUx').onclick=()=>{uxEnter();uxStageIndex=-1;uxFormOpen();};$('uxStageInput').onfocus=()=>{if(!uxEditing){$('uxStageInput').select();stageChoices()}};$('uxStageInput').oninput=()=>{uxStageIndex=-1;stageChoices()};$('uxStageChoices').onclick=e=>{const b=e.target.closest('[data-stage-choice]');if(!b)return;uxStageIndex=Number(b.dataset.stageChoice);$('uxStageInput').value=stageChoiceLabel(uxStages[uxStageIndex]);show('uxStageChoices',false)};document.addEventListener('keydown',e=>{if(e.key==='Escape')closePostMenu()});

 uxWire();
 setupRateCalculator();
 const pastOverlay=$('pastRankingOverlay');
 const closePast=()=>{pastOverlay.classList.add('hidden');document.body.style.overflow='';$('openPastRankings').focus()};
 $('openPastRankings').onclick=()=>{renderPastRankings();pastOverlay.classList.remove('hidden');document.body.style.overflow='hidden';$('closePastRankings').focus()};
 $('closePastRankings').onclick=closePast;
 pastOverlay.addEventListener('click',e=>{if(e.target===pastOverlay)closePast()});
 pastOverlay.addEventListener('change',e=>{if(e.target.id==='pastSeasonSelect')archiveMonth=e.target.value;if(e.target.id==='pastCategorySelect')archiveCategory=e.target.value;renderPastRankings()});
 pastOverlay.addEventListener('click',e=>{const b=e.target.closest('[data-archive-mode]');if(b){archiveMode=b.dataset.archiveMode;renderPastRankings()}});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!pastOverlay.classList.contains('hidden'))closePast()});
 const helpOverlay=$('rankingHelpOverlay');const closeHelp=()=>{helpOverlay.classList.add('hidden');document.body.style.overflow='';$('openRankingHelp').focus()};$('openRankingHelp').onclick=()=>{helpOverlay.classList.remove('hidden');document.body.style.overflow='hidden';$('rankingHelpDialog').scrollTop=0;$('closeRankingHelp').focus()};$('closeRankingHelp').onclick=closeHelp;helpOverlay.addEventListener('click',e=>{if(e.target===helpOverlay)closeHelp()});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!helpOverlay.classList.contains('hidden'))closeHelp()}); $('toCreate').onclick=()=>{show('createView');show('loginView',false);$('toCreate').classList.add('active');$('toLogin').classList.remove('active')};$('toLogin').onclick=()=>{show('createView',false);show('loginView');$('toLogin').classList.add('active');$('toCreate').classList.remove('active')};$('createBtn').onclick=createAccount;$('loginBtn').onclick=()=>login('', $('loginPassword').value);$('loginImage').onchange=e=>{if(e.target.files[0])loginFromImage(e.target.files[0])};$('finishCard').onclick=async()=>{cardInfo=null;creatingAccount=false;$('cardPassword').textContent='';show('cardSection',false);show('app');show('nav');try{await Promise.all([startSiteSettings(user.uid),load()]);startAnnouncements();profileUid=user.uid;go('home')}catch(e){notify('プロフィール読み込みに失敗：'+errorText(e))}};$('logout').onclick=()=>signOut(auth);$('showLoginCardBtn').onclick=()=>{$('cardVerifyPassword').value='';$('loginCardPreview').removeAttribute('src');show('loginCardPreview',false);show('loginCardHelp',false);$('loginCardDialog').showModal()};$('generateLoginCard').onclick=displayLoginCard;$('closeLoginCard').onclick=()=>$('loginCardDialog').close();$('profileSettingsBtn').onclick=()=>go('settings');$('adminModeBtn').onclick=()=>{if(!isAdmin||!user)return;adminMode=!adminMode;$('adminModeBtn').textContent=adminMode?'運営モード':'通常モード';$('adminModeBtn').classList.toggle('mode-on',adminMode);$('adminModeBtn').setAttribute('aria-pressed',String(adminMode));show('adminTab',adminMode);show('adminBadge',adminMode);if(!adminMode&&page==='admin'){if($('adminStageDialog').open)$('adminStageDialog').close();profileUid=user.uid;go('profile')}else render();notify(adminMode?'運営モードに切り替えました':'通常モードに切り替えました')};$('roadPostFab').onclick=()=>go('composer');$('roadComposerBack').onclick=()=>go('home');$('submitPost').onclick=submitPost;$('saveProfile').onclick=saveProfile;$('postImage').onchange=e=>{const f=e.target.files[0];if(!f){show('postPreview',false);return} $('postPreview').src=URL.createObjectURL(f);show('postPreview')};$('rankCategory').onchange=renderRanking;document.body.addEventListener('change',e=>{if(e.target.classList.contains('profile-sort')){profileSort=e.target.value;if(uxMode&&uxPage==='profile')uxRenderProfile();else renderProfile()}});document.querySelectorAll('[data-rank-scope]').forEach(b=>b.onclick=()=>{period=b.dataset.rankScope;renderRanking()});document.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{period=b.dataset.period;document.querySelectorAll('[data-period]').forEach(x=>x.classList.toggle('active',x===b));renderRanking()});document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{if(b.dataset.page==='feed'&&feedKind==='youtube')feedKind='road';if(b.dataset.page==='profile'){openUserProfile(user.uid,uxMode?'ux':page==='profile'?roadProfileView:'road');return}go(b.dataset.page)});document.body.addEventListener('click',e=>{const person=e.target.closest('.person');if(person){if(pastOverlay.contains(person))closePast();openUserProfile(person.dataset.uid,person.dataset.podiumView||'road')}const del=e.target.closest('.deletepost');if(del)deletePost(del.dataset.id);const photo=e.target.closest('.viewphoto');if(photo){$('largePhoto').src=photo.dataset.url;$('photoDialog').showModal()}});$('closePhoto').onclick=()=>$('photoDialog').close();$('closeLastMonth').onclick=()=>$('lastMonthDialog').close()}
function finishStartup(){clearTimeout(window.startupTimer);const el=$('startupLoading');if(el){el.classList.add('done');setTimeout(()=>el.remove(),220)}}
$('homeRefresh').onclick=()=>refreshCoreFromButton($('homeRefresh'),'データを更新しました！');
document.querySelectorAll('[data-notice-tab]').forEach(b=>b.onclick=()=>{noticeTab=b.dataset.noticeTab;const road=noticeTab==='road';show('notificationsList',road);show('updateNoticeList',!road);document.querySelectorAll('[data-notice-tab]').forEach(t=>{t.classList.toggle('active',t===b);t.setAttribute('aria-selected',String(t===b))});updateUnread()});
$('adminAccountSearch').oninput=renderAccounts;document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('.road-chat-bubble[data-ux-stage]')){e.preventDefault();uxOpenStage(Number(e.target.dataset.uxStage))}});wire();refreshLoginId();if(firebaseConfig.apiKey==='YOUR_API_KEY'){show('setup');finishStartup()}else{try{const app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);onAuthStateChanged(auth,async u=>{stopTournamentData();stopCoreData();stopAnnouncements();stopChat();stopSiteSettings();if($('logsDialog').open)$('logsDialog').close();user=u;goalLastRender='';profileUid=null;uxProfileUid=null;unreadLoaded=false;podiumUxReady=false;uxPosts=[];isAdmin=false;adminMode=false;show('adminTab',false);show('adminBadge',false);show('logout',false);$('adminModeBtn').textContent='通常モード';$('adminModeBtn').classList.remove('mode-on');$('adminModeBtn').setAttribute('aria-pressed','false');if(!u){podiumUxReady=false;uxPosts=[];closePostMenu();uxMode=false;document.body.classList.remove('ux-active');show('uxRoot',false);show('uxTopBar',false);show('uxNav',false);show('siteHeader',false);show('auth');show('app',false);show('nav',false);show('cardSection',false);finishStartup();return}if(cardInfo||creatingAccount){finishStartup();return;}try{const token=await u.getIdTokenResult(true);if(user?.uid!==u.uid)return;isAdmin=token.claims.admin===true}catch(err){console.warn(err)}if(user?.uid!==u.uid)return;show('adminTab',isAdmin&&adminMode);show('adminBadge',isAdmin&&adminMode);show('auth',false);show('app');show('nav');try{await Promise.all([startSiteSettings(u.uid),load()]);if(user?.uid!==u.uid)return;startAnnouncements();go(page);finishStartup();await showLastMonthOnce()}catch(e){if(user?.uid===u.uid){go('home');notify('データ読み込みに失敗：'+errorText(e))}}finally{finishStartup()}})}catch(e){show('setup');notify(errorText(e));finishStartup()}}


// Refresh the full historical feed using the same Firestore collections as the rest of the site.
async function refreshRoadFeed(){
 const btn=document.getElementById('refreshRoadFeedBtn');if(!btn||btn.disabled)return;
 btn.disabled=true;btn.textContent='更新中…';
 try{await load({retry:true});renderRoadFeed();notify('投稿一覧を更新しました！')}
 catch(e){notify('投稿一覧の更新に失敗しました：'+errorText(e))}
 finally{btn.disabled=false;btn.textContent='🔄 更新'}
}
document.getElementById('refreshRoadFeedBtn')?.addEventListener('click',refreshRoadFeed);

document.addEventListener('click',e=>{const b=e.target.closest('[data-season-result]');if(b)showSeasonResult(b.dataset.seasonResult);});

function renderUxFeed(){
 const rows=uxPosts.filter(p=>feedKind!=='youtube'||youtubeUrls(p.comment).length).sort((a,b)=>uxDate(b)-uxDate(a)||String(b.id).localeCompare(String(a.id)));
 $('roadFeedCount').textContent=`全${rows.length}件のNIクリア報告`;
 $('roadFeedList').innerHTML=rows.map(p=>{const owner=profiles[p.uid]||{},s=uxStages[p.stageIndex];return `<article class="road-chat-message"><button class="road-chat-avatar person" data-uid="${safe(p.uid)}" data-podium-view="ux">${avatar(owner,p.uid)}</button><div class="road-chat-content"><div class="road-chat-byline"><button class="road-chat-author person" data-uid="${safe(p.uid)}" data-podium-view="ux">${safe(owner.name||'ユーザー')}</button><time>${p.createdAt?.toDate?.()?dateStr(uxDate(p)):'投稿日時不明'}</time></div><div class="road-chat-bubble" ${s?`data-ux-stage="${p.stageIndex}" role="button" tabindex="0"`:""}><b>${safe(s?.name||'ステージ不明')} ${safe(s?.stage||'')}</b> ${s?stageKind(s):''}<div class="muted">クリア達成日：${safe(p.clearDate||'未入力')}</div>${uxImg(p.image)?`<img class="road-chat-image" loading="lazy" src="${safe(uxImg(p.image))}" alt="クリア画像">`:''}<div class="ux-team">${(p.team||[]).map(i=>{const m=uxMons[i];return m?`<div><img src="${safe(m.img)}" alt=""><span>${safe(m.name)}</span></div>`:''}).join('')}</div><div class="ux-post-comment">${uxCommentHtml(p.comment||'')}</div></div></div></article>`}).join('')||'<p class="muted">まだクリア報告がありません。</p>';
}
document.querySelectorAll('[data-feed-kind]').forEach(b=>b.addEventListener('click',async()=>{feedKind=b.dataset.feedKind;document.querySelectorAll('[data-feed-kind]').forEach(x=>x.classList.toggle('active',x===b));renderRoadFeed();}));

function youtubeUrls(value){return (String(value||'').match(/https?:\/\/[^\s<>"'、。]+/g)||[]).filter(v=>{try{const u=new URL(v);return ['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname)&&!u.username&&!u.password&&(u.hostname==='youtu.be'?u.pathname.length>1:/^\/(watch|shorts\/|live\/|embed\/)/.test(u.pathname))}catch{return false}})}
function uxCommentHtml(value){const str=String(value||'');let pos=0,out='';for(const url of youtubeUrls(str)){const i=str.indexOf(url,pos);if(i<0)continue;out+=safe(str.slice(pos,i))+`<a class="ux-youtube-link" href="${safe(url)}" target="_blank" rel="noopener noreferrer">${safe(url)}</a>`;pos=i+url.length}return out+safe(str.slice(pos))}
function openTier(d,uid=user.uid){const cleared=new Set(uxPosts.filter(p=>p.uid===uid).map(p=>p.stageIndex));const ids=sortStagesByPoints(uxStageOrder.filter(i=>uxStages[i].difficulty===d));$('tierTitle').textContent=d+'ランク';$('tierRows').innerHTML=[true,false].map(done=>{const rows=ids.filter(i=>cleared.has(i)===done);return `<h3>${done?'クリア済み':'未クリア'}（${rows.length}）</h3>${rows.map(uxStageButton).join('')||'<p class="muted">該当なし</p>'}`}).join('');$('tierDialog').showModal()}
$('tierClose').onclick=()=>$('tierDialog').close();
$('tierRows').addEventListener('click',e=>{if(e.target.closest('[data-ux-stage]'))$('tierDialog').close()});
document.addEventListener('click',e=>{const b=e.target.closest('[data-progress-tier]');if(b)openTier(b.dataset.progressTier,b.dataset.progressUid)});
$('youtubeHeader').onclick=()=>{feedKind='youtube';go('feed');document.querySelectorAll('[data-feed-kind]').forEach(b=>b.classList.toggle('active',b.dataset.feedKind==='youtube'))};

const CHAT_VISIBLE=false;
let chatStop=null,chatUid=null,chatRows=[],chatSeen=new Set(),chatReady=false;
function stopChat(){if(chatStop)chatStop();chatStop=null;chatUid=null;chatRows=[];chatReady=false;chatSeen=new Set();if($('chatDialog').open)$('chatDialog').close();$('chatInput').value='';$('chatList').replaceChildren();$('chatBadge').hidden=true;$('homeChatRows').innerHTML='<p class="muted">読み込み中…</p>';}
function chatKey(){return 'community-chat-seen:'+user.uid;}
function startChat(){if(!CHAT_VISIBLE||!user||!db||chatUid===user.uid)return;chatUid=user.uid;const uid=user.uid;chatStop=onSnapshot(query(collection(db,'communityChat'),orderBy('createdAt','desc'),limit(100)),snap=>{if(user?.uid!==uid)return;chatRows=snap.docs.map(d=>({id:d.id,...d.data()})).reverse();if(!chatReady){try{chatSeen=new Set(JSON.parse(localStorage.getItem(chatKey())||'null')||chatRows.map(x=>x.id))}catch{chatSeen=new Set(chatRows.map(x=>x.id))}chatReady=true;}renderChat();},()=>{if(user?.uid===uid){$('chatStatus').textContent='チャットを読み込めません。Firebaseルールを確認してください。';$('homeChatRows').textContent=$('chatStatus').textContent;}});}
function chatLinks(el,value){
 const source=String(value??''),re=/https?:\/\/[^\s<>"'「」『』、。！？]+/gi;let last=0;
 for(const m of source.matchAll(re)){
  el.append(document.createTextNode(source.slice(last,m.index)));
  let url=m[0].replace(/[.,!?;:）】]+$/,'');
  while(url.endsWith(')')&&(url.match(/\)/g)||[]).length>(url.match(/\(/g)||[]).length)url=url.slice(0,-1);
  const href=httpUrl(url);
  if(href){const a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=url;el.append(a,document.createTextNode(m[0].slice(url.length)))}else el.append(document.createTextNode(m[0]));
  last=m.index+m[0].length;
 }
 el.append(document.createTextNode(source.slice(last)));
}
function renderChat(){if(!user)return;const open=$('chatDialog').open;if(open){chatSeen=new Set(chatRows.map(x=>x.id));}try{localStorage.setItem(chatKey(),JSON.stringify([...chatSeen].filter(id=>chatRows.some(x=>x.id===id))))}catch{}const n=chatRows.filter(x=>x.uid!==user.uid&&!chatSeen.has(x.id)).length;$('chatBadge').hidden=!n;$('chatBadge').textContent=n;renderChatPreview();if(!open)return;const list=$('chatList');const bottom=list.scrollHeight-list.scrollTop-list.clientHeight<80;list.replaceChildren();$('chatStatus').textContent=chatRows.length?'':'まだメッセージはありません';for(const m of chatRows){const mine=m.uid===user.uid,p=profiles[m.uid]||{};const row=document.createElement('article');row.className='community-message'+(mine?' mine':'');row.innerHTML=`<button type="button" class="community-avatar person" data-uid="${safe(m.uid)}" aria-label="プロフィールを見る">${avatar(p,m.uid)}</button><div class="community-body"><div class="community-byline">${safe(p.name||'ユーザー')} <small>${safe(dateStr(dateOf(m)))}</small></div><div class="community-bubble"></div><div class="community-actions"></div></div>`;chatLinks(row.querySelector('.community-bubble'),String(m.text||''));const actions=row.querySelector('.community-actions');const action=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;actions.append(b)};if(isAdmin&&adminMode)action('通報確認',async()=>{try{const reports=await getDocs(collection(db,'communityChat',m.id,'reports'));notify('通報件数：'+reports.size+'件')}catch(e){notify('通報を確認できません')}});if(mine||(isAdmin&&adminMode))action('削除',async()=>{if(confirm('メッセージを削除しますか？'))try{await deleteDoc(doc(db,'communityChat',m.id))}catch(e){notify('削除できません')}});if(!mine)action('通報',async()=>{if(confirm('このメッセージを運営に通報しますか？'))try{await setDoc(doc(db,'communityChat',m.id,'reports',user.uid),{createdAt:serverTimestamp()});notify('通報しました')}catch(e){notify('通報できません')}});list.append(row);}if(bottom)list.scrollTop=list.scrollHeight;}
$('homeChat').hidden=!CHAT_VISIBLE;
$('openChat').hidden=!CHAT_VISIBLE;
$('openChat').onclick=()=>{if(!user)return;startChat();$('chatDialog').showModal();renderChat();$('chatList').scrollTop=$('chatList').scrollHeight;};$('closeChat').onclick=()=>$('chatDialog').close();$('chatForm').onsubmit=async e=>{e.preventDefault();if(!user)return;const input=$('chatInput'),text=input.value.trim(),b=$('chatSend');if(!text||text.length>1000||b.disabled)return;b.disabled=true;try{await addDoc(collection(db,'communityChat'),{uid:user.uid,text,createdAt:serverTimestamp()});input.value='';}catch(err){$('chatStatus').textContent='送信できません。Firebaseルールを確認してください。'}finally{b.disabled=false;}};
document.querySelectorAll('[data-podium-tab]').forEach(b=>b.onclick=()=>{podiumTab=b.dataset.podiumTab;renderPodiums()});


function homeLogEvents(){
 const {gains,monthlyEvents}=roadHistoricalFeed();
 const rows=posts.map(p=>({kind:'road',uid:p.uid,time:dateOf(p).getTime(),message:`が${p.category==='その他'?'その他編成':categoryLabel(p.category)}で残り手数${p.moves}手で完走しました`,pt:gains.get(p.id)??0}));
 for(const e of monthlyEvents){const season=seasonForMonth(monthKey(dateOf(e.post)));if(season)rows.push({kind:'road',uid:e.uid,time:e.time,message:`が${season}完走${e.count}回達成しました`,milestone:true});}
 const totals=new Map();for(const i of uxStageOrder){const stage=uxStages[i];totals.set(stage.difficulty,(totals.get(stage.difficulty)||0)+1);}
 const seen=new Map(), bestSeen=new Map();
 for(const p of [...uxPosts].sort((a,b)=>uxDate(a)-uxDate(b)||String(a.id).localeCompare(String(b.id)))){
  const stage=uxStages[p.stageIndex];if(!stage)continue;
  const time=uxDate(p).getTime();const bestSet=bestSeen.get(p.uid)||new Set();const before=uxBase(bestSet);bestSet.add(p.stageIndex);bestSeen.set(p.uid,bestSet);const gain=uxBase(bestSet)-before;rows.push({kind:'ux',uid:p.uid,time,message:`が${stage.name}をクリアしました`,pt:gain});
  if(!activeStage(p.stageIndex))continue;
  const key=JSON.stringify([p.uid,stage.difficulty]);if(!seen.has(key))seen.set(key,new Set());const set=seen.get(key);if(!set.has(p.stageIndex)){set.add(p.stageIndex);if(set.size===totals.get(stage.difficulty))rows.push({kind:'ux',uid:p.uid,time,message:`が${stage.difficulty}ランクを制覇しました`,milestone:true});}
 }
 return rows.sort((a,b)=>b.time-a.time||Number(!!b.milestone)-Number(!!a.milestone));
}
function homeLogTime(t){if(!t)return '日時不明';const m=Math.max(0,Math.floor((Date.now()-t)/60000));return m<1?'たった今':m<60?m+'分前':m<1440?Math.floor(m/60)+'時間前':dateStr(new Date(t));}
function homeLogHtml(e){const p=profiles[e.uid]||{},road=e.kind==='road';return `<article class="home-log-row"><div class="home-log-meta"><span style="color:${road?'#80c8f7':'#b8a0ed'}">${road?'ポケロードランキング':'NIクリア報告場'}</span><time>${safe(homeLogTime(e.time))}</time></div><div class="home-log-body"><button type="button" class="person" data-uid="${safe(e.uid)}" data-podium-view="${e.kind}">${avatar(p,e.uid)}<span class="home-log-copy"><b>${safe(p.name||'ユーザー')}</b>${safe(e.message)}</span></button>${e.pt===undefined?'':`<span class="home-log-pt${!road&&Number(e.pt)===0?' zero':''}">+${safe(Number(e.pt).toLocaleString('ja-JP',{minimumFractionDigits:road?0:2,maximumFractionDigits:2}))}pt</span>`}</div></article>`;}
function renderHomeLogs(){const rows=homeLogEvents();const empty='<p class="muted">まだログがありません。</p>';$('homeLogRows').innerHTML=rows.slice(0,3).map(homeLogHtml).join('')||empty;if($('logsDialog').open)$('allLogRows').innerHTML=rows.map(homeLogHtml).join('')||empty;}
$('openLogs').onclick=()=>{$('logsDialog').showModal();renderHomeLogs();$('logsDialog').scrollTop=0;};
$('closeLogs').onclick=()=>$('logsDialog').close();
$('logsDialog').addEventListener('click',e=>{if(e.target.closest('.person'))$('logsDialog').close();});

function stopAnnouncements(){if(announcementStop)announcementStop();announcementStop=null;announcementRows=[];announcementReady=false;announcementRetryAt=0;document.querySelectorAll('[data-announcement]').forEach(e=>e.remove());$('announcementStatus').textContent='';if($('announcementDialog').open)$('announcementDialog').close();}
function startAnnouncements(){if(!user||!db||announcementStop||Date.now()<announcementRetryAt)return;const uid=user.uid;announcementStop=onSnapshot(collection(db,'announcements'),snap=>{if(user?.uid!==uid)return;announcementRows=snap.docs.map(d=>({id:d.id,...d.data()}));announcementReady=true;$('announcementStatus').textContent='';renderAnnouncements();updateUnread();},err=>{if(user?.uid===uid){announcementStop=null;announcementRetryAt=Date.now()+CORE_RETRY_DELAY;$('announcementStatus').textContent='アナウンスの読み込みに失敗しました。';console.warn(err);}});}
function renderAnnouncements(){show('announcementOpen',!!(isAdmin&&adminMode));const list=$('updateNoticeList');list.querySelectorAll('[data-announcement]').forEach(e=>e.remove());for(const a of announcementRows){const el=document.createElement('article');el.dataset.announcement=a.id;el.dataset.updateId='announcement:'+a.id;el.dataset.sort=String(a.createdAt?.toMillis?.()||0);const date=document.createElement('small');date.className='muted';date.textContent=(a.createdAt?.toDate?.()||new Date()).toLocaleString('ja-JP')+'　運営アナウンス';const title=document.createElement('h3');title.textContent=a.title;const body=document.createElement('p');body.className='announcement-copy';chatLinks(body,String(a.text||''));el.append(date,title,body);if(imageUrl(a.image)){const img=document.createElement('img');img.src=a.image;img.alt='アナウンス添付画像';img.loading='lazy';img.className='announcement-image';el.append(img);}if(isAdmin&&adminMode){const b=document.createElement('button');b.type='button';b.className='announcement-delete';b.textContent='削除';b.onclick=async()=>{if(!isAdmin||!adminMode||!confirm('このアナウンスを削除しますか？'))return;try{await deleteDoc(doc(db,'announcements',a.id));notify('アナウンスを削除しました')}catch(e){notify('削除に失敗：'+errorText(e))}};el.append(b)}list.append(el)}const rows=[...list.querySelectorAll('article[data-update-id]')];for(const e of rows){if(!e.dataset.sort){const m=e.dataset.updateId.match(/^(\d{4})(\d{2})(\d{2})/);e.dataset.sort=String(m?new Date(m[1]+'-'+m[2]+'-'+m[3]+'T00:00:00+09:00').getTime():0)}}rows.sort((a,b)=>Number(b.dataset.sort)-Number(a.dataset.sort));rows.forEach(e=>list.append(e));}
$('announcementOpen').onclick=()=>{if(isAdmin&&adminMode)$('announcementDialog').showModal()};
$('announcementClose').onclick=()=>$('announcementDialog').close();
$('announcementForm').onsubmit=async e=>{e.preventDefault();if(!user||!isAdmin||!adminMode)return;const title=$('announcementTitle').value.trim(),text=$('announcementText').value.trim();if(!title||!text)return;const b=$('announcementSend');b.disabled=true;try{const f=$('announcementImage').files[0];const image=f?await uploadImage(f,'announcements/'+Date.now(),{original:true}):'';await addDoc(collection(db,'announcements'),{title,text,...(image?{image}:{}),createdAt:serverTimestamp()});$('announcementForm').reset();clearAnnouncementPreview();$('announcementDialog').close();notify('アナウンスを送信しました')}catch(e){notify('送信に失敗：'+errorText(e))}finally{b.disabled=false}};

// Road statistics: calculate from this account's existing completion records.
let roadView='ranking';
const chartOffsets={day:0,week:0,month:0};
const chartDefinitions=[['day','日ごとの完走回数',14],['week','週ごとの完走回数',12],['month','月ごとの完走回数',12]];
function chartPeriodStart(date,kind){
 const d=new Date(date.getFullYear(),date.getMonth(),date.getDate());
 if(kind==='month')d.setDate(1);
 if(kind==='week')d.setDate(d.getDate()-(d.getDay()+6)%7);
 return d;
}
function shiftChartDate(date,kind,n){
 const d=new Date(date);
 if(kind==='month')d.setMonth(d.getMonth()+n);else d.setDate(d.getDate()+n*(kind==='week'?7:1));
 return d;
}
function chartKey(d,kind){return kind==='month'?monthKey(d):monthKey(d)+'-'+String(d.getDate()).padStart(2,'0')}
const shortChartDate=(d,kind)=>kind==='month'?(d.getMonth()+1)+'月': (d.getMonth()+1)+'/'+d.getDate();
function roadChartData(mine,kind,count,offset,now=new Date()){
 const current=chartPeriodStart(now,kind),last=shiftChartDate(current,kind,-offset*count);
 const points=Array.from({length:count},(_,i)=>shiftChartDate(last,kind,i-count+1));
 const tallies=new Map();
 for(const p of mine){const d=dateOf(p);if(!d.getTime())continue;const k=chartKey(chartPeriodStart(d,kind),kind);tallies.set(k,(tallies.get(k)||0)+1)}
 return points.map(d=>({date:d,count:tallies.get(chartKey(d,kind))||0}));
}
function roadFinishChart(mine,kind,title,count){
 const offset=chartOffsets[kind],values=roadChartData(mine,kind,count,offset);
 const max=Math.max(4,...values.map(p=>p.count)),step=Math.ceil(max/4),ceiling=step*4;
 const w=560,h=190,left=36,right=16,top=16,bottom=42,plotW=w-left-right,plotH=h-top-bottom;
 const x=i=>left+plotW*i/(count-1),y=v=>top+plotH*(1-v/ceiling);
 const grid=Array.from({length:5},(_,i)=>{const v=i*step;return '<line x1="'+left+'" y1="'+y(v)+'" x2="'+(w-right)+'" y2="'+y(v)+'" stroke="#344159" stroke-width="1"/><text x="'+(left-7)+'" y="'+(y(v)+4)+'" text-anchor="end" fill="#aab7ce" font-size="12">'+v+'</text>'}).join('');
 const labelEvery=kind==='day'?3:kind==='week'?3:2;
 const poly=values.map((v,i)=>x(i)+','+y(v.count)).join(' ');
 const dots=values.map((v,i)=>'<circle cx="'+x(i)+'" cy="'+y(v.count)+'" r="3.7" fill="var(--theme-accent,#57d5f5)"><title>'+safe(chartKey(v.date,kind)+'：'+v.count+'回')+'</title></circle>'+((i===0||i===count-1||i%labelEvery===0)?'<text x="'+x(i)+'" y="'+(h-17)+'" text-anchor="middle" fill="#aab7ce" font-size="11">'+shortChartDate(v.date,kind)+'</text>':'')).join('');
 const first=values[0].date,last=values.at(-1).date;
 const oldest=mine.filter(p=>dateOf(p).getTime()>0).reduce((d,p)=>dateOf(p)<d?dateOf(p):d,new Date());
 const backDisabled=chartPeriodStart(oldest,kind)>=first;
 return '<section class="panel"><div class="road-chart-heading"><h2>'+title+'</h2><div class="road-chart-controls"><button type="button" data-chart-kind="'+kind+'" data-chart-dir="older" aria-label="前の期間" '+(backDisabled?'disabled':'')+'>‹</button><button type="button" data-chart-kind="'+kind+'" data-chart-dir="newer" aria-label="次の期間" '+(!offset?'disabled':'')+'>›</button></div></div><div class="road-chart-range">'+safe(chartKey(first,kind))+' ～ '+safe(chartKey(last,kind))+(kind==='week'?'（月曜始まり）':'')+'</div><svg class="road-chart-svg" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+title+'">'+grid+'<polyline points="'+poly+'" fill="none" stroke="var(--theme-accent,#57d5f5)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'+dots+'</svg><div class="road-chart-total">表示期間の合計：'+values.reduce((a,v)=>a+v.count,0).toLocaleString('ja-JP')+'回</div></section>';
}
function renderRoadStats(){
 if(!user)return;
 const mine=posts.filter(p=>p.uid===user.uid);
 $('roadFinishCharts').innerHTML=chartDefinitions.map(([kind,title,count])=>roadFinishChart(mine,kind,title,count)).join('');
 const colors=['#56b5f4','#62d3a1','#ffb25d'];
 let start=0;const rows=categories.map((category,i)=>{const items=mine.filter(p=>p.category===category),pct=mine.length?items.length/mine.length*100:0;const from=start;start+=pct;return {category,color:colors[i],count:items.length,best:items.length?Math.max(...items.map(p=>p.moves)):null,from,to:start}});
 const gradient=mine.length?'conic-gradient('+rows.filter(r=>r.count).map(r=>r.color+' '+r.from+'% '+r.to+'%').join(',')+')':'#344159';
 $('roadCategoryChart').innerHTML='<div class="road-category-flex"><div class="road-donut" style="background:'+gradient+'" role="img" aria-label="編成別完走回数"><div><b>'+mine.length.toLocaleString('ja-JP')+'</b><small>完走回数</small></div></div><div class="road-category-legend">'+rows.map(r=>'<div class="road-category-row"><span class="road-category-dot" style="background:'+r.color+'"></span><b>'+safe(r.category==='その他'?'その他編成':categoryLabel(r.category))+'</b><strong>'+r.count.toLocaleString('ja-JP')+'回</strong><small>最高手数：'+(r.best===null?'—':r.best+'手')+'</small></div>').join('')+'</div></div>';
 renderRewards();
}
function renderRoadView(){
 show('roadRankingContent',roadView==='ranking');show('roadStatsContent',roadView==='stats');show('roadTournamentContent',roadView==='tournament');
 document.querySelectorAll('[data-road-view]').forEach(b=>{const active=b.dataset.roadView===roadView;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});
 if(roadView==='ranking')renderRanking();else if(roadView==='tournament')renderTournamentPage();else renderRoadStats();
}
document.querySelectorAll('[data-road-view]').forEach(b=>b.onclick=()=>{roadView=b.dataset.roadView;if(roadView==='tournament')tourHistoryId=null;renderRoadView()});
$('roadFinishCharts').addEventListener('click',e=>{const b=e.target.closest('[data-chart-kind]');if(!b||b.disabled)return;const kind=b.dataset.chartKind;chartOffsets[kind]=Math.max(0,chartOffsets[kind]+(b.dataset.chartDir==='older'?1:-1));renderRoadStats()});
$('rewardMonth').onchange=renderRewards;

function renderChatPreview(){
 if(!user||!chatReady)return;
 $('homeChatRows').innerHTML=chatRows.slice(-3).reverse().map(m=>{
 const p=profiles[m.uid]||{};
 return '<article class="home-log-row"><div class="home-log-meta"><span style="color:#80c8f7">チャット</span><time>'+safe(homeLogTime(dateOf(m).getTime()))+'</time></div><div class="home-log-body"><button class="person" data-uid="'+safe(m.uid)+'" type="button" aria-label="プロフィール">'+avatar(p,m.uid)+'</button><span class="home-log-copy"><b>'+safe(p.name||'ユーザー')+'</b><span class="home-chat-text" data-chat-preview-id="'+safe(m.id)+'"></span></span></div></article>';
 }).join('')||'<p class="muted">まだメッセージはありません。</p>';
 for(const el of $('homeChatRows').querySelectorAll('[data-chat-preview-id]')){const m=chatRows.find(x=>x.id===el.dataset.chatPreviewId);if(m)chatLinks(el,String(m.text||''))}
}
let announcementPreviewUrl='';
function clearAnnouncementPreview(){if(announcementPreviewUrl)URL.revokeObjectURL(announcementPreviewUrl);announcementPreviewUrl='';$('announcementPreview').removeAttribute('src');show('announcementPreview',false)}
$('announcementImage').onchange=()=>{clearAnnouncementPreview();const f=$('announcementImage').files[0];if(f){announcementPreviewUrl=URL.createObjectURL(f);$('announcementPreview').src=announcementPreviewUrl;show('announcementPreview')}};

// Site-wide configuration. Built-in stage indices never change. A removed stage is archived,
// not erased, so old reports always retain the same stage identity.
const SETTINGS_COLLECTION='siteSettings', CATALOG_ID='uxCatalog', LINKS_ID='links';
const MAX_STAGE_ID=9999;
const defaultLinks=Object.fromEntries([['community','communityLinks'],['tools','toolLinks']].map(([group,id])=>[group,[...$(id).querySelectorAll('a')].map((a,i)=>({id:'base-'+group+'-'+i,name:a.textContent.trim(),url:a.getAttribute('href')}))]));
let siteCatalog={overrides:{},nextIndex:baseUxStages.length},siteLinks=defaultLinks,settingsStop=[],settingsReady={catalog:false,links:false},settingsRetryAt=0;
let adminSection='accounts',stageEditorId=null,stagePreviewUrl='';
function httpUrl(value){try{const u=new URL(String(value||''));return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}}
function validStageImage(value){return typeof value==='string'&&(/^https:\/\//.test(value)||/^data:image\/(png|jpeg|webp);base64,/.test(value))?value:''}
function normalizeCatalog(raw={}){
 const overrides=raw.overrides&&typeof raw.overrides==='object'&&!Array.isArray(raw.overrides)?raw.overrides:{};
 const stages=baseUxStages.map(x=>({...x}));let nextIndex=baseUxStages.length;
 for(const [key,patch] of Object.entries(overrides)){
  const i=Number(key);if(!Number.isInteger(i)||i<0||i>MAX_STAGE_ID||String(i)!==key||!patch||typeof patch!=='object')continue;
  const prev=stages[i]||{},st={...prev,...patch};
  if(!STAGE_RANKS.includes(st.difficulty)||typeof st.name!=='string'||typeof st.stage!=='string'||!Number.isFinite(st.points)||st.points<0||st.points>100||!validStageImage(st.img))continue;
  stages[i]={name:st.name,stage:st.stage,img:st.img,difficulty:st.difficulty,points:st.points,kind:st.kind==='NIS'?'NIS':'NI',deleted:st.deleted===true};
  nextIndex=Math.max(nextIndex,i+1);
 }
 if(Number.isInteger(raw.nextIndex)&&raw.nextIndex>=nextIndex&&raw.nextIndex<=MAX_STAGE_ID+1)nextIndex=raw.nextIndex;
 const originalOrder=new Map(baseStageOrder.map((id,pos)=>[id,pos]));
 const activeIds=Object.keys(stages).map(Number).filter(i=>stages[i]&&!stages[i].deleted).sort((a,b)=>STAGE_RANKS.indexOf(stages[a].difficulty)-STAGE_RANKS.indexOf(stages[b].difficulty)||(originalOrder.get(a)??(baseUxStages.length+a))-(originalOrder.get(b)??(baseUxStages.length+b)));
 return {overrides,nextIndex,stages,activeIds};
}
function applyCatalog(raw={}){
 const n=normalizeCatalog(raw);siteCatalog={overrides:n.overrides,nextIndex:n.nextIndex};uxStages=n.stages;uxStageOrder=n.activeIds;
}
function normalizeLinks(raw){if(!raw)return defaultLinks;const result={};for(const group of ['community','tools'])result[group]=Array.isArray(raw[group])?raw[group].filter(x=>x&&typeof x.id==='string'&&typeof x.name==='string'&&httpUrl(x.url)).map(x=>({id:x.id,name:x.name,url:httpUrl(x.url)})):defaultLinks[group];return result}
function renderSiteLinks(){
 for(const [group,id] of [['community','communityLinks'],['tools','toolLinks']]){
  const target=$(id).querySelector('.related-links');target.replaceChildren();
  for(const item of siteLinks[group]){const a=document.createElement('a');a.textContent=item.name;a.href=httpUrl(item.url);a.target='_blank';a.rel='noopener noreferrer';target.append(a)}
  if(!siteLinks[group].length){const empty=document.createElement('p');empty.className='muted';empty.textContent='登録されているリンクはありません';target.append(empty)}
 }
}
function stageRankPoints(rank){const pts=uxStageOrder.filter(i=>uxStages[i].difficulty===rank).map(i=>uxStages[i].points);if(!pts.length)return '';const min=Math.min(...pts),max=Math.max(...pts);return min===max?min+'pt':min+'〜'+max+'pt'}
function stopSiteSettings(){
 for(const stop of settingsStop)stop();settingsStop=[];settingsReady={catalog:false,links:false};settingsRetryAt=0;
 applyCatalog();siteLinks=defaultLinks;renderSiteLinks();adminSection='accounts';
 if($('adminStageDialog').open)$('adminStageDialog').close();
 clearStagePreview();clearAnnouncementPreview();
 chartOffsets.day=chartOffsets.week=chartOffsets.month=0;roadView='ranking';$('rewardMonth').value='all';
}
async function startSiteSettings(uid){
 if(settingsStop.length)return;
 const sources=[['catalog',CATALOG_ID],['links',LINKS_ID]];
 const apply=(kind,snapshot)=>{if(user?.uid!==uid)return;if(kind==='catalog')applyCatalog(snapshot.exists()?snapshot.data():{});else{siteLinks=normalizeLinks(snapshot.exists()?snapshot.data():null);renderSiteLinks()}settingsReady[kind]=true};
 await Promise.all(sources.map(([kind,id])=>new Promise(resolve=>{
  let settled=false;const timer=setTimeout(finish,10000);
  function finish(){if(settled)return;settled=true;clearTimeout(timer);resolve()}
  const stop=onSnapshot(doc(db,SETTINGS_COLLECTION,id),{includeMetadataChanges:true},snapshot=>{
   if(user?.uid!==uid){finish();return}
   if(snapshot.metadata?.fromCache||snapshot.metadata?.hasPendingWrites)return;
   apply(kind,snapshot);finish();
   if(kind==='catalog'&&uxMode){
    if(!['form','settings'].includes(uxPage))uxRender();
    if(uxPage==='form'&&!uxEditing&&uxStageIndex>=0&&!activeStage(uxStageIndex)){$('uxStageInput').value='';uxStageIndex=-1;show('uxStageChoices',false)}
   }else if(page!=='settings')render();
   if(page==='admin'&&!uxMode)renderAdminSections();
  },err=>{if(user?.uid===uid){console.warn('Settings listener failed',err);settingsReady[kind]=false;settingsRetryAt=Date.now()+CORE_RETRY_DELAY;renderAdminSections()}finish()});
  settingsStop.push(()=>{stop();finish()});
 })));
}
async function recoverAuxiliaryData(){
 if(!user)return;
 startTournamentData(true);
 if(settingsRetryAt&&Date.now()>=settingsRetryAt&&(!settingsReady.catalog||!settingsReady.links)){
  for(const stop of settingsStop)stop();settingsStop=[];settingsRetryAt=0;
  await startSiteSettings(user.uid);
 }
 startAnnouncements();
}
function canManage(kind){if(!user||!isAdmin||!adminMode){notify('運営モードで操作してください');return false}if(!settingsReady[kind]){notify('設定を読み込めません。Firestoreルールを確認してから更新してください');return false}return true}
function renderAdminSections(){
 if(!isAdmin||!adminMode)return;
 for(const key of ['accounts','links','stages'])show('admin'+key[0].toUpperCase()+key.slice(1)+'Section',adminSection===key);
 document.querySelectorAll('[data-admin-section]').forEach(b=>b.classList.toggle('active',b.dataset.adminSection===adminSection));
 $('adminConfigStatus').textContent=adminSection==='links'&&!settingsReady.links||adminSection==='stages'&&!settingsReady.catalog?'設定を読み込めません。Firestoreルールを確認してください。':'';
 if(adminSection==='links')renderAdminLinks();
 if(adminSection==='stages')renderAdminStages();
}
document.querySelectorAll('[data-admin-section]').forEach(b=>b.onclick=()=>{adminSection=b.dataset.adminSection;renderAdminSections()});
$('adminAnnouncement').onclick=()=>{if(isAdmin&&adminMode)$('announcementDialog').showModal()};
function renderAdminLinks(){
 $('adminLinkRows').innerHTML=[['community','コミュニティ'],['tools','リンク集']].map(([group,label])=>'<h3>'+label+'</h3>'+ (siteLinks[group].map(x=>'<div class="admin-config-row"><div><b>'+safe(x.name)+'</b><small>'+safe(x.url)+'</small></div><button class="danger" type="button" data-remove-link="'+safe(x.id)+'" data-link-group="'+group+'">削除</button></div>').join('')||'<p class="muted">登録なし</p>')).join('');
}
async function updateLinks(mutator){
 const ref=doc(db,SETTINGS_COLLECTION,LINKS_ID);
 await runTransaction(db,async tx=>{const snap=await tx.get(ref);const links=normalizeLinks(snap.exists()?snap.data():null);const updated=mutator({community:[...links.community],tools:[...links.tools]});tx.set(ref,updated)});
}
$('adminLinkForm').onsubmit=async e=>{
 e.preventDefault();if(!canManage('links'))return;
 const group=$('adminLinkGroup').value,name=$('adminLinkName').value.trim(),url=httpUrl($('adminLinkUrl').value.trim()),btn=e.submitter;
 if(!name||!url||!['community','tools'].includes(group)||url.length>1000)return notify('表示名と有効なURLを入力してください');
 if(btn.disabled)return;busy(btn,true);
 try{const id=crypto.randomUUID();await updateLinks(links=>{if(links[group].length>=100)throw Error('登録上限は100件です');links[group].push({id,name,url});return links});$('adminLinkForm').reset();notify('リンクを追加しました')}
 catch(err){notify('保存に失敗：'+errorText(err))}finally{busy(btn,false)}
};
$('adminLinkRows').onclick=async e=>{
 const b=e.target.closest('[data-remove-link]');if(!b||b.disabled||!canManage('links')||!confirm('このリンクを削除しますか？'))return;
 const {linkGroup,removeLink}=b.dataset;if(!['community','tools'].includes(linkGroup))return;
 busy(b,true);try{await updateLinks(links=>{links[linkGroup]=links[linkGroup].filter(x=>x.id!==removeLink);return links});notify('リンクを削除しました')}catch(err){notify('削除に失敗：'+errorText(err))}finally{busy(b,false)}
};
function renderAdminStages(){
 const q=$('adminStageSearch').value.trim().toLowerCase();
 const archived=Object.keys(uxStages).map(Number).filter(i=>uxStages[i]?.deleted);
 const mode=$('adminStageSort').value||'points';
 const ids=[...sortStageIds(uxStageOrder,mode),...sortStageIds(archived,mode)].filter(i=>stageMatchesSearch(uxStages[i],q));
 $('adminStageRows').innerHTML=ids.map(i=>{const st=uxStages[i];return '<div class="admin-config-row '+(st.deleted?'archived':'')+'">'+uxDifficulty(st)+'<img src="'+safe(st.img)+'" alt=""><div><b>'+safe(st.name)+'</b> '+stageKind(st)+'<small>'+safe(st.stage)+' ・ '+st.points+'pt'+'</small></div><button type="button" data-edit-stage="'+i+'">編集</button><button type="button" class="'+(st.deleted?'secondary':'danger')+'" data-toggle-stage="'+i+'">'+(st.deleted?'復元':'削除')+'</button></div>'}).join('')||'<p class="muted">該当するステージはありません</p>';
}
$('adminStageSearch').oninput=renderAdminStages;$('adminStageSort').onchange=renderAdminStages;
function clearStagePreview(){if(stagePreviewUrl)URL.revokeObjectURL(stagePreviewUrl);stagePreviewUrl='';$('adminStagePreview').removeAttribute('src');show('adminStagePreview',false)}
function openStageEditor(i=null){
 if(!canManage('catalog'))return;
 const st=i===null?null:uxStages[i];if(i!==null&&!st)return;
 stageEditorId=i;clearStagePreview();$('adminStageForm').reset();$('adminStageTitle').textContent=st?'ステージを編集':'ステージを追加';
 $('adminStageRank').value=st?.difficulty||'F';$('adminStageType').value=st?.kind||'NI';$('adminStageName').value=st?.name||'';$('adminStageCode').value=st?.stage||'';$('adminStagePoints').value=st?.points??80;
 $('adminStageIcon').required=!st;if(st){$('adminStagePreview').src=st.img;show('adminStagePreview')}$('adminStageDialog').showModal();
}
$('adminStageAdd').onclick=()=>openStageEditor();
$('adminStageClose').onclick=()=>$('adminStageDialog').close();
$('adminStageDialog').addEventListener('close',()=>{clearStagePreview();stageEditorId=null});
$('adminStageRank').onchange=()=>{$('adminStagePoints').value=DEFAULT_POINTS[$('adminStageRank').value]};
$('adminStageIcon').onchange=()=>{clearStagePreview();const f=$('adminStageIcon').files[0];if(f){stagePreviewUrl=URL.createObjectURL(f);$('adminStagePreview').src=stagePreviewUrl;show('adminStagePreview')}else if(stageEditorId!==null&&uxStages[stageEditorId]){$('adminStagePreview').src=uxStages[stageEditorId].img;show('adminStagePreview')}};
async function updateStageCatalog(mutator){
 const ref=doc(db,SETTINGS_COLLECTION,CATALOG_ID);
 await runTransaction(db,async tx=>{
  const snap=await tx.get(ref),current=normalizeCatalog(snap.exists()?snap.data():{});
  const next=mutator(current);const verified=normalizeCatalog(next);
  tx.set(ref,{overrides:next.overrides,nextIndex:verified.nextIndex,activeIds:verified.activeIds});
 });
}
$('adminStageRows').onclick=async e=>{
 const edit=e.target.closest('[data-edit-stage]');if(edit){openStageEditor(Number(edit.dataset.editStage));return}
 const b=e.target.closest('[data-toggle-stage]');if(!b||b.disabled||!canManage('catalog'))return;
 const i=Number(b.dataset.toggleStage),st=uxStages[i];if(!st)return;
 const deleting=!st.deleted;
 if(!confirm(deleting?'対象一覧から削除しますか？ 過去の投稿は残りますが、クリア数・レートの集計対象から外れます。':'このステージを対象一覧に復元しますか？'))return;
 busy(b,true);
 try{await updateStageCatalog(c=>{if(!c.stages[i])throw Error('ステージが見つかりません');return {overrides:{...c.overrides,[i]:{...c.overrides[i],deleted:deleting}},nextIndex:c.nextIndex}});notify(deleting?'対象一覧から削除しました':'復元しました')}
 catch(err){notify('保存に失敗：'+errorText(err))}finally{busy(b,false)}
};
$('adminStageForm').onsubmit=async e=>{
 e.preventDefault();if(!canManage('catalog'))return;
 const id=stageEditorId,rank=$('adminStageRank').value,kind=$('adminStageType').value,name=$('adminStageName').value.trim(),stage=$('adminStageCode').value.trim(),points=Number($('adminStagePoints').value);
 const file=$('adminStageIcon').files[0],b=$('adminStageSave');
 if(b.disabled||!name||!stage||!STAGE_RANKS.includes(rank)||!['NI','NIS'].includes(kind)||$('adminStagePoints').value===''||!Number.isFinite(points)||points<0||points>100||(!file&&id===null))return notify('入力内容を確認してください');
 if(id!==null&&uxPosts.some(p=>p.stageIndex===id)&&!confirm('このステージの変更は既存の投稿・レートの表示にも反映されます。保存しますか？'))return;
 busy(b,true);
 try{
  const image=file?await uploadImage(file,'stage-icons/'+Date.now(),{original:true}):null;
  if(!canManage('catalog'))return;
  await updateStageCatalog(c=>{
   const i=id===null?c.nextIndex:id;
   if(i>MAX_STAGE_ID)throw Error('ステージ登録上限に達しました');
   if(id!==null&&!c.stages[i])throw Error('ステージが見つかりません');
   const old=c.stages[i];const conflict=Object.keys(c.stages).some(k=>Number(k)!==i&&!c.stages[k].deleted&&c.stages[k].name===name&&c.stages[k].stage===stage&&c.stages[k].kind===kind);
   if(conflict)throw Error('同じステージ・クリア種別が登録済みです');
   const patch={...c.overrides[i],name,stage,difficulty:rank,kind,points,deleted:old?.deleted||false,...(image?{img:image}:{})};
   return {overrides:{...c.overrides,[i]:patch},nextIndex:id===null?i+1:c.nextIndex};
  });
  $('adminStageDialog').close();notify('ステージを保存しました');
 }catch(err){notify('保存に失敗：'+errorText(err))}finally{busy(b,false)}
};

// Best-frame image generator (independent of the site's existing ranking rate).
function bestImageRoadPoints(moves,category){
 const target=category==='その他'?60:70;
 return Math.min(100,100-(target-Math.max(0,Number(moves)))*20/70);
}
function bestImageRecords(uid){
 const ni=uxBest(uid).map(i=>{
  const st=uxStages[i];
  return {name:st.name,stage:st.stage,rank:st.difficulty,kind:st.kind,points:st.points,img:st.img};
 });
 const road=posts.filter(p=>p.uid===uid).map(p=>({
  ...p,points:bestImageRoadPoints(p.moves,p.category),
  label:p.category==='その他'?'その他編成':p.category==='リレーラッシュ編成'?'リレラ編成':'コンボ編成'
 })).sort((a,b)=>b.points-a.points||b.moves-a.moves||dateOf(a)-dateOf(b)||String(a.id).localeCompare(String(b.id))).slice(0,10);
 const sumNI=ni.reduce((n,p)=>n+p.points,0),sumRoad=road.reduce((n,p)=>n+p.points,0);
 return {ni,road,niRate:Math.round(sumNI/10*1000),roadRate:Math.round(sumRoad/10*1000),totalRate:Math.round((sumNI+sumRoad)/20*1000)};
}
const formatBestImageRate=n=>String(n).padStart(5,'0');
function bestImageDate(d){
 const parts=new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d);
 const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 return v.year+'/'+v.month+'/'+v.day+' '+v.hour+':'+v.minute+':'+v.second;
}
function bestImageLoadIcon(src){
 return new Promise(resolve=>{
  if(!src||!/^https:\/\/|^data:image\//i.test(src)){resolve(null);return}
  const img=new Image();let finished=false;
  function done(value){if(finished)return;finished=true;clearTimeout(timeout);resolve(value)}
  const timeout=setTimeout(()=>done(null),6000);
  img.onload=()=>{
   try{const test=document.createElement('canvas');test.width=test.height=1;const c=test.getContext('2d');c.drawImage(img,0,0,1,1);c.getImageData(0,0,1,1);done(img)}catch{done(null)}
  };
  img.onerror=()=>done(null);
  if(/^https:\/\//i.test(src))img.crossOrigin='anonymous';
  img.src=src;
 });
}
function bestImageDraw(name,records,icons,generatedAt){
 const {ni,road,totalRate,niRate,roadRate}=records;
 const date=bestImageDate(generatedAt),fmt=formatBestImageRate;
 const W=740,H=855,scale=2,font='"Noto Sans JP",-apple-system,BlinkMacSystemFont,sans-serif';
 const canvas=document.createElement('canvas');canvas.width=W*scale;canvas.height=H*scale;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('画像の描画に対応していません');
 ctx.scale(scale,scale);
 function rect(x,y,w,h,r,fill,stroke){
  ctx.beginPath();
  if(typeof ctx.roundRect==='function')ctx.roundRect(x,y,w,h,r);
  else{ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()}
  ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke()}
 }
 function label(s,x,y,size=13,col='#f4f6ff',weight=500,align='left',maxW=0){
  ctx.fillStyle=col;ctx.font=weight+' '+size+'px '+font;ctx.textAlign=align;ctx.textBaseline='middle';
  if(maxW>0)ctx.fillText(String(s),x,y,maxW);else ctx.fillText(String(s),x,y);
 }
 function lines(s,x,y,maxW,size,col,weight){
  ctx.font=weight+' '+size+'px '+font;const out=[];let l='';
  for(const c of String(s)){if(ctx.measureText(l+c).width>maxW&&l){out.push(l);l=c}else l+=c}
  if(l)out.push(l);
  if(out.length>2){let end=out[1];while(end&&ctx.measureText(end+'…').width>maxW)end=end.slice(0,-1);out[1]=end+'…'}
  out.slice(0,2).forEach((a,i)=>label(a,x,y+i*16,size,col,weight));
 }
 const bg=ctx.createLinearGradient(0,0,W,H);bg.addColorStop(0,'#142039');bg.addColorStop(.7,'#0e1629');bg.addColorStop(1,'#151a31');ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
 const grad=ctx.createLinearGradient(0,0,W,0);grad.addColorStop(0,'#a44799');grad.addColorStop(1,'#344bca');ctx.fillStyle=grad;ctx.fillRect(0,0,W,4);
 label('ポケとる レートベスト枠',20,34,22,'#f4f6ff',750);
 label('生成日時  '+date+' JST',720,34,11,'#a8b7ce',500,'right');
 rect(20,65,700,91,10,'#1c2b49','#3d5073');
 label('プレイヤー名',36,87,11,'#a6b5d1',600);label(name,36,119,23,'#f4f6ff',750,'left',270);
 label('総合レート',490,87,11,'#a6b5d1',600,'right');label(fmt(totalRate),490,120,42,'#f7cf79',850,'right');
 ctx.fillStyle='#455574';ctx.fillRect(507,80,1,60);
 label('NI',522,97,12,'#b7c5dd');label(fmt(niRate),702,97,18,'#f4f6ff',750,'right');
 label('ポケロ',522,126,12,'#b7c5dd');label(fmt(roadRate),702,126,18,'#f4f6ff',750,'right');
 const rankColors={F:'#54265e','F+':'#632b68',E:'#713071','E+':'#344c91',D:'#17616e','D+':'#1d6253',C:'#246337','C+':'#4b632d',B:'#736322','B+':'#805921',A:'#864b20','A+':'#8a3e24',S:'#8d3027','S+':'#90283a',SS:'#92204c'};
 function head(y,title,count){ctx.fillStyle='#925aaa';ctx.fillRect(20,y-8,3,16);label(title,31,y,17,'#f2f4ff',700);label(count+' / 10 枠',720,y,11,'#b3c0d6',500,'right')}
 const cw=133.6,gap=8,ch=142;
 function card(i,y,kind){
  const x=20+(i%5)*(cw+gap),yy=y+Math.floor(i/5)*(ch+gap),a=kind==='ni'?ni[i]:road[i];
  rect(x,yy,cw,ch,8,a?'#1c2940':'#152136','#33435e');
  label('#'+(i+1),x+8,yy+12,11,'#b5c2d8',500);
  if(kind==='ni'){
   if(a){rect(x+cw-37,yy+5,29,15,4,rankColors[a.rank]||'#3b5478');label(a.rank,x+cw-22.5,yy+12.5,11,'#fff',750,'center')}
   rect(x+8,yy+23,cw-16,40,5,a?'#263858':'#1a263a');
   if(a&&icons[i]){
    const im=icons[i],ratio=Math.min((cw-20)/im.naturalWidth,38/im.naturalHeight);
    const w=im.naturalWidth*ratio,h=im.naturalHeight*ratio;ctx.drawImage(im,x+cw/2-w/2,yy+43-h/2,w,h);
   }else label(a?'画像なし':'—',x+cw/2,yy+43,11,'#99b0d2',500,'center');
   if(a){const mark=a.kind==='NIS'?'NIS':'NIクリア',mw=mark==='NIS'?29:50;
    label(a.stage,x+8,yy+73,11,'#a6b8d5',600,'left',cw-24-mw);
    rect(x+cw-8-mw,yy+66,mw,15,4,mark==='NIS'?'#b96120':'#5c7f19');
    label(mark,x+cw-8-mw/2,yy+73.5,11,'#fff',750,'center');
    lines(a.name,x+8,yy+90,cw-16,11,'#f5f6fb',650);
   }else{label('未登録',x+8,yy+73,11,'#a6b8d5');label('空き枠',x+8,yy+90,11,'#9ba9c0')}
  }else{
   rect(x+8,yy+23,cw-16,40,5,a?'#263e51':'#1a263a');
   label('残り手数',x+cw/2,yy+32,10,'#a2bed3',700,'center');
   label(a?a.moves+' 手':'—',x+cw/2,yy+49,21,'#e2edfa',750,'center');
   if(a)lines(a.label,x+8,yy+81,cw-16,12,'#f5f6fb',650);else label('空き枠',x+8,yy+81,11,'#9ba9c0');
  }
  label((a?a.points:0).toFixed(2)+' pt',x+cw-8,yy+132,16,a?'#f4d18a':'#9ba9c0',800,'right');
 }
 head(181,'NIクリア記録 TOP 10',ni.length);for(let i=0;i<10;i++)card(i,198,'ni');
 head(510,'ポケロード記録 TOP 10',road.length);for(let i=0;i<10;i++)card(i,527,'road');
 ctx.fillStyle='#364560';ctx.fillRect(20,834,700,1);label('ポケとる ランキングサイト',720,848,11,'#a9b7ce',500,'right');
 return canvas.toDataURL('image/png');
}
$('bestRatingGenerate').onclick=async()=>{
 if(!user||$('bestRatingGenerate').disabled)return;
 const uid=user.uid,button=$('bestRatingGenerate'),status=$('bestRatingStatus'),result=$('bestRatingResult');
 busy(button,true);status.textContent='記録を読み込み中…';result.hidden=true;
 try{
  await load({retry:true});
  if(user?.uid!==uid||!podiumUxReady||!settingsReady.catalog)throw Error('クリア記録を取得できませんでした');
  const records=bestImageRecords(uid);status.textContent='画像を生成中…';
  const icons=await Promise.all(records.ni.map(record=>bestImageLoadIcon(record.img)));
  if(user?.uid!==uid)throw Error('アカウントが変更されました');
  const png=bestImageDraw(profiles[uid]?.name||'ユーザー',records,icons,new Date());
  const img=$('bestRatingImage');img.src=png;img.alt='総合レート '+formatBestImageRate(records.totalRate)+'、NI '+formatBestImageRate(records.niRate)+'、ポケロ '+formatBestImageRate(records.roadRate)+' のベスト枠画像';
  result.hidden=false;
  status.textContent=icons.some(x=>!x)?'一部のステージアイコンを取得できなかったため、画像なしで表示しています。':'';
 }catch(e){status.textContent='画像を生成できませんでした：'+errorText(e)}
 finally{busy(button,false)}
};

// Tournament integration: one independent listener; existing posts/profiles
// are reused. Failed tournament reads do not prevent access to other features.
const TOURNAMENT_COLLECTION='tournamentEntries';
let tourSession=null,tourHistoryId=null,tourTick=null,tourBusy=false;
const tourIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v6m4-6v6M4 7h4m8-3v6m4-6v6m-4-3h4M6 10v4h6m6-4v4h-6m0 0v6"/></svg>';
const tourFormat=(t,opt)=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',...opt}).format(new Date(t));
const tourDate=t=>tourFormat(t,{month:'numeric',day:'numeric'});
const tourFullDate=t=>tourFormat(t,{year:'numeric',month:'2-digit',day:'2-digit'});
const tourDateTime=t=>tourFormat(t,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const tourRange=(a,b)=>tourDate(a)+' 〜 '+tourDate(b-1);
const tourChip=st=>'<span class="tour-chip '+st.kind+'">'+safe(st.text)+'</span>';
function stopTournamentData(){
 const old=tourSession;tourSession=null;
 try{old?.stop?.()}catch{}
 if(tourTick!==null)clearInterval(tourTick);
 tourTick=null;tourHistoryId=null;tourBusy=false;
}
function tourVisible(){return user&&!uxMode&&!creatingAccount&&!cardInfo&&(page==='home'||page==='ranking'&&roadView==='tournament')}
function tourRenderVisible(){
 if(!tourVisible())return;
 if(page==='home')renderHomeTournament();else renderTournamentPage();
}
function startTournamentData(retry=false){
 if(!user)return;
 if(tourSession?.uid!==user.uid){stopTournamentData();tourSession={uid:user.uid,rows:[],status:'idle',stop:null,retryAt:0,attempt:0,error:null};}
 const s=tourSession;
 if(tourTick===null)tourTick=setInterval(()=>{if(!document.hidden&&tourVisible()&&document.activeElement?.id!=='tourHistorySelect')tourRenderVisible()},15000);
 if(s.status!=='idle'&&!(retry&&s.status==='error'&&Date.now()>=s.retryAt))return;
 s.status='loading';s.error=null;const attempt=++s.attempt,current=()=>tourSession===s&&user?.uid===s.uid&&s.attempt===attempt;
 const fail=err=>{if(!current())return;s.status='error';s.error=err;s.retryAt=Date.now()+60000;s.stop=null;tourRenderVisible()};
 try{
  s.stop=onSnapshot(collection(db,TOURNAMENT_COLLECTION),{includeMetadataChanges:true},snap=>{
   if(!current())return;
   if(snap.metadata?.fromCache){s.status='loading';tourRenderVisible();return}
   if(snap.metadata?.hasPendingWrites)return;
   s.rows=snap.docs.map(d=>({id:d.id,...d.data()}));
   s.status='live';s.error=null;tourRenderVisible();
  },fail);
 }catch(e){fail(e)}
}
function tourDataMessage(){
 return tourSession?.status==='error'
 ? '大会データを読み込めません：'+errorText(tourSession.error)+'。少し待ってホームの更新を押してください。'
 : '大会データを読み込んでいます…';
}
const tourPostsReady=()=>coreSession?.sources.posts.status==='live';
function tourSnapshot(){
 if(tourSession?.status!=='live')return null;
 const now=Date.now(),data=Tour.schedule(tourSession.rows,now);
 return {...data,now};
}
function tourEntryControl(s){
 const t=s.target,joined=t.entrants.includes(user.uid),auto=Tour.autoEntryEnabled(tourSession.rows,s.now,user.uid);
 return '<div class="tour-entry-actions"><button type="button" class="tour-auto-button'+(auto?' enabled':'')+'" data-tour-action="auto" aria-pressed="'+auto+'" '+(tourBusy?'disabled':'')+'><span>自動エントリー</span><small>'+(auto?'ON':'OFF')+'</small></button><button type="button" class="tour-entry-button'+(joined?' entered':'')+'" data-tour-action="entry" '+(tourBusy?'disabled':'')+'><span class="tour-entry-date">'+tourFullDate(t.start)+'開催'+(!joined?'<span class="tour-entry-open">（受付中）</span>':'')+'</span><span class="tour-entry-label">'+(tourBusy?'保存中…':joined?'✓ 第'+t.id+'回 エントリー済み':'第'+t.id+'回大会にエントリーする')+'</span>'+(!joined&&!tourBusy?'<span class="tour-chevron" aria-hidden="true">›</span>':'')+'</button></div><div class="tour-entry-meta muted"><span>締切：'+tourDateTime(t.start)+'</span><span>'+t.entrants.length+'人がエントリー</span></div>';
}
function renderHomeTournament(){
 if(!user)return;startTournamentData();
 const el=$('homeTournament'),s=tourSnapshot();
 if(!s){el.innerHTML='<h2>ポケロードトーナメント</h2><p class="muted">'+safe(tourDataMessage())+'</p>';return}
 const t=s.current,done=t&&s.now>=Tour.tournamentEnd(t);
 const st=!t?{text:s.target.entrants.includes(user.uid)?'参加予定':'未参加',kind:s.target.entrants.includes(user.uid)?'active':'neutral'}
 :tourPostsReady()?Tour.memberStatus(t,Tour.bracket(t,posts,s.now),s.now,user.uid):{text:'集計中',kind:'neutral'};
 el.innerHTML='<div class="tour-home-heading">第'+(t?.id??s.target.id)+'回 ポケロードトーナメント · '+(!t?'エントリー受付中':done?'大会終了':'開催中')+'</div><button type="button" class="tour-home-button" data-tour-action="open"><span class="tour-button-title">'+tourIcon+'<span class="tour-home-button-copy"><small class="tour-home-period">'+(t?'開催期間：'+tourRange(t.start,Tour.tournamentEnd(t)):'開催開始：'+tourFullDate(s.target.start))+'</small><span class="tour-home-label">'+(!t?'トーナメントを見る':done?'直近のトーナメントを見る':'開催中のトーナメントを見る')+'</span></span></span>'+tourChip(st)+'<span class="tour-chevron" aria-hidden="true">›</span></button>'+tourEntryControl(s);
}
function tourPerson(uid,big=false){
 if(!uid)return '<span class="tour-placeholder" aria-hidden="true">—</span>';
 return '<button type="button" class="person tour-avatar" data-uid="'+safe(uid)+'" aria-label="プロフィールを見る">'+avatar(profiles[uid]||{},uid,big)+'</button>';
}
function tourName(uid){return safe(profiles[uid]?.name||'ユーザー')}
function tourScore(p){return p?String(p.moves):'—'}
function tourPhotoButton(p){
 const url=p&&imageUrl(p.image);
 return url?'<button type="button" class="secondary mini viewphoto tour-photo-button" data-url="'+safe(url)+'">画像を見る</button>':'';
}
function tourScoreCard(uid,p,me){
 return '<div class="tour-match-player '+(me?'me':'')+'">'+tourPerson(uid,true)+'<b>'+ (uid===undefined?'対戦相手未確定':uid===null?'不戦勝枠':tourName(uid))+'</b><div class="muted">最高残り手数</div><div class="tour-score-main"><strong class="tour-score-big">'+tourScore(p)+(p?'<small>手</small>':'')+'</strong>'+tourPhotoButton(p)+'</div></div>';
}
function tourMyMatch(t,rounds,now){
 const st=Tour.memberStatus(t,rounds,now,user.uid),r=rounds.find(r=>r.status==='active'),m=r&&[...r.matches,...(r.thirdPlace?[r.thirdPlace]:[])].find(m=>m.a===user.uid||m.b===user.uid);
 let result;
 if(!m||t.entrants.length<2){
  const message=st.kind==='lost'?'今大会の対戦は終了しました。':st.kind==='neutral'?(t.entrants.length<2?'参加者が2人未満のため大会は成立しません。':'今大会には参加していません。'):'次の回戦をお待ちください。';
  result='<p class="muted">'+message+'</p>';
 }else{
  const a=m.a===user.uid,me=a?m.a:m.b,other=a?m.b:m.a,rec=a?m.ra:m.rb,otherRec=a?m.rb:m.ra;
  let msg='期間内の普段通りの投稿が自動反映されます。';
  if(!other)msg='対戦相手がいないため不戦勝です。'+(m.third||r.i===t.roundCount-1?'回戦終了後に順位が確定します。':'回戦終了後に次へ進出します。');
  else if(rec&&otherRec){const d=Tour.decide(me,other,rec,otherRec);msg=rec.moves===otherRec.moves?'同点：'+(d.winner===me?'あなた':'対戦相手')+'が暫定リード。':d.winner===me?'現在、あなたがリードしています。':'現在、対戦相手がリードしています。'}
  result='<div class="tour-match-scores">'+tourScoreCard(me,rec,true)+'<b class="muted">VS</b>'+tourScoreCard(other,otherRec,false)+'</div><p class="tour-match-note muted">'+msg+'</p>';
 }
 return '<section class="panel tour-panel"><div class="tour-row"><h2>あなたの対戦</h2>'+tourChip(st)+'</div>'+result+'</section>';
}
function tourBracketPerson(uid,p,m){
 const won=m.status==='done'&&uid!=null&&uid===m.winner,lost=m.status==='done'&&uid!=null&&!won;
 return '<div class="tour-bracket-person '+(won?'win':lost?'loss':'')+'">'+tourPerson(uid)+'<span class="tour-player-name">'+(uid===undefined?(m.third?'対戦者未確定':'勝者未確定'):uid===null?'不戦勝枠':tourName(uid))+(uid===user.uid?'（自分）':'')+'</span><span class="tour-score-inline"><b>'+tourScore(p)+'</b>'+tourPhotoButton(p)+'</span></div>';
}
function tourMatchHtml(m){
 return '<div class="tour-bracket-match '+m.status+(m.a===user.uid||m.b===user.uid?' mine':'')+'"'+(!m.third?' data-tour-match="'+m.i+'-'+m.j+'"':'')+'>'+tourBracketPerson(m.a,m.ra,m)+tourBracketPerson(m.b,m.rb,m)+'<small class="tour-bracket-result">'+safe(m.status==='done'?m.reason+(m.winner?'で勝利':''):m.status==='active'?'対戦中':'対戦予定')+'</small></div>';
}
function tourThirdPlace(r){
 const m=r.thirdPlace;if(!m)return '';
 return '<div class="tour-third-inline"><header class="tour-round-header '+r.status+'"><b>3位決定戦</b><small>'+tourRange(r.start,r.end)+' · '+({active:'開催中',done:'終了',upcoming:'予定'})[r.status]+'</small></header>'+tourMatchHtml(m)+'</div>';
}
function tourBracket(t,rounds){
 if(t.entrants.length<2)return '<section class="panel tour-panel"><h2>トーナメント表</h2><p class="muted">参加者が2人未満のため大会は成立しません。</p></section>';
 return '<section class="panel tour-panel"><div class="tour-row"><h2>トーナメント表</h2><span class="muted">数字：最高残り手数</span></div><div class="tour-bracket-scroll"><div class="tour-bracket" style="grid-template-columns:repeat('+rounds.length+',max-content)"><svg class="tour-bracket-lines" aria-hidden="true"></svg>'+rounds.map(r=>'<div class="tour-round'+(r.thirdPlace?' tour-final-round':'')+'"><header class="tour-round-header '+r.status+'"><b>'+r.label+'</b><small>'+tourRange(r.start,r.end)+' · '+({active:'開催中',done:'終了',upcoming:'予定'})[r.status]+'</small></header><div class="tour-match-list">'+(r.thirdPlace?'<div class="tour-final-stack">'+r.matches.map(tourMatchHtml).join('')+tourThirdPlace(r)+'</div>':r.matches.map(tourMatchHtml).join(''))+'</div></div>').join('')+'</div></div><p class="muted tour-bracket-hint">左右にスクロールすると決勝・3位決定戦まで確認できます。</p></section>';
}
function tourPlacements(t,rounds,now){
 const rows=Tour.placements(t,rounds,now);
 if(!rows.length)return '<p class="muted">順位の該当者なし</p>';
 return '<div class="tour-final-results" aria-label="最終順位"><h3>最終順位</h3>'+rows.map(({rank,uid})=>'<div class="tour-result-row"><span class="tour-chip '+(['','champion','silver','bronze','placed'][rank])+'">'+rank+'位</span>'+tourPerson(uid)+'<b>'+tourName(uid)+(uid===user.uid?'（自分）':'')+'</b>'+(rank===1?'<span class="tour-result-label">優勝</span>':'')+'</div>').join('')+'</div>';
}
function drawTourLines(){
 const grid=$('roadTournamentContent').querySelector('.tour-bracket'),svg=grid?.querySelector('svg.tour-bracket-lines');if(!grid||!svg)return;
 const g=grid.getBoundingClientRect();svg.setAttribute('width',g.width);svg.setAttribute('height',g.height);svg.setAttribute('viewBox','0 0 '+g.width+' '+g.height);
 let lines='';
 for(const node of grid.querySelectorAll('[data-tour-match]')){
  const [i,j]=node.dataset.tourMatch.split('-').map(Number),target=grid.querySelector('[data-tour-match="'+(i+1)+'-'+Math.floor(j/2)+'"]');if(!target)continue;
  const a=node.getBoundingClientRect(),b=target.getBoundingClientRect(),x1=a.right-g.left,y1=(a.top+a.bottom)/2-g.top,x2=b.left-g.left,y2=(b.top+b.bottom)/2-g.top;
  lines+='<path d="M'+x1+' '+y1+' H'+((x1+x2)/2)+' V'+y2+' H'+x2+'" fill="none" stroke="var(--appearance-344159,#667c9c)" stroke-width="1.5"/>';
 }
 svg.innerHTML=lines;
}
function tourRules(){
 return '<section class="panel tour-panel"><details class="tour-rules"><summary>トーナメントのルール</summary><ul><li>初回は2027/01/03 00:00（日本時間）開始。</li><li>各回戦は3日間。通常投稿の期間内最高残り手数で勝敗が決まります。編成は問いません。</li><li>同点の場合、最高記録を先に投稿した方が勝利します。完全に同時刻の場合は記録ID順で判定します。</li><li>片方のみ投稿の場合はその方が勝利。両者記録なしは両者敗退。奇数などで余る枠は不戦勝。2人未満は大会不成立（3日間の枠を使用）。</li><li>準決勝の敗者同士による3位決定戦を決勝と同時に3日間開催します。決勝で1位・2位、3位決定戦で3位・4位を決定します。2人大会には3位決定戦がなく、対象選手が不足した場合は不戦勝または順位なしとなります。</li><li>大会終了後2日間休み、次の大会開始時にエントリー締切となります。</li><li>自動エントリーをONにすると受付中の大会と以降の大会に継続参加します。個別に取消を押すとその大会のみ不参加になります。OFFにすると自動参加を停止します（手動で参加した大会は維持）。</li><li>通常投稿が削除された場合は集計から除外され、過去の対戦結果も再計算されます。</li></ul></details></section>';
}
function tourEntrantsHtml(entrants){
 if(!entrants.length)return '<p class="muted">まだエントリーがありません。</p>';
 return '<div class="tour-entrants">'+entrants.map(uid=>'<div class="tour-entrant">'+tourPerson(uid)+'<span>'+tourName(uid)+(uid===user.uid?'（自分）':'')+'</span></div>').join('')+'</div>';
}
function tourParticipantsInfo(t,open,upcoming=false){
 return '<button type="button" class="tour-participants-button" data-tour-action="participants" aria-expanded="'+open+'" aria-controls="tourCurrentParticipants"><small>'+(upcoming?'参加予定者':'参加者')+'</small><span class="tour-participants-count"><b>'+t.entrants.length+'人</b><span class="tour-participants-link">'+(open?'一覧を閉じる':'一覧を見る')+' <span aria-hidden="true">⌄</span></span></span></button>';
}
function tourParticipantsPanel(t,open,upcoming=false){
 return '<div class="tour-current-participants" id="tourCurrentParticipants" data-tour-id="'+t.id+'"'+(open?'':' hidden')+'><h3>'+(upcoming?'参加予定者一覧':'参加者一覧')+'（'+t.entrants.length+'人）</h3>'+tourEntrantsHtml(t.entrants)+'</div>';
}
function renderTournamentPage(){
 if(!user)return;startTournamentData();
 const el=$('roadTournamentContent'),s=tourSnapshot();
 if(!s){el.innerHTML='<section class="panel"><p class="muted">'+safe(tourDataMessage())+'</p></section>';return}
 const selected=s.history.find(t=>t.id===tourHistoryId),t=selected||s.current,past=!!selected;
 const scroll=el.querySelector('.tour-bracket-scroll')?.scrollLeft||0,detailsOpen=el.querySelector('.tour-rules')?.open||false,entrantsOpen=el.querySelector('.tour-entrant-details')?.open||false;
 const previousParticipants=el.querySelector('.tour-current-participants'),participantsOpen=!!(previousParticipants&&Number(previousParticipants.dataset.tourId)===(t||s.target).id&&!previousParticipants.hidden);
 const stepsScroll=el.querySelector('.tour-steps')?.scrollLeft||0;
 const history='<div class="tour-history"><label for="tourHistorySelect">過去のトーナメント</label><select id="tourHistorySelect"><option value="">'+(s.current?'開催中・直近の大会':'第1回（エントリー期間）')+'</option>'+[...s.history].reverse().map(x=>'<option value="'+x.id+'" '+(tourHistoryId===x.id?'selected':'')+'>第'+x.id+'回（'+tourRange(x.start,Tour.tournamentEnd(x))+'）</option>').join('')+'</select></div>';
 const entry='<section class="panel tour-panel"><h2>'+(s.current?'次回大会へのエントリー':'第1回大会へのエントリー')+'</h2><p class="muted">開始：'+tourDateTime(s.target.start)+'（JST）</p>'+tourEntryControl(s)+'<details class="tour-entrant-details"><summary>参加予定者 '+s.target.entrants.length+'人</summary>'+tourEntrantsHtml(s.target.entrants)+'</details></section>';
 if(!t){
  el.innerHTML=history+'<section class="panel tour-panel"><div class="tour-row"><h2>第1回 ポケロードトーナメント</h2>'+tourChip({text:'受付中',kind:'active'})+'</div><div class="tour-info"><div><small>開催開始</small><b>1/3 00:00</b></div>'+tourParticipantsInfo(s.target,participantsOpen,true)+'</div>'+tourParticipantsPanel(s.target,participantsOpen,true)+'<p class="muted">エントリー締切後、参加人数に応じて対戦表が作成されます。</p></section>'+entry+tourRules();
 }else if(!tourPostsReady()){
  el.innerHTML=history+'<section class="panel"><p class="muted">投稿データを同期中です。対戦結果はまだ確定表示できません。</p></section>'+(!past?entry:'')+tourRules();
 }else{
  const rounds=Tour.bracket(t,posts,s.now),r=Tour.activeRound(t,s.now),done=s.now>=Tour.tournamentEnd(t);
  const hours=r>=0?Math.max(0,Math.ceil((rounds[r].end-s.now)/3600000)):0,left=hours>=24?Math.floor(hours/24)+'日 '+hours%24+'時間':hours+'時間';
  const title='<section class="panel tour-panel"><div class="tour-row"><div><p class="muted">ポケロードトーナメント</p><h2>第'+t.id+'回 大会</h2><p class="muted">'+tourRange(t.start,Tour.tournamentEnd(t))+' · 日本時間</p></div>'+tourChip({text:done?'終了':'開催中',kind:done?'neutral':'active'})+'</div><div class="tour-info"><div><small>現在の回戦</small><b>'+ (done?'大会終了':rounds[r]?.thirdPlace?'決勝・3位決定戦':rounds[r]?.label||'開始前')+'</b>'+(!done&&r>=0?'<span class="tour-current-round-period">'+tourRange(rounds[r].start,rounds[r].end)+'</span>':'')+'</div>'+tourParticipantsInfo(t,participantsOpen)+'</div>'+tourParticipantsPanel(t,participantsOpen)+'<div class="tour-steps">'+rounds.map(x=>'<div class="'+x.status+'"><i></i><small>'+x.label+'</small><span class="tour-step-period">'+tourRange(x.start,x.end)+'</span></div>').join('')+'</div><p class="muted">'+(done?(past?'終了日時：'+tourDateTime(Tour.tournamentEnd(t)):'次回開始：'+tourDateTime(Tour.nextStart(t))):'残り '+left+' · 締切 '+tourDateTime(rounds[r].end))+'</p>'+(done?tourPlacements(t,rounds,s.now):'')+'</section>';
  el.innerHTML=history+title+(!past&&!done?tourMyMatch(t,rounds,s.now):'')+tourBracket(t,rounds)+(!past?entry:'')+tourRules();
 }
 const rules=el.querySelector('.tour-rules');if(rules)rules.open=detailsOpen;
 const entrantsDetails=el.querySelector('.tour-entrant-details');if(entrantsDetails)entrantsDetails.open=entrantsOpen;
 const bracket=el.querySelector('.tour-bracket-scroll');if(bracket)bracket.scrollLeft=scroll;
 const steps=el.querySelector('.tour-steps');if(steps)steps.scrollLeft=stepsScroll;
 requestAnimationFrame(drawTourLines);
}
async function toggleTournamentEntry(){
 if(tourBusy||!user)return;
 const s=tourSnapshot();if(!s)return notify('大会データの同期を待ってください');
 const t=s.target,uid=user.uid,session=tourSession,cancel=t.entrants.includes(uid);
 if(!confirm('第'+t.id+'回大会'+(cancel?'のエントリーを取り消しますか？':'にエントリーしますか？')+'\n開始：'+tourDateTime(t.start)+'（日本時間）'+(cancel&&Tour.autoEntryEnabled(session.rows,s.now,uid)?'\n自動エントリーはONのまま、今回の大会のみ取り消します。':'')))return;
 const current=tourSnapshot();if(user?.uid!==uid||!current||current.target.id!==t.id||current.target.start!==t.start||current.target.entrants.includes(uid)!==cancel)return notify('大会の状態が変わりました。もう一度操作してください。');
 tourBusy=true;tourRenderVisible();
 try{
  const ref=await addDoc(collection(db,TOURNAMENT_COLLECTION),{uid,tournamentId:t.id,joined:!cancel,deadline:new Date(t.start),createdAt:serverTimestamp()});
  // Acknowledged writes are verified against the server-confirmed entry log,
  // including the actual entry window. No additional Firestore reads.
  let saved=null;
  for(let i=0;i<40&&tourSession===session&&user?.uid===uid;i++){
   saved=session.rows.find(x=>x.id===ref.id);
   if(saved)break;
   await new Promise(resolve=>setTimeout(resolve,125));
  }
  if(tourSession===session&&user?.uid===uid){
   if(!saved)notify('保存しました。大会データへの反映を待っています。');
   else{
    const serverTime=Tour.millis(saved.createdAt),target=Tour.schedule(session.rows,serverTime).target;
    if(target.id!==t.id||target.start!==t.start||target.entrants.includes(uid)===cancel)notify('大会の受付状況が変わりました。参加状況を確認してください。');
    else notify(cancel?'エントリーを取り消しました。':'第'+t.id+'回大会にエントリーしました。');
   }
  }
 }catch(e){if(tourSession===session&&user?.uid===uid)notify('エントリーを保存できません：'+errorText(e))}
 finally{if(tourSession===session){tourBusy=false;tourRenderVisible()}}
}

async function toggleTournamentAutoEntry(){
 if(tourBusy||!user)return;
 const s=tourSnapshot();if(!s)return notify('大会データの同期を待ってください');
 const uid=user.uid,session=tourSession,enabled=Tour.autoEntryEnabled(session.rows,s.now,uid);
 const message=enabled?'自動エントリーをOFFにしますか？\n受付中の自動参加と次回以降の自動参加を停止します。手動でエントリーした大会は維持されます。':'自動エントリーをONにしますか？\n受付中の大会と今後の大会に自動でエントリーします。いつでもOFFにできます。';
 if(!confirm(message))return;
 if(user?.uid!==uid||tourSession!==session||Tour.autoEntryEnabled(session.rows,Date.now(),uid)!==enabled)return notify('設定が変更されました。もう一度操作してください。');
 tourBusy=true;tourRenderVisible();
 try{
  const ref=await addDoc(collection(db,TOURNAMENT_COLLECTION),{uid,tournamentId:0,joined:!enabled,createdAt:serverTimestamp()});
  let saved=null;
  for(let i=0;i<40&&tourSession===session&&user?.uid===uid;i++){
   saved=session.rows.find(x=>x.id===ref.id);
   if(saved)break;
   await new Promise(resolve=>setTimeout(resolve,125));
  }
  if(tourSession===session&&user?.uid===uid){
   if(!saved)notify('保存しました。反映を待っています。');
   else if(Tour.autoEntryEnabled(session.rows,Date.now(),uid)===enabled)notify('設定が変わりました。現在の状態を確認してください。');
   else notify('自動エントリーを'+(!enabled?'ON':'OFF')+'にしました。');
  }
 }catch(e){if(tourSession===session&&user?.uid===uid)notify('自動エントリーを保存できません：'+errorText(e))}
 finally{if(tourSession===session){tourBusy=false;tourRenderVisible()}}
}

// Bind only the two tournament surfaces; existing global profile click handler
// remains in charge of all .person buttons.
for(const id of ['homeTournament','roadTournamentContent']){
 $(id).addEventListener('click',e=>{
  const b=e.target.closest('[data-tour-action]');if(!b||b.disabled)return;
  if(b.dataset.tourAction==='open'){roadView='tournament';tourHistoryId=null;go('ranking')}
  if(b.dataset.tourAction==='entry')toggleTournamentEntry();
  if(b.dataset.tourAction==='auto')toggleTournamentAutoEntry();
  if(b.dataset.tourAction==='participants'){
   const panel=$('tourCurrentParticipants');if(!panel)return;
   panel.hidden=!panel.hidden;
   b.setAttribute('aria-expanded',String(!panel.hidden));
   b.querySelector('.tour-participants-link').innerHTML=(panel.hidden?'一覧を見る':'一覧を閉じる')+' <span aria-hidden="true">⌄</span>';
  }
 });
}
$('roadTournamentContent').addEventListener('change',e=>{if(e.target.id==='tourHistorySelect'){tourHistoryId=e.target.value?Number(e.target.value):null;renderTournamentPage()}});
window.addEventListener('resize',()=>{if(user&&!uxMode&&page==='ranking'&&roadView==='tournament')requestAnimationFrame(drawTourLines)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tourRenderVisible()});
