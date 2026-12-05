'use strict';
// Staff screens (like the old Oracle GUI): list, search, add, edit and delete for each table.
// ADMIN can change data. EMPLOYEE can only view (the server enforces this too).

const STATUS_OPTIONS = ['Pending', 'Processing', 'Delivered', 'Cancelled'];
const ROLE_OPTIONS = ['ADMIN', 'EMPLOYEE', 'CUSTOMER'];

// name = key sent to the API, col = key in the API answer, displayCol = what the table shows.
const ENTITIES = {
  products: {
    title: 'Products', api: '/products', idCol: 'Product_ID',
    fields: [
      { name: 'product_name', col: 'Product_name', label: 'Name', required: true },
      { name: 'color', col: 'Color', label: 'Color' },
      { name: 'model', col: 'Model', label: 'Model' },
      { name: 'price', col: 'Price', label: 'Price', type: 'number', min: 0, required: true, money: true },
    ],
    extraColumns: [{ col: 'Quantity', label: 'In stock' }],
    keepOnEdit: { user_id: 'User_ID' }, // the API wants the owner id again on update
  },
  stock: {
    title: 'Stock', api: '/stock', idCol: 'Stock_ID',
    fields: [
      { name: 'product_id', col: 'Product_ID', displayCol: 'Product_name', label: 'Product', type: 'select',
        source: { api: '/products', value: 'Product_ID', label: 'Product_name' }, required: true },
      { name: 'quantity', col: 'Quantity', label: 'Quantity', type: 'int', min: 0, required: true },
    ],
  },
  customers: {
    title: 'Customers', api: '/customers', idCol: 'Customer_ID',
    fields: [
      { name: 'customer_name', col: 'Customer_name', label: 'Name', required: true },
      { name: 'phone', col: 'C_phone', label: 'Phone', type: 'tel' },
      { name: 'address', col: 'C_address', label: 'Address' },
    ],
  },
  employees: {
    title: 'Employees', api: '/employees', idCol: 'Employee_ID',
    fields: [
      { name: 'employee_name', col: 'Employee_name', label: 'Name', required: true },
      { name: 'e_phone', col: 'E_phone', label: 'Phone', type: 'tel' },
      { name: 'e_salary', col: 'E_salary', label: 'Salary', type: 'number', min: 0, money: true },
    ],
  },
  orders: {
    title: 'Orders', api: '/orders', idCol: 'Order_ID',
    fields: [
      { name: 'customer_id', col: 'Customer_ID', displayCol: 'Customer_name', label: 'Customer', type: 'select',
        source: { api: '/customers', value: 'Customer_ID', label: 'Customer_name' }, required: true },
      { name: 'employee_id', col: 'Employee_ID', displayCol: 'Employee_name', label: 'Employee', type: 'select',
        source: { api: '/employees', value: 'Employee_ID', label: 'Employee_name' } },
      { name: 'total_amount', col: 'Total_amount', label: 'Total', type: 'number', min: 0, required: true, money: true },
      { name: 'order_date', col: 'Order_Date', label: 'Date', type: 'date' },
      { name: 'status', col: 'Status', label: 'Status', type: 'select', options: STATUS_OPTIONS, default: 'Pending', required: true },
    ],
  },
  users: {
    title: 'Users', api: '/users', idCol: 'User_ID', adminOnly: true,
    note: 'Passwords are stored encrypted, so nobody can read them. If a user forgot theirs, edit the user and press Generate to set a new one.',
    fields: [
      { name: 'username', col: 'Username', label: 'Username', required: true },
      { name: 'password', label: 'Password', type: 'password', generate: true, requiredOnCreate: true, hint: 'Leave blank to keep the current password' },
      { name: 'phone', col: 'Phone', label: 'Phone', type: 'tel', createOnly: true },
      { name: 'user_role', col: 'User_Role', label: 'Role', type: 'select', options: ROLE_OPTIONS, default: 'CUSTOMER', required: true },
    ],
  },
};

