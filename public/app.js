const API_BASE=(window.BELTAH_API_BASE||'').replace(/\/+$/,'');
const API_BASE=(window.BELTAH_API_BASE||'').replace(/\/+$/,'');
let mode='pairing',duration='long',jobId=null,pollTimer=null;
const $=id=>document.getElementById(id);
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b));$('phone-field').classList.toggle('hidden',mode!=='pairing')}));
document.querySelectorAll('[data-duration]').forEach(b=>b.addEventListener('click',()=>{duration=b.dataset.duration;document.querySelectorAll('[data-duration]').forEach(x=>x.classList.toggle('active',x===b))}));
$('generate').addEventListener('click',start);
async function start(){clearInterval(pollTimer);if(!API_BASE){$('result').classList.remove('hidden');$('status').textContent='Backend not connected';$('result-content').textContent='The Vercel website is deployed separately. The secure WhatsApp session service has not yet been connected. Configure BELTAH_API_BASE in config.js with your backend HTTPS address.';return}const phone=$('phone').value.trim();if(mode==='pairing'&&!/^\+?\d{8,15}$/.test(phone)){alert('Enter a valid WhatsApp number with country code.');return}
$('generate').disabled=true;$('generate').textContent='Generating…';$('result').classList.remove('hidden');$('status').textContent='Starting';$('result-content').textContent='Preparing secure WhatsApp connection…';
try{const r=await fetch(API_BASE+'/api/session',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+accessKey},body:JSON.stringify({mode,duration,phone,profile:$('profile').value})});const data=await r.json();if(!r.ok)throw new Error(data.error||'Could not start session');jobId=data.id;render(data);pollTimer=setInterval(poll,1800)}catch(e){$('result-content').textContent=e.message}finally{$('generate').disabled=false;$('generate').innerHTML='Generate session <span>→</span>'}}
async function poll(){if(!jobId)return;try{const r=await fetch(API_BASE+'/api/session/'+jobId);const d=await r.json();if(!r.ok)throw new Error(d.error);render(d);if(['error','disconnected','logged_out'].includes(d.status))clearInterval(pollTimer)}catch(e){clearInterval(pollTimer);$('result-content').textContent=e.message}}
function render(d){$('status').textContent=(d.status||'starting').replaceAll('_',' ');let html='<div class="result-body">';
if(d.status==='scan_qr'&&d.qr)html+='<p>Open WhatsApp → Linked devices → Link a device, then scan this QR.</p><img class="qr" alt="WhatsApp linking QR code" src="'+d.qr+'">';
else if(d.status==='enter_code'&&d.pairingCode)html+='<p>On your phone, open Linked devices → Link a device → Link with phone number instead.</p><div class="code">'+escapeHtml(d.pairingCode)+'</div><button class="copy" onclick="copyText(\''+escapeHtml(d.pairingCode)+'\')">Copy pairing code</button>';
else if(d.status==='connected'&&d.session)html+='<p class="warning">Connected. Copy and store this credential securely.</p><div class="session" id="session">'+escapeHtml(d.session)+'</div><button class="copy" onclick="copySession()">Copy session</button><p class="hint">Long sessions are retained on persistent host storage. Short sessions expire after 30 minutes.</p>';
else if(d.error)html+='<p class="warning">'+escapeHtml(d.error)+'</p>';else html+='<p>Waiting for WhatsApp… Keep this page open.</p>';
$('result-content').innerHTML=html+'</div>'}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function copyText(s){navigator.clipboard.writeText(s).then(()=>alert('Copied.')).catch(()=>alert('Copy failed.'))}
function copySession(){copyText($('session')?.textContent||'')}