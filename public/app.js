// Central brand constant (easy to rename anytime)
const BRAND_NAME = 'KafePoint';
const CAFE_NAME = 'ChaGunjan';
const CAFE_SLUG = 'chagunjan';
const CAFE_MENU_PATH = `/cafes/${CAFE_SLUG}`;
// Keep the customer-facing menu small while the full catalog stays in the DBMS dataset.
const CUSTOMER_MENU_PRODUCT_IDS = new Set([1, 4, 8, 9, 25, 26, 28, 29, 30]);
const CUSTOMER_MENU_CATEGORIES = [
  { category_id: 'coffee', category_name: 'Coffee' },
  { category_id: 'tea', category_name: 'Tea' },
  { category_id: 'snacks', category_name: 'Snacks' }
];
const CUSTOMER_MENU_PRODUCT_CATEGORIES = new Map([
  [1, 'coffee'], [4, 'coffee'], [8, 'tea'], [9, 'tea'],
  [25, 'snacks'], [26, 'snacks'], [28, 'coffee'], [29, 'tea'], [30, 'tea']
]);

const state = {
  user: null,
  categories: [],
  products: [],
  selectedCategoryId: 'all',
  cart: [], // [{ product_id, product_name, price_bdt, quantity }]
  orders: [],
  selectedOrderId: null,
  authMode: 'login'
};

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------
async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3200);
}

function formatBDT(val) {
  return `৳${Number(val || 0).toFixed(2)}`;
}

