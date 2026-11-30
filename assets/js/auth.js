(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const overlay = $('auth-overlay');
  const openButton = $('auth-open');
  const closeButton = $('auth-close');
  const signupForm = $('auth-signup-form');
  const loginForm = $('auth-login-form');
  const message = $('auth-message');
  const signupTab = $('auth-tab-signup');
  const loginTab = $('auth-tab-login');
  const userBox = $('auth-user');
  const userName = $('auth-user-name');
  const avatar = $('auth-avatar');

  function say(text, kind) {
    message.textContent = text || '';
    message.className = 'auth-message' + (kind ? ' ' + kind : '');
  }
  let currentUser = null;
  let pending = null;
  let ready = false;
  let meDone;
  function showModal() { overlay.hidden = false; say(''); }
  function hideModal() { overlay.hidden = true; pending = null; }
  function finishLogin() {
    overlay.hidden = true;
    const run = pending; pending = null;
    if (run) run();
  }
  window.portfolioAuth = {
    // true — можно открывать задания (вход выполнен)
    allowed: () => !!currentUser,
    // Просит войти; после успешного входа выполняет действие
    require(action) {
      if (!ready) { meDone.then(() => { if (currentUser) action(); else this.require(action); }); return; }
      pending = action;
      overlay.hidden = false;
      setMode('signup');
      say('Чтобы открыть задание, зарегистрируйтесь или войдите.', 'info');
    }
  };
  function setMode(mode) {
    const signup = mode === 'signup';
    signupForm.hidden = !signup;
    loginForm.hidden = signup;
    signupTab.classList.toggle('active', signup);
    loginTab.classList.toggle('active', !signup);
    $('auth-title').textContent = signup ? 'Создать аккаунт' : 'С возвращением';
    say('');
  }
  function showUser(user) {
    currentUser = user || null;
    if (!user) {
      userBox.hidden = true;
      openButton.hidden = false;
      return;
    }
    const displayName = user.fullName || user.email || 'Пользователь';
    userName.textContent = displayName;
    avatar.textContent = (displayName.trim()[0] || 'U').toUpperCase();
    userBox.hidden = false;
    openButton.hidden = true;
  }
  async function api(path, body) {
    const response = await fetch('/api' + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Ошибка сервера.');
    return data;
  }
  openButton.addEventListener('click', showModal);
  closeButton.addEventListener('click', hideModal);
  overlay.addEventListener('click', e => { if (e.target === overlay) hideModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !overlay.hidden) hideModal(); });
  signupTab.addEventListener('click', () => setMode('signup'));
  loginTab.addEventListener('click', () => setMode('login'));

  signupForm.addEventListener('submit', async e => {
    e.preventDefault();
    const password = $('auth-password').value;
    if (password !== $('auth-password-confirm').value) return say('Пароли не совпадают.', 'error');
    const button = signupForm.querySelector('button[type="submit"]');
    button.disabled = true;
    say('Создаём аккаунт…');
    try {
      const data = await api('/register', {
        fullName: $('auth-fullname').value.trim(),
        phone: $('auth-phone').value.trim(),
        email: $('auth-email').value.trim(),
        password
      });
      showUser(data.user);
      signupForm.reset();
      finishLogin();
    } catch (err) { say(err.message, 'error'); }
    finally { button.disabled = false; }
  });

  loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    say('Выполняется вход…');
    try {
      const data = await api('/login', {
        email: $('auth-login-email').value.trim(),
        password: $('auth-login-password').value
      });
      showUser(data.user);
      loginForm.reset();
      finishLogin();
    } catch (err) { say(err.message, 'error'); }
    finally { button.disabled = false; }
  });

  $('auth-logout').addEventListener('click', async () => {
    try { await api('/logout', {}); showUser(null); }
    catch (err) { say(err.message, 'error'); }
  });

  meDone = api('/me').then(data => showUser(data.user)).catch(() => showUser(null)).then(() => { ready = true; });
})();
