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
    document.querySelectorAll('[data-mode]').forEach((item) => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    $('phone-field').classList.toggle('hidden', mode !== 'pairing');
  });
});
document.querySelectorAll('[data-duration]').forEach((button) => {
  button.addEventListener('click', () => {
    duration = button.dataset.duration;
    document.querySelectorAll('[data-duration]').forEach((item) => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
  });
});
$('generate').addEventListener('click', start);

async function start() {
  clearInterval(pollTimer);
  accessKey = $('access-key').value.trim();
  if (!accessKey) return showError('Enter your service access key.');
  const phone = $('phone').value.trim().replace(/\D/g, '');
  if (mode === 'pairing' && !/^\d{8,15}$/.test(phone)) return showError('Enter a valid WhatsApp number with country code.');

  $('generate').disabled = true;
  $('generate').textContent = 'Starting secure connection…';
  $('result').classList.remove('hidden');
  $('status').textContent = 'Starting';
  $('result-content').textContent = 'Preparing your WhatsApp connection…';
  try {
    const response = await fetch(API_BASE + '/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessKey },
      body: JSON.stringify({ mode, duration, phone, profile: $('profile').value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not start session.');
    jobId = data.id;
    render(data);
    pollTimer = setInterval(poll, 1600);
  } catch (error) {
    showError(error.message);
  } finally {
    $('generate').disabled = false;
    $('generate').innerHTML = 'Generate session <span aria-hidden="true">→</span>';
  }
}
async function poll() {
  if (!jobId) return;
  try {
    const response = await fetch(API_BASE + '/api/session/' + encodeURIComponent(jobId), {
      headers: { Authorization: 'Bearer ' + accessKey },
      cache: 'no-store'
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Session request failed.');
    render(data);
    if (['error', 'disconnected', 'logged_out'].includes(data.status) && !data.session) clearInterval(pollTimer);
    if (data.session) clearInterval(pollTimer);
  } catch (error) {
    clearInterval(pollTimer);
    showError(error.message);
  }
}
function render(data) {
  $('status').textContent = (data.status || 'starting').replaceAll('_', ' ');
  let html = '<div class="result-body">';
  if (data.session) {
    html += '<p class="success-note">Your authentication session has been generated. Copy it and keep it private.</p>';
    if (data.error) html += '<p class="warning">' + escapeHtml(data.error) + '</p>';
    html += '<div class="session" id="session">' + escapeHtml(data.session) + '</div>';
    html += '<button class="copy" type="button" onclick="copySession()">Copy session ID</button>';
    html += '<p class="hint">' + (data.stored ? 'Encrypted session record saved to MongoDB.' : 'Session generated. Storage confirmation is pending.') + '</p>';
  } else if (data.status === 'scan_qr' && data.qr) {
    html += '<p>Open WhatsApp → Linked devices → Link a device, then scan this QR code.</p><img class="qr" alt="WhatsApp linking QR code" src="' + escapeHtml(data.qr) + '">';
  } else if (data.status === 'enter_code' && data.pairingCode) {
    html += '<p>On WhatsApp, open Linked devices → Link a device → Link with phone number instead.</p><div class="code">' + escapeHtml(data.pairingCode) + '</div><button class="copy" type="button" onclick="copyText(' + JSON.stringify(data.pairingCode) + ')">Copy pairing code</button>';
  } else if (data.error) {
    html += '<p class="warning">' + escapeHtml(data.error) + '</p>';
  } else {
    html += '<p>Waiting for WhatsApp… Keep this page open until the code or QR appears.</p>';
  }
  $('result-content').innerHTML = html + '</div>';
}
function showError(message) {
  $('result').classList.remove('hidden');
  $('status').textContent = 'Request failed';
  $('result-content').innerHTML = '<div class="result-body"><p class="warning">' + escapeHtml(message) + '</p></div>';
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function copyText(value) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(value).then(() => setCopyLabel('Copied')).catch(() => fallbackCopy(value));
  } else fallbackCopy(value);
}
function fallbackCopy(value) {
  const field = document.createElement('textarea');
  field.value = value;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  try { document.execCommand('copy'); setCopyLabel('Copied'); }
  catch { setCopyLabel('Copy failed'); }
  field.remove();
}
function setCopyLabel(label) {
  const button = document.querySelector('.copy');
  if (button) {
    const original = button.textContent;
    button.textContent = label;
    setTimeout(() => { if (button.isConnected) button.textContent = original; }, 1800);
  }
}
function copySession() { copyText($('session')?.textContent || ''); }
window.copyText = copyText;
window.copySession = copySession;
