'use strict';
// Mobile shop front-end: login, products, cart, checkout, my orders. No libraries needed.

// ---------- small helpers ----------
const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } },
  del(key) { try { localStorage.removeItem(key); } catch { /* storage blocked */ } },
};

let session = store.get('session', null); // { token, user: { id, username, role } }
let cart = store.get('cart', {});         // { [productId]: { id, name, price, stock, qty } }

const app = document.getElementById('app');
const navEl = document.getElementById('nav');

// Builds DOM safely: text is always added as text, never as HTML.
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid != null && kid !== false) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

const money = (n) => Number(n).toFixed(2);
const cartCount = () => Object.values(cart).reduce((sum, i) => sum + i.qty, 0);
const saveCart = () => { store.set('cart', cart); renderNav(); };

let toastTimer;
function toast(message) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session.token}`;
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && session && path !== '/auth/login') {
    logout();
    throw new Error('Please log in again');
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

function logout() {
  session = null;
  cart = {};
  store.del('session');
  store.del('cart');
  location.hash = '#/login';
  route();
}

// ---------- navigation ----------
const isStaff = () => !!session && session.user.role !== 'CUSTOMER';

function renderNav(active = location.hash.slice(1) || '/shop') {
  navEl.replaceChildren();
  navEl.append(el('span', { class: 'brand' }, 'Mobile Shop'));
  if (!session) return;
  const link = (path, label, extra) =>
    el('a', { href: `#${path}`, class: active === path ? 'active' : '' }, label, extra);
  const count = cartCount();
  const links = isStaff()
    ? staffLinks().map(([path, label]) => link(path, label))
    : [link('/shop', 'Shop'),
       link('/cart', 'Cart', count ? el('span', { class: 'badge' }, count) : null),
       link('/orders', 'My orders')];
  navEl.append(
    el('nav', {}, ...links,
      el('a', { href: '#/login', onclick: (e) => { e.preventDefault(); logout(); } }, 'Log out')),
    el('span', { class: 'who' }, `${session.user.username} (${session.user.role})`)
  );
}

const routes = {
  '/login': viewLogin,
  '/register': viewRegister,
  '/shop': viewShop,
  '/cart': viewCart,
  '/orders': viewOrders,
};

function route() {
  let path = location.hash.slice(1);
  const isPublic = path === '/login' || path === '/register';
  if (!session) {
    if (!isPublic) { location.hash = '#/login'; return; }
  } else {
    // customers see the shop, staff see the admin screens
    const staffPath = path === '/dashboard' || path.startsWith('/admin/');
    const home = isStaff() ? '/dashboard' : '/shop';
    if (!path || isPublic || staffPath !== isStaff()) {
      if (path !== home) { location.hash = `#${home}`; return; }
    }
    path = path || home;
  }
  app.classList.toggle('wide', isStaff());
  renderNav(path);
  if (path === '/dashboard') { viewDashboard(); return; }
  if (path.startsWith('/admin/')) { viewEntity(path.slice('/admin/'.length)); return; }
  (routes[path] || viewShop)();
}
window.addEventListener('hashchange', route);

// ---------- login / register ----------
function field(label, name, type = 'text', extra = {}) {
  return el('label', {}, label, el('input', { name, type, ...extra }));
}

function formView(title, fields, submitLabel, onSubmit, footer) {
  const message = el('p', { class: 'error', role: 'alert' });
  const button = el('button', { type: 'submit' }, submitLabel);
  const form = el('form', { class: 'card' }, el('h2', {}, title), ...fields, message, button, footer);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    message.textContent = '';
    button.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
    } catch (err) {
      message.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });
  app.replaceChildren(form);
}

async function doLogin(username, password) {
  const data = await api('/auth/login', { method: 'POST', body: { username, password } });
  session = { token: data.token, user: data.user };
  store.set('session', session);
  location.hash = isStaff() ? '#/dashboard' : '#/shop';
  route();
}

function viewLogin() {
  formView(
    'Log in',
    [field('Username', 'username', 'text', { required: true, autocomplete: 'username' }),
     field('Password', 'password', 'password', { required: true, autocomplete: 'current-password' })],
    'Log in',
    (v) => doLogin(v.username, v.password),
    el('p', { class: 'muted' }, 'New here? ', el('a', { href: '#/register' }, 'Create an account'))
  );
}

function viewRegister() {
  formView(
    'Create account',
    [field('Full name', 'customer_name', 'text', { required: true }),
     field('Username', 'username', 'text', { required: true, autocomplete: 'username' }),
     field('Password (6+ characters)', 'password', 'password', { required: true, minlength: 6, autocomplete: 'new-password' }),
     field('Phone', 'phone', 'tel'),
     field('Address', 'address')],
    'Sign up',
    async (v) => {
      await api('/auth/register', { method: 'POST', body: v });
      await doLogin(v.username, v.password);
    },
    el('p', { class: 'muted' }, 'Already have an account? ', el('a', { href: '#/login' }, 'Log in'))
  );
}