// Random password for the admin to hand to a user (no look-alike characters like 0/O or 1/l).
function randomPassword(length = 10) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const limit = 256 - (256 % chars.length); // skip values that would make some letters more likely
  let out = '';
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length))) {
      if (b < limit && out.length < length) out += chars[b % chars.length];
    }
  }
  return out;
}

function staffLinks() {
  const links = [['/dashboard', 'Dashboard']];
  for (const [key, cfg] of Object.entries(ENTITIES)) {
    if (cfg.adminOnly && session.user.role !== 'ADMIN') continue;
    links.push([`/admin/${key}`, cfg.title]);
  }
  return links;
}

// ---------- dashboard ----------
async function viewDashboard() {
  app.replaceChildren(el('h2', {}, 'Dashboard'), el('p', { class: 'muted' }, 'Loading...'));
  try {
    const counts = await api('/dashboard');
    const labels = { products: 'Products', users: 'Users', customers: 'Customers', employees: 'Employees', stock: 'Stock records', orders: 'Orders' };
    app.replaceChildren(
      el('h2', {}, 'Dashboard'),
      el('div', { class: 'stats' },
        ...Object.entries(labels).map(([key, label]) =>
          el('div', { class: 'card stat' }, el('strong', {}, counts[key]), el('span', { class: 'muted' }, label))))
    );
  } catch (err) {
    app.replaceChildren(el('h2', {}, 'Dashboard'), el('p', { class: 'error' }, err.message));
  }
}

