const BRAND_NAME = 'KafePoint';
const MENU_CATEGORIES = ['Coffee', 'Tea', 'Snacks'];
// Keep the customer menu focused on 9 items while the full coursework catalog stays in MySQL.
const MENU_PRODUCT_CATEGORY = {
  1: 'Coffee',
  4: 'Coffee',
  28: 'Coffee',
  8: 'Tea',
  9: 'Tea',
  29: 'Tea',
  30: 'Tea',
  25: 'Snacks',
  26: 'Snacks'
};

const state = {
  user: null,
  products: [],
  selectedCategory: 'All',
  cart: [], // [{ product_id, product_name, price_bdt, quantity }]
  orders: [],
  selectedOrderId: null,
  authMode: 'login',
  pendingDemoUserId: null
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

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function setNote(id, text) {
  const el = document.getElementById(id);
  el.textContent = text || '';
  el.classList.toggle('hidden', !text);
}

function formatBDT(val) {
  return `৳${Number(val || 0).toFixed(2)}`;
}

function formatDate(dt) {
  return new Date(dt).toLocaleString('en-BD', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function isSameLocalDay(value, refDate) {
  const d = new Date(value);
  return d.getFullYear() === refDate.getFullYear()
    && d.getMonth() === refDate.getMonth()
    && d.getDate() === refDate.getDate();
}

function displayStatus(status) {
  if (status === 'Ready') return 'Preparing';
  if (status === 'Completed') return 'Delivered';
  return status;
}

function formatUserRole(role) {
  if (role === 'admin') return 'Admin';
  if (role === 'barista') return 'Barista';
  return 'Customer';
}

function isStaffUser() {
  return Boolean(state.user && (state.user.role === 'barista' || state.user.role === 'admin'));
}

function canPlaceOrders() {
  return !state.user || state.user.role === 'customer';
}

function renderDayGroupedOrders(container, orders, emptyMessage, olderSummaryLabel, renderItem) {
  if (!orders.length) {
    container.innerHTML = `<p class="empty-note">${esc(emptyMessage)}</p>`;
    return;
  }

  const today = new Date();
  const todayOrders = orders.filter(o => isSameLocalDay(o.created_at, today));
  const olderOrders = orders.filter(o => !isSameLocalDay(o.created_at, today));
  const hasSelectedOlder = olderOrders.some(o => o.order_id === state.selectedOrderId);

  container.innerHTML = `
    <h3 class="queue-section-title">Today's orders</h3>
    ${todayOrders.length
      ? todayOrders.map(renderItem).join('')
      : '<p class="empty-note">No orders placed today.</p>'}
    ${olderOrders.length ? `
      <details class="older-orders" ${hasSelectedOlder ? 'open' : ''}>
        <summary>${esc(olderSummaryLabel)} (${olderOrders.length})</summary>
        <div class="order-list">${olderOrders.map(renderItem).join('')}</div>
      </details>
    ` : ''}
  `;
}

// ----------------------------------------------------------------------------
// Auth & Navigation
// ----------------------------------------------------------------------------
function renderAuthBar() {
  const isStaff = isStaffUser();
  document.querySelector('[data-tab="menuTab"]').classList.toggle('hidden', isStaff);
  document.querySelector('[data-tab="trackTab"]').classList.toggle('hidden', isStaff);
  document.querySelector('[data-tab="staffTab"]').classList.toggle('hidden', !isStaff);

  const bar = document.getElementById('authBar');
  if (!state.user) {
    bar.innerHTML = `<button class="primary-btn" id="openLoginBtn" type="button">Sign in</button>`;
    document.getElementById('openLoginBtn').onclick = openAuthModal;
    return;
  }

  bar.innerHTML = `
    <span class="auth-user-pill" title="${esc(state.user.email || state.user.full_name)}">
      <span class="auth-status-dot" aria-hidden="true"></span>
      <span class="auth-user-name">${esc(state.user.full_name)}</span>
      <span class="auth-user-role">${esc(formatUserRole(state.user.role))}</span>
    </span>
    <button class="ghost-btn" id="switchAccountBtn" type="button">Switch account</button>
    <button class="ghost-btn" id="logoutBtn" type="button">Sign out</button>
  `;

  document.getElementById('switchAccountBtn').onclick = openAuthModal;
  document.getElementById('logoutBtn').onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    state.orders = [];
    state.selectedOrderId = null;
    onUserChanged();
    activateTab('menuTab');
    showToast('Signed out.');
  };
}

function completeSignIn(user) {
  const switchedCustomer = state.user
    && state.user.role === 'customer'
    && user.role === 'customer'
    && Number(state.user.user_id) !== Number(user.user_id);

  if (switchedCustomer) state.selectedOrderId = null;
  state.user = user;
  document.getElementById('authModal').classList.add('hidden');
  onUserChanged();
  showToast(`Signed in as ${user.full_name}.`);
}

async function openAuthModal() {
  document.getElementById('authModal').classList.remove('hidden');
  setNote(
    'currentAccountBanner',
    state.user ? `Signed in as ${state.user.full_name} (${formatUserRole(state.user.role)})` : ''
  );

  state.pendingDemoUserId = null;
  document.getElementById('demoCodeEntry').classList.add('hidden');
  document.getElementById('demoAccessCode').value = '';
  document.getElementById('authPassword').value = '';

  const demoWrap = document.getElementById('demoButtons');
  try {
    const { users: demos, passwordRequired } = await api('/api/demo-users');
    demoWrap.innerHTML = demos.map(u => {
      const roleLabel = u.role === 'admin' ? 'Admin' : 'Customer';
      const displayName = u.role === 'admin' ? u.full_name : u.full_name.split(' ')[0];
      const isCurrent = state.user && Number(state.user.user_id) === Number(u.user_id);
      return `
        <button type="button" class="small-btn ${isCurrent ? 'active-demo' : ''}"
          data-demo-id="${u.user_id}" ${isCurrent ? 'aria-current="true"' : ''}>
          ${isCurrent ? '✓ ' : ''}${esc(roleLabel)}: ${esc(displayName)}
        </button>
      `;
    }).join('');

    demoWrap.querySelectorAll('button').forEach(btn => {
      btn.onclick = async () => {
        if (passwordRequired) {
          state.pendingDemoUserId = btn.dataset.demoId;
          const label = btn.textContent.replace(/^✓\s*/, '').trim();
          document.getElementById('demoCodePrompt').textContent =
            `Enter the demo access code to continue as ${label}.`;
          document.getElementById('demoCodeEntry').classList.remove('hidden');
          document.getElementById('demoAccessCode').focus();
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
  } catch (err) {
    demoWrap.innerHTML = `<span class="empty-note">${esc(err.message)}</span>`;
  }
}

function setupAuthForm() {
  document.getElementById('closeAuthModal').onclick = () =>
    document.getElementById('authModal').classList.add('hidden');

  document.getElementById('cancelDemoCode').onclick = () => {
    state.pendingDemoUserId = null;
    document.getElementById('demoAccessCode').value = '';
    document.getElementById('demoCodeEntry').classList.add('hidden');
  };

  document.getElementById('demoCodeEntry').onsubmit = async (e) => {
    e.preventDefault();
    if (!state.pendingDemoUserId) return;
    const codeInput = document.getElementById('demoAccessCode');
    try {
      const { user } = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          demoUserId: state.pendingDemoUserId,
          demoPassword: codeInput.value
        })
      });
      codeInput.value = '';
      completeSignIn(user);
    } catch (err) {
      showToast(err.message);
      codeInput.focus();
      codeInput.select();
    }
  };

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
      const body = state.authMode === 'register'
        ? {
            full_name: document.getElementById('authName').value,
            phone: document.getElementById('authPhone').value,
            email,
            password
          }
        : { email, password };
      const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const { user } = await api(endpoint, { method: 'POST', body: JSON.stringify(body) });
      completeSignIn(user);
    } catch (err) {
      showToast(err.message);
    }
  };
}

function activateTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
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
    const allProducts = await api('/api/products');
    state.products = allProducts
      .filter(p => MENU_PRODUCT_CATEGORY[Number(p.product_id)])
      .map(p => ({ ...p, menu_category: MENU_PRODUCT_CATEGORY[Number(p.product_id)] }));
    renderCategoryChips();
    renderProducts();
  } catch (err) {
    document.getElementById('productGrid').innerHTML =
      `<p class="empty-note">Database connection error: ${esc(err.message)}</p>`;
  }
}

function renderCategoryChips() {
  const wrap = document.getElementById('categoryChips');
  const categories = ['All', ...MENU_CATEGORIES];
  wrap.innerHTML = categories.map(cat => `
    <button type="button" class="chip ${state.selectedCategory === cat ? 'active' : ''}"
      data-cat="${esc(cat)}">${esc(cat)}</button>
  `).join('');

  wrap.querySelectorAll('.chip').forEach(btn => {
    btn.onclick = () => {
      state.selectedCategory = btn.dataset.cat;
      renderCategoryChips();
      renderProducts();
    };
  });
}

function renderProducts() {
  const grid = document.getElementById('productGrid');
  const canOrder = canPlaceOrders();
  const list = state.selectedCategory === 'All'
    ? state.products
    : state.products.filter(p => p.menu_category === state.selectedCategory);

  if (!list.length) {
    grid.innerHTML = `<p class="empty-note">No items in this category.</p>`;
    return;
  }

  grid.innerHTML = list.map(p => {
    const reviewCount = Number(p.review_count);
    const reviewLabel = reviewCount
      ? `★ ${Number(p.avg_rating).toFixed(1)} · ${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'}`
      : 'No reviews';
    const soldOut = p.track_stock && p.stock_qty <= 0;

    return `
      <article class="product-card">
        <div>
          <span class="product-cat">${esc(p.menu_category)}</span>
          <h3 class="product-title">${esc(p.product_name)}</h3>
          <p class="product-desc">${esc(p.description)}</p>
        </div>
        <div>
          <div class="product-meta">
            <span class="price">${formatBDT(p.price_bdt)}</span>
            <button type="button" class="text-btn" data-rev-id="${p.product_id}" data-rev-name="${esc(p.product_name)}">
              ${reviewLabel}
            </button>
          </div>
          ${canOrder ? `
            <div class="product-meta product-actions">
              <button type="button" class="primary-btn" data-add-id="${p.product_id}" ${soldOut ? 'disabled' : ''}>
                ${soldOut ? 'Sold out' : 'Add to order'}
              </button>
            </div>
          ` : ''}
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('[data-add-id]').forEach(btn => {
    btn.onclick = () => updateCartItem(Number(btn.dataset.addId), 1);
  });
  grid.querySelectorAll('[data-rev-id]').forEach(btn => {
    btn.onclick = () => openProductReviews(Number(btn.dataset.revId), btn.dataset.revName);
  });
}

async function openProductReviews(productId, productName) {
  const modal = document.getElementById('reviewsModal');
  const body = document.getElementById('reviewsModalBody');
  document.getElementById('reviewsModalTitle').textContent = `Reviews — ${productName}`;
  body.innerHTML = '<p class="empty-note">Loading reviews...</p>';
  modal.classList.remove('hidden');

  try {
    const rows = await api(`/api/products/${productId}/reviews`);
    body.innerHTML = rows.length
      ? rows.map(r => `
          <div class="review-box">
            <strong>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</strong> · ${esc(r.customer_name)}
            <p class="review-text">${esc(r.comment)}</p>
            <small class="empty-note">${formatDate(r.created_at)}</small>
          </div>
        `).join('')
      : '<p class="empty-note">No verified reviews yet for this item.</p>';
  } catch (err) {
    body.innerHTML = `<p class="empty-note">${esc(err.message)}</p>`;
  }
}

function updateCartItem(productId, delta) {
  if (!canPlaceOrders()) {
    return showToast('Only customer accounts can place orders.');
  }
  const prod = state.products.find(p => p.product_id === productId);
  if (!prod) return;

  const idx = state.cart.findIndex(c => c.product_id === productId);
  const currentQty = idx >= 0 ? state.cart[idx].quantity : 0;
  const nextQty = currentQty + delta;

  if (delta > 0 && prod.track_stock && nextQty > prod.stock_qty) {
    return showToast('Reached available stock limit.');
  }

  if (nextQty <= 0) {
    if (idx >= 0) state.cart.splice(idx, 1);
  } else if (idx >= 0) {
    state.cart[idx].quantity = nextQty;
  } else {
    state.cart.push({
      product_id: prod.product_id,
      product_name: prod.product_name,
      price_bdt: Number(prod.price_bdt),
      quantity: nextQty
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

  const total = state.cart.reduce((sum, item) => sum + item.price_bdt * item.quantity, 0);
  wrap.innerHTML = state.cart.map(item => `
    <div class="cart-row">
      <div>
        <strong>${esc(item.product_name)}</strong><br />
        <small class="empty-note">${formatBDT(item.price_bdt)} each</small>
      </div>
      <div class="qty-controls">
        <button type="button" class="small-btn" data-qty-id="${item.product_id}" data-delta="-1">-</button>
        <span>${item.quantity}</span>
        <button type="button" class="small-btn" data-qty-id="${item.product_id}" data-delta="1">+</button>
      </div>
    </div>
  `).join('');

  document.getElementById('cartTotal').textContent = formatBDT(total);

  wrap.querySelectorAll('[data-qty-id]').forEach(btn => {
    btn.onclick = () => updateCartItem(Number(btn.dataset.qtyId), Number(btn.dataset.delta));
  });
}

function renderOrderingAccess() {
  const canOrder = canPlaceOrders();
  setNote('cartAccountNote', state.user && canOrder ? `Ordering as ${state.user.full_name}` : '');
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
    if (!canPlaceOrders()) return showToast('Only customer accounts can place orders.');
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
      activateTab('trackTab');
    } catch (err) {
      showToast(err.message);
    }
  };
}

// ----------------------------------------------------------------------------
// Tab 2: Live Order Tracker & Verified Reviews
// ----------------------------------------------------------------------------
async function loadMyOrders() {
  if (!state.user) {
    setNote('ordersAccountNote', '');
    document.getElementById('myOrdersList').innerHTML =
      `<p class="empty-note">Sign in to track your orders and submit verified reviews.</p>`;
    document.getElementById('orderDetailCard').innerHTML =
      `<p class="empty-note">No account signed in.</p>`;
    return;
  }

  setNote('ordersAccountNote', `Signed in as ${state.user.full_name} (${state.user.email})`);
  state.orders = await api('/api/orders');
  renderOrdersList();

  if (state.orders.length) {
    const targetId = state.orders.some(o => o.order_id === state.selectedOrderId)
      ? state.selectedOrderId
      : state.orders[0].order_id;
    selectOrder(targetId);
  } else {
    document.getElementById('orderDetailCard').innerHTML =
      `<p class="empty-note">You have no orders yet.</p>`;
  }
}

function renderOrdersList() {
  const wrap = document.getElementById('myOrdersList');
  renderDayGroupedOrders(wrap, state.orders, 'No orders found.', 'Previous orders', o => {
    const statusLabel = displayStatus(o.current_status);
    return `
      <button type="button" class="order-item-card ${o.order_id === state.selectedOrderId ? 'selected' : ''}" data-oid="${o.order_id}">
        <span class="product-meta">
          <strong>${esc(o.token_number)}</strong>
          <span class="badge ${esc(statusLabel)}">${esc(statusLabel)}</span>
        </span>
        <small class="empty-note">
          ${esc(o.service_type)}${o.table_number ? ` (${esc(o.table_number)})` : ''} · ${formatBDT(o.total_amount)} · ${formatDate(o.created_at)}
        </small>
        ${o.item_summary ? `<small class="empty-note order-items-summary">${esc(o.item_summary)}</small>` : ''}
      </button>
    `;
  });

  wrap.querySelectorAll('[data-oid]').forEach(card => {
    card.onclick = () => selectOrder(Number(card.dataset.oid));
  });
}

async function selectOrder(orderId) {
  state.selectedOrderId = orderId;
  renderOrdersList();

  const card = document.getElementById('orderDetailCard');
  let detail;
  try {
    detail = await api(`/api/orders/${orderId}`);
  } catch (err) {
    card.innerHTML = `<p class="empty-note">${esc(err.message)}</p>`;
    return;
  }

  const { order, items, tracking } = detail;
  const stages = ['Placed', 'Preparing', 'Delivered'];
  const statusLabel = displayStatus(order.current_status);
  const activeIdx = stages.indexOf(statusLabel);

  card.innerHTML = `
    <div class="section-head">
      <div>
        <h2>${esc(order.token_number)} · <span class="badge ${esc(statusLabel)}">${esc(statusLabel)}</span></h2>
        <small class="empty-note">
          ${esc(order.service_type)}${order.table_number ? ` (${esc(order.table_number)})` : ''} ·
          ${esc(order.payment_method)} (${esc(order.payment_status)})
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
          <span><strong>${esc(it.product_name)}</strong> × ${it.quantity}</span>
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
                   <input type="text" name="comment" placeholder="How was your ${esc(it.product_name)}?" required />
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
          <strong>${t.status_stage === 'Ready' ? 'Prepared' : esc(displayStatus(t.status_stage))}</strong> — ${esc(t.note)}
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
        await Promise.all([loadMenu(), loadMyOrders()]);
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
        await Promise.all([loadMenu(), selectOrder(order.order_id)]);
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

// ----------------------------------------------------------------------------
// Tab 3: Staff Queue, Inventory & EP4 SQL Insights
// ----------------------------------------------------------------------------
async function renderStaffPanel() {
  const guard = document.getElementById('staffGuard');
  const content = document.getElementById('staffContent');
  const staff = isStaffUser();

  guard.classList.toggle('hidden', staff);
  content.classList.toggle('hidden', !staff);

  if (!staff) {
    setNote('staffAccountNote', '');
    guard.innerHTML = `
      <h2>Café Staff Workspace</h2>
      <p class="empty-note">Sign in as ChaGunjan to confirm orders, update the menu, and view café insights.</p>
      <button type="button" class="primary-btn" id="staffLoginPromptBtn">Sign In / Switch Account</button>
    `;
    document.getElementById('staffLoginPromptBtn').onclick = openAuthModal;
    return;
  }

  setNote('staffAccountNote', `Signed in as ${state.user.full_name} (${formatUserRole(state.user.role)})`);
  const activeView = document.querySelector('.staff-nav-btn.active')?.dataset.staffView || 'orders';
  await activateStaffView(activeView);
}

async function activateStaffView(viewName) {
  const views = {
    orders: { panelId: 'staffOrdersView', load: loadBaristaQueue },
    menu: { panelId: 'staffMenuView', load: loadStockTable },
    insights: { panelId: 'staffInsightsView', load: loadAnalytics }
  };
  const selected = views[viewName];
  if (!selected) return;

  document.querySelectorAll('.staff-nav-btn').forEach(btn => {
    const active = btn.dataset.staffView === viewName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('.staff-view').forEach(panel => {
    panel.classList.toggle('active', panel.id === selected.panelId);
  });

  try {
    await selected.load();
  } catch (err) {
    showToast(err.message);
  }
}

async function loadBaristaQueue() {
  const allOrders = await api('/api/orders?scope=all');
  const activeOrders = allOrders.filter(o => ['Placed', 'Preparing', 'Ready'].includes(o.current_status));
  const nextMap = { Placed: 'Preparing', Preparing: 'Completed', Ready: 'Completed' };
  const wrap = document.getElementById('baristaQueue');

  renderDayGroupedOrders(wrap, activeOrders, 'No active orders in queue.', 'Older active orders', o => {
    const nextStage = nextMap[o.current_status];
    const statusLabel = displayStatus(o.current_status);
    return `
      <div class="order-item-card queue-order-card">
        <div class="product-meta">
          <strong>${esc(o.token_number)} · ${esc(o.customer_name)}</strong>
          <span class="badge ${esc(statusLabel)}">${esc(statusLabel)}</span>
        </div>
        <small class="empty-note">
          ${esc(o.service_type)}${o.table_number ? ` (${esc(o.table_number)})` : ''} · ${formatBDT(o.total_amount)} ·
          ${esc(o.payment_method)} (${esc(o.payment_status)})
          ${o.special_note ? ` · Note: "${esc(o.special_note)}"` : ''}
        </small>
        <small class="empty-note">Placed ${formatDate(o.created_at)}</small>
        ${o.item_summary ? `<small class="empty-note order-items-summary">${esc(o.item_summary)}</small>` : ''}
        <div class="order-actions">
          ${nextStage ? `<button type="button" class="primary-btn" data-adv="${o.order_id}" data-next="${nextStage}">
            ${o.current_status === 'Placed' ? 'Confirm & Start Preparing' : 'Mark Delivered'}
          </button>` : ''}
          <button type="button" class="ghost-btn" data-adv="${o.order_id}" data-next="Cancelled">Cancel</button>
        </div>
      </div>
    `;
  });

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
  const allProducts = await api('/api/products?includeUnavailable=1');
  const menuProducts = allProducts.filter(p => MENU_PRODUCT_CATEGORY[Number(p.product_id)]);

  document.getElementById('stockTableWrap').innerHTML = `
    <table class="inventory-table">
      <thead><tr><th>Item</th><th>Price</th><th>Stock</th><th>Available</th><th></th></tr></thead>
      <tbody>
        ${menuProducts.map(p => `
          <tr>
            <td>${esc(p.product_name)}</td>
            <td>${formatBDT(p.price_bdt)}</td>
            <td>
              <div class="inventory-stock-controls">
                <label>
                  <input type="checkbox" id="track-${p.product_id}" ${p.track_stock ? 'checked' : ''} />
                  Track stock
                </label>
                <input class="stock-input ${p.track_stock ? '' : 'hidden'}" type="number" min="0" value="${p.stock_qty}" id="stk-${p.product_id}" aria-label="Stock quantity for ${esc(p.product_name)}" />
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

  menuProducts.forEach(p => {
    const chk = document.getElementById(`track-${p.product_id}`);
    chk.onchange = () => {
      document.getElementById(`stk-${p.product_id}`).classList.toggle('hidden', !chk.checked);
      document.getElementById(`untracked-${p.product_id}`).classList.toggle('hidden', chk.checked);
    };
  });

  document.querySelectorAll('[data-save-prod]').forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.saveProd;
      try {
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
            <td>${esc(r.category_name)}</td>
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
            <td>${esc(r.time_window)}</td>
            <td>${esc(r.service_type)}</td>
            <td>${r.completed_orders}</td>
            <td>${formatBDT(r.avg_order_value_bdt)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

// ----------------------------------------------------------------------------
// App Lifecycle
// ----------------------------------------------------------------------------
function onUserChanged() {
  const wasInStaff = document.getElementById('staffTab').classList.contains('active');
  renderAuthBar();
  if (state.user && !canPlaceOrders()) {
    state.cart = [];
    renderCart();
  }
  renderOrderingAccess();
  renderProducts();
  loadMenu();

  if (isStaffUser()) {
    activateTab('staffTab');
  } else if (state.user && (state.selectedOrderId || wasInStaff)) {
    activateTab('trackTab');
  } else {
    loadMyOrders();
  }
}

async function init() {
  document.getElementById('closeReviewsModal').onclick = () =>
    document.getElementById('reviewsModal').classList.add('hidden');

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => activateTab(btn.dataset.tab);
  });
  document.querySelectorAll('.staff-nav-btn').forEach(btn => {
    btn.onclick = () => activateStaffView(btn.dataset.staffView);
  });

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
