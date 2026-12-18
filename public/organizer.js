(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const setMsg = (t, err) => { $('amsg').textContent = t; $('amsg').classList.toggle('err', !!err); };
  let creds = null;
  const api = (url, body) => fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Request failed'); return d; });

  async function status() {
    try {
      const s = await api('/api/admin/status');
      const vol = s.persistent ? '' : '<p class="warn"><b>No storage volume is attached.</b> The draw will be wiped every time Railway redeploys, and everyone\'s logins will stop working. In Railway, attach a volume to this service (any mount path), wait for the redeploy, then make the draw.</p>';
      if (!s.live) { $('status').innerHTML = vol + '<p>No draw yet.</p>'; $('drawTitle').textContent = 'Make the draw'; return; }
      $('drawTitle').textContent = 'Make a new draw';
      $('status').innerHTML = vol + `<div class="row"><div><div class="stat">${s.checked} / ${s.count}</div><p>people have checked · draw made ${esc(new Date(s.createdAt).toLocaleString())}</p></div><button class="ghost" id="refresh" type="button">Refresh</button></div>
        <div class="scroll"><table><thead><tr><th>Login ID</th><th>Checked</th><th></th></tr></thead><tbody>${s.list.map(x => `<tr><td><code>${esc(x.id)}</code></td><td>${x.checkedAt ? esc(new Date(x.checkedAt).toLocaleString()) : '—'}</td><td>${x.checkedAt ? `<button class="ghost mini" data-reopen="${esc(x.id)}" type="button">Reset network lock</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    } catch (e) { $('status').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  $('status').addEventListener('click', async e => {
    if (e.target.id === 'refresh') return status();
    const id = e.target.dataset.reopen; if (!id) return;
    try { await api('/api/admin/reopen', { id }); status(); } catch (err) { setMsg(err.message, true); }
  });

  async function make(replace) {
    $('confirm').classList.add('hidden');
    $('make').disabled = true; setMsg('Shuffling and wrapping gifts…');
    try {
      const d = await api('/api/admin/draw', { list: $('names').value, replace });
      creds = d.creds; $('names').value = ''; setMsg('Done. The draw is live — copy the logins below.');
      $('credRows').innerHTML = creds.map((c, i) => `<tr><td>${c.serial}</td><td>${esc(c.name)}</td><td><code>${esc(c.id)}</code></td><td><code>${esc(c.pw)}</code></td><td><button class="ghost mini" data-i="${i}" type="button">Copy message</button></td></tr>`).join('');
      $('credCard').classList.remove('hidden'); $('credCard').scrollIntoView({ behavior: 'smooth' });
      status();
    } catch (e) {
      if (/already live/.test(e.message)) { $('confirm').classList.remove('hidden'); setMsg(''); }
      else setMsg(e.message, true);
    } finally { $('make').disabled = false; }
  }
  $('make').addEventListener('click', () => make(false));
  $('makeYes').addEventListener('click', () => make(true));
  $('makeNo').addEventListener('click', () => $('confirm').classList.add('hidden'));

  const text = c => `Hi ${c.name}! Your ETPL Secret Santa login\nLogin ID: ${c.id}\nPassword: ${c.pw}\nOpen ${location.origin} and enter these to see your Secret Child. You can check again later from the same network.`;
  $('credRows').addEventListener('click', async e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    try { await navigator.clipboard.writeText(text(creds[+b.dataset.i])); b.textContent = 'Copied ✓'; } catch { b.textContent = 'Copy failed'; }
  });
  $('copyAll').addEventListener('click', async e => {
    const t = 'S.No\tName\tLogin ID\tPassword\n' + creds.map(c => [c.serial, c.name, c.id, c.pw].join('\t')).join('\n');
    try { await navigator.clipboard.writeText(t); e.target.textContent = 'Copied ✓ (paste into Excel)'; } catch { e.target.textContent = 'Copy failed — select the table'; }
  });
  addEventListener('beforeunload', e => { if (creds) { e.preventDefault(); e.returnValue = ''; } });
  status();
})();