function formatDate(dt) {
  return new Date(dt).toLocaleString('en-BD', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function isSameLocalDay(value, referenceDate) {
  const date = new Date(value);
  return date.getFullYear() === referenceDate.getFullYear()
    && date.getMonth() === referenceDate.getMonth()
    && date.getDate() === referenceDate.getDate();
}

function displayOrderStatus(status) {
  if (status === 'Ready') return 'Preparing';
  if (status === 'Completed') return 'Delivered';
  return status;
}

function canPlaceOrders() {
  return !state.user || state.user.role === 'customer';
}

// ----------------------------------------------------------------------------
// Auth & Navigation
// ----------------------------------------------------------------------------
function formatUserRole(role) {
  if (role === 'admin') return 'Admin';
  if (role === 'barista') return 'Barista';
  return 'Customer';
}

function renderRoleNavigation() {
  const isStaff = state.user && ['barista', 'admin'].includes(state.user.role);
  document.querySelector('[data-tab="menuTab"]').classList.toggle('hidden', isStaff);
  document.querySelector('[data-tab="trackTab"]').classList.toggle('hidden', isStaff);
  document.querySelector('[data-tab="staffTab"]').classList.toggle('hidden', !isStaff);
}

function completeSignIn(user) {
  const previousUser = state.user;
  if (previousUser && previousUser.role === 'customer' && user.role === 'customer'
    && Number(previousUser.user_id) !== Number(user.user_id)) {
    state.selectedOrderId = null;
  }
  state.user = user;
  document.getElementById('authModal').classList.add('hidden');
  onUserChanged();
  showToast(`Signed in as ${user.full_name}.`);
}

function renderAuthBar() {
  renderRoleNavigation();
  const bar = document.getElementById('authBar');
  if (!state.user) {
    bar.innerHTML = `<button class="primary-btn" id="openLoginBtn" type="button">Sign in</button>`;
    document.getElementById('openLoginBtn').onclick = openAuthModal;
    return;
  }

  bar.innerHTML = '';

  const accountBadge = document.createElement('span');
  accountBadge.className = 'auth-user-pill';
  accountBadge.title = state.user.email || state.user.full_name;

  const dot = document.createElement('span');
  dot.className = 'auth-status-dot';
  dot.setAttribute('aria-hidden', 'true');

  const nameEl = document.createElement('span');
  nameEl.className = 'auth-user-name';
  nameEl.textContent = state.user.full_name;

  const roleEl = document.createElement('span');
  roleEl.className = 'auth-user-role';
  roleEl.textContent = formatUserRole(state.user.role);

  accountBadge.append(dot, nameEl, roleEl);

  const switchBtn = document.createElement('button');
  switchBtn.className = 'ghost-btn';
  switchBtn.id = 'switchAccountBtn';
  switchBtn.type = 'button';
  switchBtn.textContent = 'Switch account';
  switchBtn.onclick = openAuthModal;

  const logoutBtn = document.createElement('button');
  logoutBtn.className = 'ghost-btn';
  logoutBtn.id = 'logoutBtn';
  logoutBtn.type = 'button';
  logoutBtn.textContent = 'Sign out';
  logoutBtn.onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.orders = [];
    state.selectedOrderId = null;
    renderAuthBar();
    renderOrdersList();
    renderStaffPanel();
    renderOrderingAccess();
    loadMenu();
    activateTab('menuTab');
    showToast('Signed out.');
  };

  bar.append(accountBadge, switchBtn, logoutBtn);
}

async function openAuthModal() {
  document.getElementById('authModal').classList.remove('hidden');
  const currentBanner = document.getElementById('currentAccountBanner');
  if (state.user) {
    currentBanner.textContent = `Signed in as ${state.user.full_name} (${formatUserRole(state.user.role)})`;
    currentBanner.classList.remove('hidden');
  } else {
    currentBanner.textContent = '';
    currentBanner.classList.add('hidden');
  }

  const demoWrap = document.getElementById('demoButtons');
  const demoCodeEntry = document.getElementById('demoCodeEntry');
  const demoAccessCode = document.getElementById('demoAccessCode');
  const demoCodePrompt = document.getElementById('demoCodePrompt');
  let selectedDemoId = null;
  demoCodeEntry.classList.add('hidden');
  demoAccessCode.value = '';
  document.getElementById('authPassword').value = '';
  try {
    const { users: demos, passwordRequired } = await api('/api/demo-users');
    demoWrap.innerHTML = demos.map(u => {
      const roleLabel = u.role === 'admin' ? 'Admin' : 'Customer';
      const displayName = u.role === 'admin' ? u.full_name : u.full_name.split(' ')[0];
      const isCurrent = state.user && Number(state.user.user_id) === Number(u.user_id);
      return `
        <button type="button" class="small-btn ${isCurrent ? 'active-demo' : ''}" data-demo-id="${u.user_id}" ${isCurrent ? 'aria-current="true"' : ''}>
          ${isCurrent ? '✓ ' : ''}${roleLabel}: ${displayName}
        </button>
      `;
    }).join('');
    demoWrap.querySelectorAll('button').forEach(btn => {
      btn.onclick = async () => {
        if (passwordRequired) {
          selectedDemoId = btn.dataset.demoId;
          demoCodePrompt.textContent = `Enter the demo access code to continue as ${btn.textContent.replace(/^✓\s*/, '').trim()}.`;
          demoCodeEntry.classList.remove('hidden');
          demoAccessCode.focus();
          return;
        }

        try {
          const { user } = await api('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ demoUserId: btn.dataset.demoId })
          });
          completeSignIn(user);
        } catch (err) {
          showToast(err.message);
        }
      };
    });
    document.getElementById('cancelDemoCode').onclick = () => {
      selectedDemoId = null;
      demoAccessCode.value = '';
      demoCodeEntry.classList.add('hidden');
    };
    demoCodeEntry.onsubmit = async event => {
      event.preventDefault();
      if (!selectedDemoId) return;
      try {
        const { user } = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            demoUserId: selectedDemoId,
            demoPassword: demoAccessCode.value
          })
        });
        demoAccessCode.value = '';
        completeSignIn(user);
      } catch (err) {
        showToast(err.message);
        demoAccessCode.focus();
        demoAccessCode.select();
      }
    };
  } catch (err) {
    demoWrap.innerHTML = `<span class="empty-note">${err.message}</span>`;
  }
}

function setupAuthForm() {
  const modal = document.getElementById('authModal');
  document.getElementById('closeAuthModal').onclick = () => modal.classList.add('hidden');

  document.getElementById('toggleAuthMode').onclick = () => {
    state.authMode = state.authMode === 'login' ? 'register' : 'login';
    const isReg = state.authMode === 'register';
    document.getElementById('registerFields').classList.toggle('hidden', !isReg);
    document.getElementById('authModalTitle').textContent = isReg ? `Join ${BRAND_NAME}` : `Sign In to ${BRAND_NAME}`;
    document.getElementById('authSubmitBtn').textContent = isReg ? 'Create Account' : 'Sign In';
    document.getElementById('authSwitchText').textContent = isReg ? 'Already have an account?' : 'New at the café?';
    document.getElementById('toggleAuthMode').textContent = isReg ? 'Sign in instead' : 'Create customer account';
  };

  document.getElementById('authForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const email = document.getElementById('authEmail').value;
      const password = document.getElementById('authPassword').value;
      let res;
      if (state.authMode === 'register') {
        const full_name = document.getElementById('authName').value;
        const phone = document.getElementById('authPhone').value;
        res = await api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ full_name, email, phone, password })
        });
      } else {
        res = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });
      }
      completeSignIn(res.user);
    } catch (err) {
      showToast(err.message);
    }
  };
}

function setupTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');

      if (btn.dataset.tab === 'trackTab') loadMyOrders();
      if (btn.dataset.tab === 'staffTab') renderStaffPanel();
    };
  });
}

function activateTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    if (active) document.getElementById(tabId).classList.add('active');
  });
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === tabId);
  });
  if (tabId === 'trackTab') loadMyOrders();
  if (tabId === 'staffTab') renderStaffPanel();
}

// ----------------------------------------------------------------------------
// Tab 1: Menu & Cart
// ----------------------------------------------------------------------------
async function loadMenu() {
  try {
    const prods = await api('/api/products');
    state.products = prods
      .filter(p => CUSTOMER_MENU_PRODUCT_IDS.has(Number(p.product_id)))
      .map(p => {
        const categoryId = CUSTOMER_MENU_PRODUCT_CATEGORIES.get(Number(p.product_id));
        const category = CUSTOMER_MENU_CATEGORIES.find(c => c.category_id === categoryId);
        return { ...p, menu_category_id: categoryId, menu_category_name: category.category_name };
      });
    state.categories = CUSTOMER_MENU_CATEGORIES;
    renderCategoryChips();
    renderProducts();
  } catch (err) {
    document.getElementById('productGrid').innerHTML =
      `<p class="empty-note">Database connection error: ${err.message}</p>`;
  }
}

function renderCategoryChips() {
  const wrap = document.getElementById('categoryChips');
  const chips = [{ category_id: 'all', category_name: 'All' }, ...state.categories];
  wrap.innerHTML = chips.map(c => `
    <button type="button" class="chip ${String(state.selectedCategoryId) === String(c.category_id) ? 'active' : ''}"
      data-cat="${c.category_id}">${c.category_name}</button>
  `).join('');

  wrap.querySelectorAll('.chip').forEach(btn => {
    btn.onclick = () => {
      state.selectedCategoryId = btn.dataset.cat;
      renderCategoryChips();
      renderProducts();
    };
  });
}

function renderProducts() {
  const grid = document.getElementById('productGrid');
  const canOrder = canPlaceOrders();
  const list = state.selectedCategoryId === 'all'
    ? state.products
    : state.products.filter(p => p.menu_category_id === state.selectedCategoryId);

  if (!list.length) {
    grid.innerHTML = `<p class="empty-note">No items in this category.</p>`;
    return;
  }

  grid.innerHTML = list.map(p => {
    const reviewCount = Number(p.review_count);
    const reviewLabel = reviewCount
      ? `★ ${Number(p.avg_rating).toFixed(1)} · ${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'}`
      : 'No reviews';
    return `
    <article class="product-card">
      <div>
        <span class="product-cat">${p.menu_category_name}</span>
        <h3 class="product-title">${p.product_name}</h3>
        <p class="product-desc">${p.description}</p>
      </div>
      <div>
        <div class="product-meta">
          <span class="price">${formatBDT(p.price_bdt)}</span>
          <button type="button" class="text-btn" data-rev-id="${p.product_id}" data-rev-name="${p.product_name}">
            ${reviewLabel}
          </button>
        </div>
        <div class="product-meta product-actions">
          ${canOrder ? `<button type="button" class="primary-btn" data-add-id="${p.product_id}" ${p.track_stock && p.stock_qty <= 0 ? 'disabled' : ''}>
            ${!p.track_stock || p.stock_qty > 0 ? 'Add to order' : 'Sold out'}
          </button>` : ''}
        </div>
      </div>
    </article>
  `;
  }).join('');

  grid.querySelectorAll('[data-add-id]').forEach(btn => {
    btn.onclick = () => addToCart(Number(btn.dataset.addId));
  });

  grid.querySelectorAll('[data-rev-id]').forEach(btn => {
    btn.onclick = () => openProductReviews(Number(btn.dataset.revId), btn.dataset.revName);
  });
}

async function openProductReviews(productId, productName) {
  const modal = document.getElementById('reviewsModal');
  document.getElementById('reviewsModalTitle').textContent = `Reviews — ${productName}`;
  const body = document.getElementById('reviewsModalBody');
  body.innerHTML = '<p class="empty-note">Loading reviews...</p>';
  modal.classList.remove('hidden');

  const rows = await api(`/api/products/${productId}/reviews`);
  body.innerHTML = rows.length
    ? rows.map(r => `
        <div class="review-box">
          <strong>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</strong> · ${r.customer_name}
          <p class="review-text">${r.comment}</p>
          <small class="empty-note">${formatDate(r.created_at)}</small>
        </div>
      `).join('')
    : '<p class="empty-note">No verified reviews yet for this item.</p>';
}