// ---------- shop ----------
function addToCart(p) {
  const current = cart[p.Product_ID];
  const qty = (current ? current.qty : 0) + 1;
  if (qty > p.Quantity) { toast(`Only ${p.Quantity} in stock`); return; }
  cart[p.Product_ID] = { id: p.Product_ID, name: p.Product_name, price: p.Price, stock: p.Quantity, qty };
  saveCart();
  toast('Added to cart');
}

function productCard(p) {
  const details = [p.Model, p.Color].filter(Boolean).join(' \u00b7 ');
  return el('article', { class: 'card product' },
    el('h3', {}, p.Product_name),
    details ? el('span', { class: 'muted' }, details) : null,
    el('span', { class: 'price' }, money(p.Price)),
    el('span', { class: 'muted' }, p.Quantity > 0 ? `${p.Quantity} in stock` : 'Out of stock'),
    el('button', { disabled: p.Quantity <= 0, onclick: () => addToCart(p) }, 'Add to cart'));
}

function viewShop() {
  const search = el('input', { type: 'search', class: 'search', placeholder: 'Search products...', 'aria-label': 'Search products' });
  const list = el('div', { class: 'grid' });
  app.replaceChildren(el('h2', {}, 'Products'), search, list);

  async function load() {
    list.replaceChildren(el('p', { class: 'muted' }, 'Loading...'));
    try {
      const items = await api(`/products?search=${encodeURIComponent(search.value.trim())}`);
      list.replaceChildren(...(items.length ? items.map(productCard) : [el('p', { class: 'muted' }, 'No products found.')]));
    } catch (err) {
      list.replaceChildren(el('p', { class: 'error' }, err.message));
    }
  }
  let timer;
  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 250); });
  load();
}

// ---------- cart ----------
function changeQty(item, delta) {
  const qty = item.qty + delta;
  if (qty <= 0) delete cart[item.id];
  else if (qty > item.stock) { toast(`Only ${item.stock} in stock`); return; }
  else item.qty = qty;
  saveCart();
  viewCart();
}

function viewCart() {
  const items = Object.values(cart);
  if (!items.length) {
    app.replaceChildren(el('h2', {}, 'Your cart'), el('p', { class: 'muted' }, 'Your cart is empty. ', el('a', { href: '#/shop' }, 'Go shopping')));
    return;
  }
  const total = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const message = el('p', { class: 'error', role: 'alert' });
  const order = el('button', { onclick: placeOrder }, 'Place order');

  async function placeOrder() {
    message.textContent = '';
    order.disabled = true;
    try {
      await api('/my/orders', {
        method: 'POST',
        body: { items: items.map((i) => ({ product_id: i.id, quantity: i.qty })) },
      });
      cart = {};
      saveCart();
      toast('Order placed!');
      location.hash = '#/orders';
    } catch (err) {
      message.textContent = err.message;
      order.disabled = false;
    }
  }

  app.replaceChildren(
    el('h2', {}, 'Your cart'),
    el('div', { class: 'card' },
      ...items.map((i) =>
        el('div', { class: 'row' },
          el('div', {}, el('strong', {}, i.name), el('div', { class: 'muted' }, `${money(i.price)} each`)),
          el('div', { class: 'qty' },
            el('button', { class: 'ghost small', 'aria-label': `Remove one ${i.name}`, onclick: () => changeQty(i, -1) }, '\u2212'),
            el('span', {}, i.qty),
            el('button', { class: 'ghost small', 'aria-label': `Add one ${i.name}`, onclick: () => changeQty(i, 1) }, '+'))))),
    el('div', { class: 'total' }, el('span', {}, 'Total'), el('span', {}, money(total))),
    message,
    order
  );
}

// ---------- my orders ----------
async function viewOrders() {
  app.replaceChildren(el('h2', {}, 'My orders'), el('p', { class: 'muted' }, 'Loading...'));
  try {
    const orders = await api('/my/orders');
    app.replaceChildren(
      el('h2', {}, 'My orders'),
      ...(orders.length
        ? orders.map((o) =>
            el('article', { class: 'card order' },
              el('div', { class: 'head' }, el('span', {}, `Order #${o.Order_ID}`), el('span', { class: `status ${o.Status}` }, o.Status)),
              el('div', { class: 'muted' }, String(o.Order_Date).slice(0, 10)),
              ...o.items.map((i) => el('div', { class: 'row' }, el('span', {}, `${i.Quantity} \u00d7 ${i.Product_name}`), el('span', {}, money(i.Price * i.Quantity)))),
              el('div', { class: 'total' }, el('span', {}, 'Total'), el('span', {}, money(o.Total_amount)))))
        : [el('p', { class: 'muted' }, 'No orders yet.')])
    );
  } catch (err) {
    app.replaceChildren(el('h2', {}, 'My orders'), el('p', { class: 'error' }, err.message));
  }
}

// ---------- start ----------
route();
