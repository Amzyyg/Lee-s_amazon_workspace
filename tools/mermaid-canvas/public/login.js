const form = document.getElementById('login-form');
const errorBox = document.getElementById('login-error');
const submit = document.getElementById('login-submit');
document.getElementById('http-warning').hidden = location.protocol !== 'http:';
form.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true; errorBox.hidden = true;
  try {
    const response = await fetch('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: form.username.value, password: form.password.value }),
      signal: AbortSignal.timeout(12000), cache: 'no-store',
    });
    if (!response.ok) throw new Error((await response.json()).error ?? '登录失败');
    form.password.value = '';
    location.replace('/');
  } catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; }
  finally { submit.disabled = false; }
});