function addToCart(productId) {
  if (!canPlaceOrders()) {
    return showToast('Only customer accounts can place orders.');
  }
  const prod = state.products.find(p => p.product_id === productId);
  if (!prod) return;
  const existing = state.cart.find(c => c.product_id === productId);
  if (existing) {
    if (prod.track_stock && existing.quantity >= prod.stock_qty) return showToast('Reached available stock limit.');
    existing.quantity += 1;
  } else {
    state.cart.push({
      product_id: prod.product_id,
      product_name: prod.product_name,
      price_bdt: Number(prod.price_bdt),
      quantity: 1
    });
  }
  renderCart();
}

function renderCart() {
  const wrap = document.getElementById('cartItems');
  if (!state.cart.length) {
    wrap.innerHTML = `<p class="empty-note">Tap any drink or snack to start an order.</p>`;
    document.getElementById('cartTotal').textContent = '৳0.00';
    return;
  }

  let total = 0;
  wrap.innerHTML = state.cart.map((item, idx) => {
    total += item.price_bdt * item.quantity;
    return `
      <div class="cart-row">
        <div>
          <strong>${item.product_name}</strong><br />
          <small class="empty-note">${formatBDT(item.price_bdt)} each</small>
        </div>
        <div class="qty-controls">
          <button type="button" class="small-btn" data-dec="${idx}">-</button>
          <span>${item.quantity}</span>
          <button type="button" class="small-btn" data-inc="${idx}">+</button>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('cartTotal').textContent = formatBDT(total);

  wrap.querySelectorAll('[data-dec]').forEach(b => {
    b.onclick = () => {
      const i = Number(b.dataset.dec);
      state.cart[i].quantity -= 1;
      if (state.cart[i].quantity <= 0) state.cart.splice(i, 1);
      renderCart();
    };
  });
  wrap.querySelectorAll('[data-inc]').forEach(b => {
    b.onclick = () => {
      const i = Number(b.dataset.inc);
      const prod = state.products.find(p => p.product_id === state.cart[i].product_id);
      if (prod && prod.track_stock && state.cart[i].quantity >= prod.stock_qty) {
        return showToast('Reached available stock limit.');
      }
      state.cart[i].quantity += 1;
      renderCart();
    };
  });
}

function renderOrderingAccess() {
  const canOrder = canPlaceOrders();
  const cartAccountNote = document.getElementById('cartAccountNote');
  if (state.user && canOrder) {
    cartAccountNote.textContent = `Ordering as ${state.user.full_name}`;
    cartAccountNote.classList.remove('hidden');
  } else {
    cartAccountNote.textContent = '';
    cartAccountNote.classList.add('hidden');
  }
  document.getElementById('orderUnavailableNote').classList.toggle('hidden', canOrder);
  document.getElementById('cartItems').classList.toggle('hidden', !canOrder);
  document.querySelector('.cart-total-row').classList.toggle('hidden', !canOrder);
  document.getElementById('checkoutForm').classList.toggle('hidden', !canOrder);
}

function setupCheckout() {
  const serviceSel = document.getElementById('serviceType');
  const paySel = document.getElementById('paymentMethod');

  serviceSel.onchange = () => {
    document.getElementById('tableWrap').classList.toggle('hidden', serviceSel.value !== 'Dine-In');
  };
  paySel.onchange = () => {
    document.getElementById('trxWrap').classList.toggle('hidden', paySel.value === 'Cash at Counter');
  };

  document.getElementById('checkoutForm').onsubmit = async (e) => {
    e.preventDefault();
    if (!canPlaceOrders()) {
      return showToast('Only customer accounts can place orders.');
    }
    if (!state.user) {
      openAuthModal();
      return showToast('Please sign in first to place an order.');
    }
    if (!state.cart.length) return showToast('Add at least one item to your tray.');

    try {
      const payload = {
        service_type: serviceSel.value,
        table_number: document.getElementById('tableNumber').value,
        payment_method: paySel.value,
        trx_reference: document.getElementById('trxReference').value,
        special_note: [
          `Sugar preference: ${document.getElementById('sugarPreference').value}`,
          document.getElementById('specialNote').value.trim()
        ].filter(Boolean).join('; '),
        items: state.cart.map(c => ({ product_id: c.product_id, quantity: c.quantity }))
      };
      const res = await api('/api/orders', { method: 'POST', body: JSON.stringify(payload) });
      state.cart = [];
      state.selectedOrderId = res.order_id;
      renderCart();
      await loadMenu();
      showToast(`Order ${res.token_number} placed!`);
      document.querySelector('[data-tab="trackTab"]').click();
    } catch (err) {
      showToast(err.message);
    }
  };
}

// ----------------------------------------------------------------------------
// Tab 2: Live Order Tracker & Verified Reviews
// ----------------------------------------------------------------------------
async function loadMyOrders() {
  const ordersAccountNote = document.getElementById('ordersAccountNote');
  if (!state.user) {
    ordersAccountNote.textContent = '';
    ordersAccountNote.classList.add('hidden');
    document.getElementById('myOrdersList').innerHTML =
      `<p class="empty-note">Sign in to track your orders and submit verified reviews.</p>`;
    document.getElementById('orderDetailCard').innerHTML =
      `<p class="empty-note">No account signed in.</p>`;
    return;
  }

  ordersAccountNote.textContent = `Signed in as ${state.user.full_name} (${state.user.email})`;
  ordersAccountNote.classList.remove('hidden');

  state.orders = await api('/api/orders');
  renderOrdersList();
  if (state.orders.length) {
    const targetId = state.selectedOrderId && state.orders.some(o => o.order_id === state.selectedOrderId)
      ? state.selectedOrderId
      : state.orders[0].order_id;
    selectOrder(targetId);
  } else {
    document.getElementById('orderDetailCard').innerHTML =
      `<p class="empty-note">You have no orders yet.</p>`;
  }
}

function renderOrdersList() {
  const ordersAccountNote = document.getElementById('ordersAccountNote');
  if (!state.user) {
    ordersAccountNote.textContent = '';
    ordersAccountNote.classList.add('hidden');
  }
  const wrap = document.getElementById('myOrdersList');
  if (!state.orders.length) {
    wrap.innerHTML = `<p class="empty-note">No orders found.</p>`;
    return;
  }
  const today = new Date();
  const todayOrders = state.orders.filter(order => isSameLocalDay(order.created_at, today));
  const olderOrders = state.orders.filter(order => !isSameLocalDay(order.created_at, today));
  const renderOrders = orders => orders.map(o => `
    <button type="button" class="order-item-card ${o.order_id === state.selectedOrderId ? 'selected' : ''}" data-oid="${o.order_id}">
      <span class="product-meta">
        <strong>${o.token_number}</strong>
        <span class="badge ${displayOrderStatus(o.current_status)}">${displayOrderStatus(o.current_status)}</span>
      </span>
      <small class="empty-note">
        ${o.service_type}${o.table_number ? ` (${o.table_number})` : ''} · ${formatBDT(o.total_amount)} · ${formatDate(o.created_at)}
      </small>
      ${o.item_summary ? `<small class="empty-note order-items-summary">${o.item_summary}</small>` : ''}
    </button>
  `).join('');
  const selectedOrderIsOlder = olderOrders.some(order => order.order_id === state.selectedOrderId);

  wrap.innerHTML = `
    <h3 class="queue-section-title">Today's orders</h3>
    ${todayOrders.length
      ? renderOrders(todayOrders)
      : '<p class="empty-note">No orders placed today.</p>'}
    ${olderOrders.length ? `
      <details class="older-orders" ${selectedOrderIsOlder ? 'open' : ''}>
        <summary>Previous orders (${olderOrders.length})</summary>
        <div class="order-list">${renderOrders(olderOrders)}</div>
      </details>
    ` : ''}
  `;

  wrap.querySelectorAll('[data-oid]').forEach(card => {
    card.onclick = () => selectOrder(Number(card.dataset.oid));
  });
}

async function selectOrder(orderId) {
  state.selectedOrderId = orderId;
  renderOrdersList();

  const detail = await api(`/api/orders/${orderId}`);
  const { order, items, tracking } = detail;
  const stages = ['Placed', 'Preparing', 'Delivered'];
  const activeIdx = stages.indexOf(displayOrderStatus(order.current_status));

  const card = document.getElementById('orderDetailCard');
  card.innerHTML = `
    <div class="section-head">
      <div>
        <h2>${order.token_number} · <span class="badge ${displayOrderStatus(order.current_status)}">${displayOrderStatus(order.current_status)}</span></h2>
        <small class="empty-note">
          ${order.service_type}${order.table_number ? ` (${order.table_number})` : ''} ·
          ${order.payment_method} (${order.payment_status})
        </small>
      </div>
      ${order.current_status === 'Placed'
        ? `<button type="button" class="ghost-btn" id="cancelMyOrderBtn">Cancel Order</button>`
        : ''}
    </div>

    ${order.current_status !== 'Cancelled' ? `
      <div class="steps-bar">
        ${stages.map((st, i) => `<div class="step-pill ${i <= activeIdx ? 'done' : ''}">${st}</div>`).join('')}
      </div>
    ` : '<p class="badge Cancelled">This order was cancelled and stock was restored.</p>'}

    <h3>Items &amp; Verified Reviews</h3>
    ${items.map(it => `
      <div class="review-box">
        <div class="product-meta">
          <span><strong>${it.product_name}</strong> × ${it.quantity}</span>
          <span>${formatBDT(it.unit_price * it.quantity)}</span>
        </div>
        ${order.current_status === 'Completed' ? (
          it.already_reviewed
            ? '<small class="empty-note">✓ Verified review submitted</small>'
            : `<form class="review-form" data-prod-id="${it.product_id}">
                 <label class="review-rating">Your rating
                   <select name="rating" aria-label="Your star rating">
                   <option value="5">5 ★</option>
                   <option value="4">4 ★</option>
                   <option value="3">3 ★</option>
                   <option value="2">2 ★</option>
                   <option value="1">1 ★</option>
                   </select>
                 </label>
                 <label class="review-comment">Review
                   <input type="text" name="comment" placeholder="How was your ${it.product_name}?" required />
                 </label>
                 <button type="submit" class="small-btn">Post Review</button>
               </form>`
        ) : '<small class="empty-note">Review unlocks once order is Delivered.</small>'}
      </div>
    `).join('')}

    <h3 class="timeline-heading">Order timeline</h3>
    <ul class="timeline">
      ${tracking.map(t => `
        <li>
          <strong>${t.status_stage === 'Ready' ? 'Prepared' : displayOrderStatus(t.status_stage)}</strong> — ${t.note}
          <small>${formatDate(t.updated_at)}</small>
        </li>
      `).join('')}
    </ul>
  `;

  const cancelBtn = document.getElementById('cancelMyOrderBtn');
  if (cancelBtn) {
    cancelBtn.onclick = async () => {
      if (!window.confirm('Cancel this order? Stock will be restored and paid amounts refunded.')) return;

      try {
        await api(`/api/orders/${order.order_id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'Cancelled' })
        });
        showToast('Order cancelled and stock restored.');
        await loadMenu();
        await loadMyOrders();
      } catch (err) {
        showToast(err.message);
      }
    };
  }

  card.querySelectorAll('.review-form').forEach(form => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api('/api/reviews', {
          method: 'POST',
          body: JSON.stringify({
            order_id: order.order_id,
            product_id: Number(form.dataset.prodId),
            rating: Number(form.rating.value),
            comment: form.comment.value
          })
        });
        showToast('Verified review posted!');
        await loadMenu();
        await selectOrder(order.order_id);
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

// ----------------------------------------------------------------------------
// Tab 3: Barista Queue, Stock Manager & EP4 SQL Analytics
// ----------------------------------------------------------------------------
async function renderStaffPanel() {
  const guard = document.getElementById('staffGuard');
  const content = document.getElementById('staffContent');
  const staffAccountNote = document.getElementById('staffAccountNote');
  const isStaff = state.user && ['barista', 'admin'].includes(state.user.role);

  guard.classList.toggle('hidden', isStaff);
  content.classList.toggle('hidden', !isStaff);

  if (!isStaff) {
    staffAccountNote.textContent = '';
    staffAccountNote.classList.add('hidden');
    guard.innerHTML = `
      <h2>Café Staff Workspace</h2>
      <p class="empty-note">Sign in as ChaGunjan to confirm orders, update the menu, and view café insights.</p>
      <button type="button" class="primary-btn" id="staffLoginPromptBtn">Sign In / Switch Account</button>
    `;
    document.getElementById('staffLoginPromptBtn').onclick = openAuthModal;
    return;
  }

  staffAccountNote.textContent = `Signed in as ${state.user.full_name} (${formatUserRole(state.user.role)})`;
  staffAccountNote.classList.remove('hidden');

  document.querySelectorAll('.staff-nav-btn').forEach(button => {
    button.onclick = () => activateStaffView(button.dataset.staffView);
  });
  const activeView = document.querySelector('.staff-nav-btn.active')?.dataset.staffView || 'orders';
  await activateStaffView(activeView);
}

async function activateStaffView(viewName) {
  const views = {
    orders: { panelId: 'staffOrdersView', load: loadBaristaQueue },
    menu: { panelId: 'staffMenuView', load: loadStockTable },
    insights: { panelId: 'staffInsightsView', load: loadAnalytics }
  };
  const selectedView = views[viewName];
  if (!selectedView) return;

  document.querySelectorAll('.staff-nav-btn').forEach(button => {
    const active = button.dataset.staffView === viewName;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('.staff-view').forEach(panel => {
    panel.classList.toggle('active', panel.id === selectedView.panelId);
  });

  try {
    await selectedView.load();
  } catch (err) {
    showToast(err.message);
  }
}

async function loadBaristaQueue() {
  const allOrders = await api('/api/orders?scope=all');
  const orders = allOrders.filter(o => ['Placed', 'Preparing', 'Ready'].includes(o.current_status));
  const nextMap = { Placed: 'Preparing', Preparing: 'Completed', Ready: 'Completed' };
  const wrap = document.getElementById('baristaQueue');
  const today = new Date();
  const todayOrders = [];
  const olderOrders = [];

  orders.forEach(order => {
    (isSameLocalDay(order.created_at, today) ? todayOrders : olderOrders).push(order);
  });

  const renderOrders = list => list.map(o => {
    const nextStage = nextMap[o.current_status];
    return `
      <div class="order-item-card queue-order-card">
        <div class="product-meta">
          <strong>${o.token_number} · ${o.customer_name}</strong>
          <span class="badge ${displayOrderStatus(o.current_status)}">${displayOrderStatus(o.current_status)}</span>
        </div>
        <small class="empty-note">
          ${o.service_type}${o.table_number ? ` (${o.table_number})` : ''} · ${formatBDT(o.total_amount)} ·
          ${o.payment_method} (${o.payment_status})
          ${o.special_note ? ` · Note: "${o.special_note}"` : ''}
        </small>
        <small class="empty-note">Placed ${formatDate(o.created_at)}</small>
        ${o.item_summary ? `<small class="empty-note order-items-summary">${o.item_summary}</small>` : ''}
        <div class="order-actions">
          ${nextStage ? `<button type="button" class="primary-btn" data-adv="${o.order_id}" data-next="${nextStage}">${o.current_status === 'Placed' ? 'Confirm & Start Preparing' : 'Mark Delivered'}</button>` : ''}
          ${['Placed', 'Preparing', 'Ready'].includes(o.current_status)
            ? `<button type="button" class="ghost-btn" data-adv="${o.order_id}" data-next="Cancelled">Cancel</button>`
            : ''}
        </div>
      </div>
    `;
  }).join('');

  wrap.innerHTML = `
    <h3 class="queue-section-title">Today's orders</h3>
    ${todayOrders.length
      ? renderOrders(todayOrders)
      : '<p class="empty-note">No orders placed today.</p>'}
    ${olderOrders.length ? `
      <details class="older-orders">
        <summary>Older active orders (${olderOrders.length})</summary>
        <div class="queue-list">${renderOrders(olderOrders)}</div>
      </details>
    ` : ''}
  `;

  wrap.querySelectorAll('[data-adv]').forEach(btn => {
    btn.onclick = async () => {
      if (btn.dataset.next === 'Cancelled'
        && !window.confirm('Cancel this order? Stock will be restored and paid amounts refunded.')) {
        return;
      }

      try {
        await api(`/api/orders/${btn.dataset.adv}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: btn.dataset.next })
        });
        showToast(btn.dataset.next === 'Completed'
          ? 'Order marked delivered. Switch to the customer account to leave a review.'
          : `Order updated to ${btn.dataset.next}`);
        await Promise.all([loadBaristaQueue(), loadMenu()]);
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

async function loadStockTable() {
  const products = await api('/api/products?includeUnavailable=1');
  const menuProducts = products.filter(product =>
    CUSTOMER_MENU_PRODUCT_IDS.has(Number(product.product_id))
  );

  document.getElementById('stockTableWrap').innerHTML = `
    <table class="inventory-table">
      <thead><tr><th>Item</th><th>Price</th><th>Stock</th><th>Available</th><th></th></tr></thead>
      <tbody>
        ${menuProducts.map(p => `
          <tr>
            <td>${p.product_name}</td>
            <td>${formatBDT(p.price_bdt)}</td>
            <td>
              <div class="inventory-stock-controls">
                <label>
                  <input type="checkbox" id="track-${p.product_id}" ${p.track_stock ? 'checked' : ''} />
                  Track stock
                </label>
                <input class="stock-input ${p.track_stock ? '' : 'hidden'}" type="number" min="0" value="${p.stock_qty}" id="stk-${p.product_id}" aria-label="Stock quantity for ${p.product_name}" />
                <span class="empty-note ${p.track_stock ? 'hidden' : ''}" id="untracked-${p.product_id}">Not tracked</span>
              </div>
            </td>
            <td><label class="inventory-availability"><input type="checkbox" id="avail-${p.product_id}" ${p.is_available ? 'checked' : ''} /> Available to order</label></td>
            <td><button type="button" class="small-btn" data-save-prod="${p.product_id}">Save</button></td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  menuProducts.forEach(product => {
    const trackingCheckbox = document.getElementById(`track-${product.product_id}`);
    trackingCheckbox.onchange = () => {
      document.getElementById(`stk-${product.product_id}`).classList.toggle('hidden', !trackingCheckbox.checked);
      document.getElementById(`untracked-${product.product_id}`).classList.toggle('hidden', trackingCheckbox.checked);
    };
  });

  document.querySelectorAll('[data-save-prod]').forEach(btn => {
    btn.onclick = async () => {
      try {
        const id = btn.dataset.saveProd;
        await api(`/api/products/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            stock_qty: Number(document.getElementById(`stk-${id}`).value),
            track_stock: document.getElementById(`track-${id}`).checked,
            is_available: document.getElementById(`avail-${id}`).checked
          })
        });
        showToast('Inventory updated.');
        loadMenu();
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

async function loadAnalytics() {
  const { kpis, categoryPerformance, timePatterns } = await api('/api/analytics');
  document.getElementById('kpiRow').innerHTML = `
    <div class="kpi-box"><span>Delivered Orders</span><strong>${kpis.completed_orders}</strong></div>
    <div class="kpi-box"><span>Delivered Revenue</span><strong>${formatBDT(kpis.total_revenue_bdt)}</strong></div>
    <div class="kpi-box"><span>Avg Verified Rating</span><strong>★ ${kpis.overall_avg_rating}</strong></div>
    <div class="kpi-box"><span>Active Queue</span><strong>${kpis.active_queue_count}</strong></div>
  `;

  document.getElementById('catAnalyticsWrap').innerHTML = `
    <table>
      <thead><tr><th>Category</th><th>Units</th><th>Revenue</th><th>Avg ★</th></tr></thead>
      <tbody>
        ${categoryPerformance.map(r => `
          <tr>
            <td>${r.category_name}</td>
            <td>${r.units_sold}</td>
            <td>${formatBDT(r.category_revenue_bdt)}</td>
            <td>${r.avg_rating > 0 ? `${r.avg_rating} (${r.verified_reviews})` : '—'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  document.getElementById('timeAnalyticsWrap').innerHTML = `
    <table>
      <thead><tr><th>Time Window</th><th>Service</th><th>Orders</th><th>Avg Ticket</th></tr></thead>
      <tbody>
        ${timePatterns.map(r => `
          <tr>
            <td>${r.time_window}</td>
            <td>${r.service_type}</td>
            <td>${r.completed_orders}</td>
            <td>${formatBDT(r.avg_order_value_bdt)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function onUserChanged() {
  const wasInStaffWorkspace = document.getElementById('staffTab').classList.contains('active');
  renderAuthBar();
  if (state.user && !canPlaceOrders()) {
    state.cart = [];
    renderCart();
  }
  renderOrderingAccess();
  renderProducts();
  loadMenu();
  if (state.user && ['admin', 'barista'].includes(state.user.role)) {
    activateTab('staffTab');
  } else if (state.user && (state.selectedOrderId || wasInStaffWorkspace)) {
    activateTab('trackTab');
  } else {
    loadMyOrders();
  }
}

// ----------------------------------------------------------------------------
// Initialize App
// ----------------------------------------------------------------------------
async function init() {
  document.getElementById('brandTitle').textContent = BRAND_NAME;
  document.title = `${CAFE_NAME} menu | ${BRAND_NAME}`;
  const canonicalLink = document.querySelector('link[rel="canonical"]');
  if (canonicalLink) canonicalLink.href = new URL(CAFE_MENU_PATH, window.location.origin).href;
  document.querySelectorAll('[data-cafe-name]').forEach(element => {
    element.textContent = CAFE_NAME;
  });
  document.getElementById('closeReviewsModal').onclick = () =>
    document.getElementById('reviewsModal').classList.add('hidden');

  setupTabs();
  setupAuthForm();
  setupCheckout();

  document.getElementById('refreshOrdersBtn').onclick = loadMyOrders;
  document.getElementById('refreshStaffBtn').onclick = loadBaristaQueue;
  document.getElementById('refreshAnalyticsBtn').onclick = loadAnalytics;

  try {
    const { user } = await api('/api/auth/me');
    state.user = user;
  } catch (_) {}

  onUserChanged();
}

init();
