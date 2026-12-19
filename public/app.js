const API_BASE = (window.BELTAH_API_BASE || '').replace(/\/+$/, '');
let mode = 'pairing';
let duration = 'long';
let jobId = null;
let pollTimer = null;
let accessKey = '';

const $ = (id) => document.getElementById(id);

document.querySelectorAll('[data-mode]').forEach((button) => {
  button.addEventListener('click', () => {
    mode = button.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach((item) => item.classList.toggle('active', item === button));
    $('phone-field').classList.toggle('hidden', mode !== 'pairing');
  });
});
document.querySelectorAll('[data-duration]').forEach((button) => {
  button.addEventListener('click', () => {
    duration = button.dataset.duration;
    document.querySelectorAll('[data-duration]').forEach((item) => item.classList.toggle('active', item === button));
  });
});
$('generate').addEventListener('click', start);

async function start() {
  clearInterval(pollTimer);
  if (!API_BASE) {
    $('result').classList.remove('hidden');
    $('status').textContent = 'Backend not connected';
    $('result-content').textContent = 'The WhatsApp session backend has not yet been connected. Configure BELTAH_API_BASE in config.js with your backend HTTPS address.';
    return;
  }
  accessKey = $('access-key').value.trim();
  if (!accessKey) return alert('Enter the service access key.');
  const phone = $('phone').value.trim();
  if (mode === 'pairing' && !/^\+?\d{8,15}$/.test(phone)) return alert('Enter a valid WhatsApp number with country code.');

  $('generate').disabled = true;
  $('generate').textContent = 'Generating…';
  $('result').classList.remove('hidden');
  $('status').textContent = 'Starting';
  $('result-content').textContent = 'Preparing secure WhatsApp connection…';
  try {
    const response = await fetch(API_BASE + '/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessKey },
      body: JSON.stringify({ mode, duration, phone, profile: $('profile').value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not start session');
    jobId = data.id;
    render(data);
    pollTimer = setInterval(poll, 1800);
  } catch (error) {
    $('result-content').textContent = error.message;
  } finally {
    $('generate').disabled = false;
    $('generate').innerHTML = 'Generate session <span>→</span>';
  }
}
async function poll() {
  if (!jobId) return;
  try {
    const response = await fetch(API_BASE + '/api/session/' + encodeURIComponent(jobId), {
      headers: { Authorization: 'Bearer ' + accessKey }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Session request failed');
    render(data);
    if (['error', 'disconnected', 'logged_out'].includes(data.status)) clearInterval(pollTimer);
  } catch (error) {
    clearInterval(pollTimer);
    $('result-content').textContent = error.message;
  }
}
function render(data) {
  $('status').textContent = (data.status || 'starting').replaceAll('_', ' ');
  let html = '<div class="result-body">';
  if (data.status === 'scan_qr' && data.qr) {
    html += '<p>Open WhatsApp → Linked devices → Link a device, then scan this QR.</p><img class="qr" alt="WhatsApp linking QR code" src="' + data.qr + '">';
  } else if (data.status === 'enter_code' && data.pairingCode) {
    html += '<p>On your phone, open Linked devices → Link a device → Link with phone number instead.</p><div class="code">' + escapeHtml(data.pairingCode) + '</div><button class="copy" onclick="copyText(\'' + escapeHtml(data.pairingCode) + '\')">Copy pairing code</button>';
  } else if (data.status === 'connected' && data.session) {
    html += '<p class="warning">Connected. Copy and store this credential securely.</p><div class="session" id="session">' + escapeHtml(data.session) + '</div><button class="copy" onclick="copySession()">Copy session</button><p class="hint">Long sessions remain on persistent host storage. Short sessions expire after 30 minutes.</p>';
  } else if (data.error) {
    html += '<p class="warning">' + escapeHtml(data.error) + '</p>';
  } else {
    html += '<p>Waiting for WhatsApp… Keep this page open.</p>';
  }
  $('result-content').innerHTML = html + '</div>';
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function copyText(value) {
  navigator.clipboard.writeText(value).then(() => alert('Copied.')).catch(() => alert('Copy failed.'));
}
function copySession() { copyText($('session')?.textContent || ''); }
