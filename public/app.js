(() => {
  const $ = id => document.getElementById(id);
  const msg = $('msg'), stage = $('stage'), go = $('go');
  const setMsg = (t, err) => { msg.textContent = t; msg.classList.toggle('err', !!err); };

  const snow = $('snow');
  for (let i = 0; i < 40; i++) {
    const f = document.createElement('i'), s = 2 + Math.random() * 5;
    f.className = 'flake';
    f.style.cssText = `left:${Math.random()*100}%;width:${s}px;height:${s}px;--dx:${Math.random()*80-40}px;animation-duration:${8+Math.random()*10}s;animation-delay:${-Math.random()*18}s;opacity:${.4+Math.random()*.5}`;
    snow.appendChild(f);
  }

  fetch('/api/state').then(r => r.json()).then(s => setMsg(s.live ? 'Ready when you are.' : 'Logins haven\u2019t been issued yet. Check back soon!'))
    .catch(() => setMsg('Couldn\u2019t reach the server. Please refresh.', true));

  $('ask').addEventListener('submit', async e => {
    e.preventDefault();
    const id = $('lid').value.trim(), pw = $('lpw').value.trim();
    if (!id || !pw) return setMsg('Enter both your login ID and password.', true);
    go.disabled = true; setMsg('Checking Santa\u2019s list…');
    try {
      const r = await fetch('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, pw }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
      $('hi').textContent = 'Ho ho ho, ' + (String(d.me).split(' ').find(p => p.length > 1) || d.me) + '!';
      $('child').textContent = d.child;
      $('lpw').value = '';
      stage.classList.add('open');
      setMsg('');
    } catch (err) { setMsg(err.message, true); }
    finally { go.disabled = false; }
  });
  $('child').addEventListener('click', e => e.currentTarget.classList.toggle('show'));
  $('hide').addEventListener('click', () => { $('child').classList.remove('show'); stage.classList.remove('open'); $('child').textContent = ''; $('lid').value = ''; setMsg('Name hidden. Keep the secret!'); });
})();