// ---------- one screen for every table ----------
async function viewEntity(key) {
  const cfg = ENTITIES[key];
  if (!cfg || (cfg.adminOnly && session.user.role !== 'ADMIN')) {
    app.replaceChildren(el('h2', {}, 'Not found'));
    return;
  }
  const canEdit = session.user.role === 'ADMIN';
  let rows = [];
  let editing = null;
  const refs = {}; // options for select fields, loaded from the API

  const message = el('p', { class: 'error', role: 'alert' });
  const formBox = el('div');
  const search = el('input', { type: 'search', class: 'search', placeholder: `Search ${cfg.title.toLowerCase()}...`, 'aria-label': `Search ${cfg.title}` });
  const tableBox = el('div');
  app.replaceChildren(
    el('h2', {}, cfg.title),
    cfg.note ? el('p', { class: 'muted' }, cfg.note) : null,
    canEdit ? formBox : el('p', { class: 'muted' }, 'View only: only ADMIN can add, edit or delete.'),
    search, message, tableBox
  );

  async function reload() {
    rows = await api(cfg.api);
    renderTable();
  }

  function formatCell(field, value) {
    if (value === null || value === undefined) return '';
    if (field.money) return money(value);
    if (field.type === 'date') return String(value).slice(0, 10);
    return String(value);
  }

  function renderTable() {
    const q = search.value.trim().toLowerCase();
    const shown = q ? rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q))) : rows;
    const columns = [
      { label: 'ID', get: (r) => r[cfg.idCol] },
      ...cfg.fields.filter((f) => f.col).map((f) => ({ label: f.label, get: (r) => formatCell(f, r[f.displayCol || f.col]) })),
      ...(cfg.extraColumns || []).map((c) => ({ label: c.label, get: (r) => r[c.col] })),
    ];
    if (!shown.length) {
      tableBox.replaceChildren(el('p', { class: 'muted' }, 'No records found.'));
      return;
    }
    tableBox.replaceChildren(
      el('div', { class: 'table-wrap' },
        el('table', {},
          el('thead', {}, el('tr', {}, ...columns.map((c) => el('th', {}, c.label)), canEdit ? el('th', {}, 'Actions') : null)),
          el('tbody', {}, ...shown.map((r) =>
            el('tr', {},
              ...columns.map((c) => el('td', {}, c.get(r))),
              canEdit
                ? el('td', { class: 'actions' },
                    el('button', { class: 'ghost small', onclick: () => startEdit(r) }, 'Edit'),
                    el('button', { class: 'danger small', onclick: () => remove(r) }, 'Delete'))
                : null))))));
  }

  function inputFor(f, value) {
    if (f.type === 'select') {
      const options = f.options
        ? f.options.map((o) => [o, o])
        : (refs[f.name] || []).map((r) => [r[f.source.value], `${r[f.source.value]} - ${r[f.source.label]}`]);
      const select = el('select', { name: f.name, required: !!f.required },
        el('option', { value: '' }, f.required ? 'Select...' : 'None'),
        ...options.map(([v, label]) => el('option', { value: v }, label)));
      select.value = value ?? f.default ?? '';
      return select;
    }
    const type = f.type === 'int' ? 'number' : f.type || 'text';
    const input = el('input', {
      name: f.name, type, required: !!f.required || (f.requiredOnCreate && !editing),
      step: f.type === 'number' ? 'any' : f.type === 'int' ? '1' : null,
      min: f.min, value: f.type === 'password' || value == null ? null : f.type === 'date' ? String(value).slice(0, 10) : value,
      placeholder: f.type === 'password' && editing ? f.hint : null,
      autocomplete: f.type === 'password' ? 'new-password' : null,
    });
    if (!f.generate) return input;
    const generate = el('button', { type: 'button', class: 'ghost small', onclick: () => {
      input.type = 'text'; // show it, so the admin can copy it
      input.value = randomPassword();
      toast('New password filled in. Copy it, give it to the user, then press Save.');
    } }, 'Generate');
    return el('div', { class: 'pw-row' }, input, generate);
  }

  function renderForm() {
    const visible = cfg.fields.filter((f) => !(f.createOnly && editing));
    const form = el('form', { class: 'panel' },
      el('h3', {}, editing ? `Edit #${editing[cfg.idCol]}` : `Add ${cfg.title.toLowerCase().replace(/s$/, '')}`),
      el('div', { class: 'form-grid' },
        ...visible.map((f) => el('label', {}, f.label, inputFor(f, editing && f.col ? editing[f.col] : undefined)))),
      el('div', { class: 'form-actions' },
        el('button', { type: 'submit' }, editing ? 'Save changes' : 'Add'),
        editing ? el('button', { type: 'button', class: 'ghost', onclick: () => { editing = null; renderForm(); } }, 'Cancel') : null));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      message.textContent = '';
      const body = {};
      for (const f of visible) {
        const raw = form.elements[f.name].value;
        const numeric = f.type === 'number' || f.type === 'int' || (f.type === 'select' && f.source);
        body[f.name] = numeric ? (raw === '' ? null : Number(raw)) : raw;
      }
      if (editing && cfg.keepOnEdit) {
        for (const [name, col] of Object.entries(cfg.keepOnEdit)) body[name] = editing[col];
      }
      try {
        const result = await api(editing ? `${cfg.api}/${editing[cfg.idCol]}` : cfg.api, { method: editing ? 'PUT' : 'POST', body });
        toast(result.message || 'Saved');
        editing = null;
        renderForm();
        await reload();
      } catch (err) {
        message.textContent = err.message;
      }
    });
    formBox.replaceChildren(form);
  }

  function startEdit(row) {
    editing = row;
    message.textContent = '';
    renderForm();
    formBox.scrollIntoView({ block: 'start' });
  }

  async function remove(row) {
    if (!window.confirm(`Delete ${cfg.title.toLowerCase().replace(/s$/, '')} #${row[cfg.idCol]}?`)) return;
    message.textContent = '';
    try {
      const result = await api(`${cfg.api}/${row[cfg.idCol]}`, { method: 'DELETE' });
      toast(result.message || 'Deleted');
      if (editing && editing[cfg.idCol] === row[cfg.idCol]) { editing = null; renderForm(); }
      await reload();
    } catch (err) {
      message.textContent = err.message;
    }
  }

  search.addEventListener('input', renderTable);

  try {
    for (const f of cfg.fields) {
      if (f.source && canEdit) refs[f.name] = await api(f.source.api);
    }
    if (canEdit) renderForm();
    await reload();
  } catch (err) {
    message.textContent = err.message;
  }
}
