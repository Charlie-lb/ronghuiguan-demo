'use strict';

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const app = $('#app');
  const dialog = $('#app-dialog');
  const state = { session: null, data: null, page: 'overview', registrationTab: 'visits', peopleTab: 'employees', query: '', month: '', report: null, legacy: null, legacyDetail: null, sheetData: null, sheetId: null, sheetOffset: 0, sheetQuery: '', users: [], audit: [], loading: false, error: '', mobileOpen: false, loadVersion: 0, formMutationKey: null, issueQuery: '', issuePage: 0 };
  const icons = {
    overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    visits: '<path d="M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M7 12h10M7 16h6"/>',
    customers: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
    people: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2M9 3 8 1m7 2 1-2"/>',
    reports: '<path d="M3 3v18h18M7 16v-4m5 4V7m5 9v-7"/>',
    legacy: '<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M3 9h18"/>',
    settings: '<path d="m9.2 3 .8-1h4l.8 2 2 .9 2.2-.3 2 3.4-1.5 1.7v2.3L21 14l-2 3.4-2.2-.3-2 .9-.8 2h-4l-.8-2-2-.9-2.2.3L3 14l1.5-2V9.7L3 8l2-3.4 2.2.3Z"/><circle cx="12" cy="10.5" r="3"/>',
    arrow: '<path d="m9 5 7 7-7 7"/>', back: '<path d="m15 5-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="m6 6 12 12M6 18 18 6"/>',
    search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>', calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
    money: '<circle cx="12" cy="12" r="9"/><path d="m8 6 4 5 4-5M8 11h8M8 15h8m-4-4v7"/>', leaf: '<path d="M20 4C9 2 2 8 6 16s17 5 14-12ZM4 21 16 9"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', check: '<path d="m5 12 4 4L19 6"/>', shield: '<path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6l8-4Z"/><path d="m8 12 3 3 5-6"/>',
    alert: '<path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5m0 3v.2"/>', download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>', logout: '<path d="M9 4H4v16h5m0-8h12m-4-4 4 4-4 4"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', edit: '<path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15l-1 5Z"/>', refresh: '<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',
    file: '<path d="M14 2H5v20h14V7l-5-5Z"/><path d="M14 2v6h5M8 12h8M8 16h8"/>', lock: '<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 15v3"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  };
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.file}</svg>`;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = value => (Number(value || 0) / 100).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const num = value => Number(value || 0).toLocaleString('zh-CN');
  const localDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date());
  const today = () => state.data?.today || localDate();
  const roleLabels = {admin:'管理员',manager:'店长',staff:'员工',viewer:'只读成员'};
  const hasFinance = () => ['admin','manager','viewer'].includes(state.session?.user?.role);
  const canWrite = () => ['admin','manager','staff'].includes(state.session?.user?.role);
  const canManage = () => ['admin','manager'].includes(state.session?.user?.role);
  const isAdmin = () => state.session?.user?.role === 'admin';
  const list = key => Array.isArray(state.data?.[key]) ? state.data[key] : [];
  const names = (entity, id) => list(entity).find(item => item.id === id)?.name || '—';
  const posted = item => item.status !== 'void';
  const newKey = () => globalThis.crypto?.randomUUID?.() || Array.from(globalThis.crypto.getRandomValues(new Uint8Array(24)),byte=>byte.toString(16).padStart(2,'0')).join('');
  const button = (label, action, iconName, extra = '', style = '') => `<button type="button" class="button ${style}" data-action="${action}" ${extra}>${iconName ? icon(iconName) : ''}${label}</button>`;
  const pageMeta = {
    overview: {label:'经营概览', en:'DAILY OVERVIEW', description:'每一份用心，都有迹可循。'},
    registration: {label:'业务登记', en:'DAILY OPERATIONS', description:'记录每一次服务、每一笔收支与每一个约定。'},
    customers: {label:'顾客档案', en:'CUSTOMER CARE', description:'把了解留在档案里，让每一次服务更贴心。'},
    people: {label:'人员与项目', en:'TEAM & SERVICES', description:'统一人员和服务项目，让日常登记清晰有序。'},
    reports: {label:'月度报表', en:'MONTHLY REVIEW', description:'按真实登记汇总，核对服务与资金往来。'},
    legacy: {label:'历史资料', en:'ARCHIVE & REVIEW', description:'保留资料原貌，逐项查看与核对历史记录。'},
    settings: {label:'系统管理', en:'WORKSPACE SETTINGS', description:'管理访问权限、查看操作记录并保存数据备份。'},
  };
  // Keep every server interaction behind this adapter so the interface can move to a different backend.
  const api = {
    async request(path, options = {}) {
      const headers = { Accept:'application/json', ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.method && options.method !== 'GET' ? {'X-CSRF-Token': state.session?.csrfToken || '', 'X-Idempotency-Key': options.idempotencyKey || state.formMutationKey || newKey()} : {}), ...options.headers };
      let response;
      try { response = await fetch(`/api${path}`, {credentials:'same-origin', ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined}); }
      catch { throw new Error('暂时无法连接管理系统，请确认服务已启动后重试。'); }
      let data;
      try { data = await response.json(); } catch { throw new Error('系统返回了无法读取的内容，请稍后重试。'); }
      if (!response.ok) {
        if (response.status === 401 && !['/login','/setup','/session'].includes(path)) { state.session = {...state.session, user:null}; state.data=null; if(dialog.open)dialog.close(); renderLogin(); }
        throw new Error(data.error || '操作未完成，请稍后重试。');
      }
      return data;
    },
    session: () => api.request('/session'),
    bootstrap: () => api.request('/bootstrap'),
    create: (entity, body) => api.request(`/${entity}`, {method:'POST', body}),
    update: (entity, id, body) => api.request(`/${entity}/${encodeURIComponent(id)}`, {method:'PUT', body}),
  };

  function toast(message, error = false) {
    const element = document.createElement('div'); element.className = `toast${error ? ' error' : ''}`;
    element.innerHTML = `${icon(error ? 'alert' : 'check')}<span>${esc(message)}</span>`;
    $('#toast-region').append(element); setTimeout(() => element.remove(), error ? 6500 : 3800);
  }
  function empty(title, description, action = '', compact = false) {
    return `<div class="empty-state${compact ? ' empty-compact' : ''}"><div class="empty-icon">${icon('leaf')}</div><div class="empty-title">${title}</div><p class="empty-description">${description}</p>${action}</div>`;
  }
  function table(headers, rows, emptyTitle = '暂时没有记录', emptyDescription = '新增的真实记录将显示在这里。') {
    if (!rows.length) return empty(emptyTitle, emptyDescription);
    return `<div class="table-wrap" tabindex="0" role="region" aria-label="可横向滚动的数据表"><table><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  function search(placeholder = '搜索姓名、电话或备注') {
    return `<div class="search-box">${icon('search')}<input type="search" class="input" id="page-search" aria-label="${placeholder}" placeholder="${placeholder}" value="${esc(state.query)}" autocomplete="off"></div>`;
  }
  function filtered(items, properties) {
    const query = state.query.trim().toLowerCase();
    return query ? items.filter(item=> properties.some(key=>String(item[key] ?? '').toLowerCase().includes(query))) : items;
  }
  function statusBadge(status) {
    const text = {posted:'已登记',void:'已冲销',scheduled:'待到店',completed:'已完成',cancelled:'已取消',ready:'可查看',parsed:'已整理',warning:'待核对',unsupported:'待处理',error:'待核对',pending:'待处理',review_required:'待核对',template_or_no_activity:'模板 / 未识别业务',parse_error:'读取异常'}[status] || status || '待核对';
    const style = ['void','cancelled','unsupported','template_or_no_activity'].includes(status) ? 'badge-gray' : ['warning','error','pending','review_required','parse_error'].includes(status) ? 'badge-gold' : '';
    return `<span class="badge ${style}">${esc(text)}</span>`;
  }
  function activeBadge(active) { return `<span class="badge ${active === false ? 'badge-gray' : ''}">${active === false ? '已停用' : '使用中'}</span>`; }
  function memberName(name) { return `<div class="cell-name"><span class="table-avatar">${esc((name || '?').slice(0,1))}</span><span class="cell-primary">${esc(name || '—')}</span></div>`; }
  function brand() { return '<div class="brand"><div class="brand-mark" aria-hidden="true">容</div><div><div class="brand-title">容汇馆</div><div class="brand-subtitle">RONGHUI · 馆务管理</div></div></div>'; }
  function loading() { return '<div class="loading-state" role="status"><span class="spinner"></span>正在读取真实记录…</div>'; }

  function renderLogin(error = '') {
    const setup = state.session?.setupRequired;
    app.innerHTML = `<div class="login-page"><section class="login-art">${brand()}<div class="login-art-copy"><div class="login-art-number">CARE IN EVERY DETAIL</div><h1>用心服务，<br>从容管理。</h1><p>让细致的记录承接每一份信任，<br>让每日的经营都有清晰的答案。</p></div><div class="login-circle" aria-hidden="true"></div><div class="login-art-footer">容汇馆 · 本地业务工作台 · 虚构数据演示</div></section><main class="login-area" id="main-content"><div class="login-card"><div class="eyebrow">${setup ? 'WELCOME TO RONGHUI' : 'WELCOME BACK'}</div><h2>${setup ? '创建首位管理员' : '欢迎回来'}</h2><p class="page-intro">${setup ? '创建本机演示账号后，即可查看小禾的护理和收款样例。请使用虚构姓名。' : '登录馆务工作台，开始今天的记录与服务。'}</p><form id="login-form" class="login-form">${error ? `<div class="form-error" role="alert">${esc(error)}</div>` : ''}${setup ? field('name','您的姓名','text','',{required:true,autocomplete:'name',maxLength:60}) : ''}${field('username','登录账号','text','',{required:true,autocomplete:'username',maxLength:60,placeholder:'请输入登录账号'})}${field('password','登录密码','password','',{required:true,autocomplete:setup?'new-password':'current-password',minLength:setup?12:1,maxLength:128,placeholder:setup?'至少 12 位，须包含字母与数字':'请输入密码',help:setup?'请妥善保管管理员账号和密码。':''})}<button class="button button-primary" type="submit">${setup ? '创建账号并进入工作台' : '登录工作台'}${icon('arrow')}</button></form><div class="login-footnote">${icon('lock')} 仅供授权成员使用<br>原始资料保留，日常业务单独登记</div></div></main></div>`;
    $('#login-form').addEventListener('submit', async event => {
      event.preventDefault(); const form = event.currentTarget; const submit = form.querySelector('[type=submit]'); const values = Object.fromEntries(new FormData(form));
      submit.disabled = true; submit.textContent = setup ? '正在创建…' : '正在登录…';
      try { state.session = await api.request(setup ? '/setup' : '/login', {method:'POST',body:values}); if (!state.session.user) state.session = await api.session(); await startWorkspace(); }
      catch (err) { renderLogin(err.message); const input = $('#login-form [name=username]'); if(input) input.value = values.username || ''; const nameInput = $('#login-form [name=name]'); if(nameInput) nameInput.value = values.name || ''; }
    });
  }
  function navAllowed(page) { return page !== 'reports' && page !== 'legacy' && page !== 'settings' || page === 'settings' && canManage() || page === 'reports' && hasFinance() || page === 'legacy' && canManage(); }
  function renderShell() {
    if (!state.session?.user) return;
    const user = state.session.user;
    const nav = [['overview','overview'],['registration','visits'],['customers','customers'],['people','people'],['reports','reports'],['legacy','legacy'],['settings','settings']].filter(([page])=>navAllowed(page));
    app.innerHTML = `<div class="app-shell">${state.mobileOpen ? '<div class="sidebar-overlay" data-action="close-nav"></div>' : ''}<aside class="sidebar${state.mobileOpen ? ' open' : ''}" aria-label="主导航">${brand()}<div class="nav-group-title">馆务工作台</div><nav>${nav.map(([page, image],index)=>`${index===5 ? '<div class="nav-group-title">资料与管理</div>' : ''}<button type="button" class="nav-item${state.page===page?' active':''}" data-page="${page}" ${state.page===page?'aria-current="page"':''}>${icon(image)}<span>${pageMeta[page].label}</span>${state.page===page?`<span class="nav-arrow">${icon('arrow')}</span>`:''}</button>`).join('')}</nav><div class="sidebar-bottom"><div class="local-note"><span class="status-dot${state.error?' offline':''}"></span>${state.error ? '连接需要检查' : '本地工作台 · 虚构数据演示'}</div><div class="user-box"><span class="avatar">${esc((user.name||'管').slice(0,1))}</span><div><div class="user-name">${esc(user.name)}</div><div class="user-role">${esc(roleLabels[user.role] || user.role)}</div></div><button class="icon-button" data-action="password" type="button" aria-label="修改我的密码" title="修改我的密码">${icon('lock')}</button><button class="icon-button logout" data-action="logout" type="button" aria-label="退出登录" title="退出登录">${icon('logout')}</button></div></div></aside><div class="workspace"><header class="topbar"><div class="topbar-left"><button class="icon-button mobile-menu" data-action="toggle-nav" type="button" aria-label="打开导航" aria-expanded="${state.mobileOpen}">${icon('menu')}</button><div class="breadcrumbs"><span>馆务工作台</span>${icon('arrow')}<span class="current">${pageMeta[state.page].label}</span></div></div><div class="topbar-right"><span class="topbar-date">${icon('calendar')}${new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'long',day:'numeric',weekday:'long'}).format(new Date())}</span><span class="period-chip">虚构数据演示</span></div></header><main class="page-content" id="main-content" tabindex="-1">${renderPage()}</main></div></div>`;
  }
  function pageHeading(actions = '') { const meta=pageMeta[state.page]; return `<div class="page-heading"><div><div class="eyebrow">${meta.en}</div><h1>${meta.label}</h1><p class="page-intro">${meta.description}</p></div>${actions ? `<div class="heading-actions">${actions}</div>`:''}</div>`; }
  function footer() { return '<footer class="footer"><span class="footer-brand">容汇馆 · 用心服务，从容管理</span><span>原始资料与正式登记分开保存 · 金额单位：元</span></footer>'; }
  function renderPage() {
    if (state.loading) return pageHeading() + loading();
    if (state.error) return pageHeading() + `<div class="connection-error">${icon('alert')}<h2>这次读取没有完成</h2><p>${esc(state.error)}</p>${button('重新读取','refresh','refresh','', 'button-primary')}</div>`;
    const renderers = {overview:renderOverview,registration:renderRegistration,customers:renderCustomers,people:renderPeople,reports:renderReports,legacy:renderLegacy,settings:renderSettings};
    return renderers[state.page]() + footer();
  }
  function metric(label, value, image, foot, currency = false) { return `<article class="metric-card"><div class="metric-top"><span class="metric-label">${label}</span><span class="metric-icon">${icon(image)}</span></div><div class="metric-value">${currency?'<small>¥</small>':''}${value}</div><div class="metric-foot">${foot}</div></article>`; }
  function quick(label, description, action, image) { return `<button type="button" class="quick-action" data-action="${action}"><span class="quick-icon">${icon(image)}</span><span><span class="quick-title">${label}</span><span class="quick-description">${description}</span></span></button>`; }
  function renderOverview() {
    const summary=state.data?.summary || {}; const upcoming=list('appointments').filter(a=>a.status==='scheduled' && a.date>=today()).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
    const recent=list('visits').filter(posted).slice().sort((a,b)=>String(b.createdAt||b.date).localeCompare(String(a.createdAt||a.date))).slice(0,5);
    const issues = state.data?.legacy?.issueCount ?? state.data?.legacy?.issuesCount ?? 0;
    const metrics = hasFinance() ? metric('本月实收',money(summary.monthReceiptsCents),'money','按本月已登记收款汇总',true)+metric('本月服务消耗',money(summary.monthConsumptionCents),'leaf','按本月有效服务记录汇总',true) : metric('待服务预约',num(upcoming.length),'calendar','今日及以后尚未完成的预约')+metric('服务项目',num(list('projects').filter(x=>x.active!==false).length),'leaf','当前可登记的项目');
    return pageHeading(canWrite()?button('登记服务','new-visit','plus','', 'button-primary'):'')+`<div class="metrics-grid">${metrics}${metric('今日项目登记',num(summary.todayVisits),'visits',today()+' · 按项目记录笔数')}${metric('顾客档案',num(summary.customerCount),'customers','本机已建立的演示顾客档案')}</div><div class="dashboard-columns"><section class="panel"><div class="panel-header"><div><h2 class="panel-title">日常工作，从这里开始</h2><p class="panel-subtitle">让每一项登记都有据可查</p></div><span class="period-chip">快捷登记</span></div><div class="panel-body">${canWrite()?`<div class="quick-grid">${quick('新增顾客','建立一份服务档案','new-customer','customers')}${quick('登记服务','记录到店与项目消耗','new-visit','leaf')}${quick('安排预约','约定下一次到店时间','new-appointment','calendar')}</div>`:empty('当前账号为只读权限','可查看已有档案与登记信息。','',true)}</div></section><section class="panel"><div class="panel-header"><h2 class="panel-title">今日关注</h2><span class="period-chip">待办与核对</span></div><div class="panel-body"><div class="activity-list"><div class="activity-item"><span class="activity-icon">${icon('calendar')}</span><div class="activity-copy"><div class="activity-title">今日待服务</div><div class="activity-description">今天尚未完成的预约</div></div><span class="activity-count">${upcoming.filter(a=>a.date===today()).length}</span></div><div class="activity-item"><span class="activity-icon">${icon('customers')}</span><div class="activity-copy"><div class="activity-title">顾客资料完善</div><div class="activity-description">尚未填写联系电话</div></div><span class="activity-count">${list('customers').filter(c=>!c.phone).length}</span></div>${canManage()?`<div class="activity-item"><span class="activity-icon">${icon('legacy')}</span><div class="activity-copy"><div class="activity-title">历史资料核对</div><div class="activity-description">保留原貌后再确认</div></div><button class="text-link" data-page="legacy">查看${icon('arrow')}</button></div>`:''}</div></div></section></div><section class="panel"><div class="panel-header"><div><h2 class="panel-title">最近服务记录</h2><p class="panel-subtitle">仅展示正式登记的有效服务</p></div><button class="text-link" data-page="registration">查看全部${icon('arrow')}</button></div>${table(['服务日期','顾客','服务项目','服务人员',...(hasFinance()?['消耗金额']:[]),'状态'],recent.map(v=>`<tr><td class="cell-date">${esc(v.date)}</td><td>${memberName(v.customerName||names('customers',v.customerId))}</td><td>${esc(v.projectName||names('projects',v.projectId))}</td><td>${esc(v.employeeName||names('employees',v.employeeId))}</td>${hasFinance()?`<td class="cell-amount">¥ ${money(v.consumptionCents)}</td>`:''}<td>${statusBadge(v.status)}</td></tr>`),'服务记录，从第一次登记开始','旧表保留在历史资料中。核对完成的日常业务请在这里正式登记。')}</section><section class="panel"><div class="panel-header"><div><h2 class="panel-title">接下来要见面的顾客</h2><p class="panel-subtitle">今日起的待服务预约，按时间排列</p></div>${canWrite()?button('新增预约','new-appointment','plus','','button-small'):''}</div>${table(['预约日期','时间','顾客','服务项目','服务人员'],upcoming.slice(0,5).map(a=>`<tr><td>${esc(a.date)}</td><td>${esc(a.time)}</td><td>${memberName(a.customerName||names('customers',a.customerId))}</td><td>${esc(a.projectName||names('projects',a.projectId))}</td><td>${esc(a.employeeName||names('employees',a.employeeId))}</td></tr>`),'近期没有待服务预约','预约登记后，待服务安排会按时间显示在这里。')}</section>`;
  }
  function renderCustomers() {
    const items=filtered(list('customers'),['name','phone','notes']);
    return pageHeading(canWrite()?button('新增顾客','new-customer','plus','','button-primary'):'')+`<section class="panel"><div class="panel-header"><h2 class="panel-title">顾客档案</h2><span class="filter-count">共 ${num(list('customers').length)} 份档案</span></div><div class="toolbar">${search()}<span class="filter-count">${state.query ? `找到 ${items.length} 份档案` : '一人一档，持续记录'}</span></div>${table(['顾客姓名','联系电话','顾客类型','备注','状态',...(canWrite()?['操作']:[])],items.map(c=>`<tr><td>${memberName(c.name)}</td><td>${esc(c.phone||'未填写')}</td><td><span class="badge ${c.level==='会员'?'badge-gold':'badge-gray'}">${esc(c.level||'普通')}</span></td><td><div class="source-name">${esc(c.notes||'—')}</div></td><td>${activeBadge(c.active)}</td>${canWrite()?`<td>${button('编辑','edit-customer','edit',`data-id="${esc(c.id)}"`,'button-small')}</td>`:''}</tr>`),state.query?'没有找到匹配的顾客':'还没有顾客档案',state.query?'试试其他姓名、电话或备注。':'新增第一位顾客，开始累积真实的服务档案。')}</section>`;
  }
  function renderRegistration() {
    const tab=state.registrationTab; const tabs=[['visits','服务登记'],...(hasFinance()?[['transactions','收支登记']]:[]),['appointments','预约安排']];
    const items=filtered(list(tab),['date','customerName','employeeName','projectName','notes','category','method']).slice().sort((a,b)=>String(b.date+b.createdAt).localeCompare(String(a.date+a.createdAt)));
    const createAction={visits:'new-visit',transactions:'new-transaction',appointments:'new-appointment'}[tab];
    let headers, rows;
    if(tab==='visits') { headers=['日期','顾客 / 项目','服务人员','数量',...(hasFinance()?['消耗金额']:[]),'状态',...(canManage()?['操作']:[])]; rows=items.map(v=>`<tr><td>${esc(v.date)}</td><td><div class="cell-primary">${esc(v.customerName||names('customers',v.customerId))}</div><div class="cell-secondary">${esc(v.projectName||names('projects',v.projectId))}</div>${v.notes?`<div class="cell-secondary source-name">${esc(v.notes)}</div>`:''}</td><td>${esc(v.employeeName||names('employees',v.employeeId))}</td><td>${num(v.quantity)}</td>${hasFinance()?`<td class="cell-amount">¥ ${money(v.consumptionCents)}</td>`:''}<td>${statusBadge(v.status)}</td>${canManage()?`<td>${posted(v)?button('冲销','void-record',null,`data-id="${esc(v.id)}" data-entity="visits"`,'button-small button-danger'):'—'}</td>`:''}</tr>`); }
    else if(tab==='transactions') {headers=['日期','类型 / 分类','关联顾客','金额','收付方式','备注','状态',...(canManage()?['操作']:[])];rows=items.map(t=>`<tr><td>${esc(t.date)}</td><td><div class="cell-primary">${esc({receipt:'收款',expense:'支出',refund:'退款'}[t.kind]||t.kind)}</div><div class="cell-secondary">${esc(t.category||'—')}</div></td><td>${esc(t.customerName||names('customers',t.customerId))}</td><td class="cell-amount">¥ ${money(t.amountCents)}</td><td>${esc(t.method)}</td><td class="source-name">${esc(t.notes||'—')}</td><td>${statusBadge(t.status)}</td>${canManage()?`<td>${posted(t)?button('冲销','void-record',null,`data-id="${esc(t.id)}" data-entity="transactions"`,'button-small button-danger'):'—'}</td>`:''}</tr>`);}
    else {headers=['日期 / 时间','顾客','服务项目','服务人员','状态','备注',...(canWrite()?['操作']:[])];rows=items.map(a=>`<tr><td><div class="cell-primary">${esc(a.date)}</div><div class="cell-secondary">${esc(a.time)}</div></td><td>${memberName(a.customerName||names('customers',a.customerId))}</td><td>${esc(a.projectName||names('projects',a.projectId))}</td><td>${esc(a.employeeName||names('employees',a.employeeId))}</td><td>${statusBadge(a.status)}</td><td class="source-name">${esc(a.notes||'—')}</td>${canWrite()?`<td>${button('编辑','edit-appointment','edit',`data-id="${esc(a.id)}"`,'button-small')}</td>`:''}</tr>`);}
    const editable = tab==='transactions' ? canManage() : canWrite();
    return pageHeading(editable?button(`新增${tab==='visits'?'服务':tab==='transactions'?'收支':'预约'}`,createAction,'plus','','button-primary'):'')+`<section class="panel"><div class="tabs" role="tablist" aria-label="登记类别">${tabs.map(([key,label])=>`<button type="button" class="tab${tab===key?' active':''}" role="tab" aria-selected="${tab===key}" data-action="registration-tab" data-tab="${key}">${label}</button>`).join('')}</div><div class="toolbar">${search('搜索日期、姓名、项目或备注')}<span class="filter-count">共 ${items.length} 条记录</span></div>${table(headers,rows,state.query?'没有找到匹配记录':'这里还没有登记记录',state.query?'请调整搜索词后重试。':'真实业务登记后会显示在这里，原始旧表请在历史资料中查看。')}</section>`;
  }
  function renderPeople() {
    const employees=state.peopleTab==='employees'; const items=filtered(list(state.peopleTab),['name','role','category']);
    return pageHeading(canManage()?button(employees?'新增人员':'新增项目',employees?'new-employee':'new-project','plus','','button-primary'):'')+`<section class="panel"><div class="tabs" role="tablist" aria-label="人员与项目"><button class="tab${employees?' active':''}" role="tab" aria-selected="${employees}" data-action="people-tab" data-tab="employees">服务人员</button><button class="tab${!employees?' active':''}" role="tab" aria-selected="${!employees}" data-action="people-tab" data-tab="projects">服务与产品</button></div><div class="toolbar">${search(employees?'搜索人员姓名或岗位':'搜索项目名称或分类')}<span class="filter-count">共 ${items.length} 项</span></div>${table(employees?['姓名','岗位','状态',...(canManage()?['操作']:[])]:['项目名称','分类','参考单价','服务时长','状态',...(canManage()?['操作']:[])],items.map(item=>employees?`<tr><td>${memberName(item.name)}</td><td>${esc(item.role||'服务人员')}</td><td>${activeBadge(item.active)}</td>${canManage()?`<td>${button('编辑','edit-employee','edit',`data-id="${esc(item.id)}"`,'button-small')}</td>`:''}</tr>`:`<tr><td class="cell-primary">${esc(item.name)}</td><td><span class="badge badge-gray">${esc(item.category)}</span></td><td class="cell-amount">¥ ${money(item.priceCents)}</td><td>${item.durationMinutes?`${num(item.durationMinutes)} 分钟`:'未设定'}</td><td>${activeBadge(item.active)}</td>${canManage()?`<td>${button('编辑','edit-project','edit',`data-id="${esc(item.id)}"`,'button-small')}</td>`:''}</tr>`),'还没有'+(employees?'人员':'服务项目'),'请先完善基础资料，服务登记与预约会使用这里的信息。')}</section>`;
  }
  function renderReports() {
    const report=state.report||{};const daily=Array.isArray(report.daily)?report.daily:[];const employees=Array.isArray(report.employees)?report.employees:[];
    return pageHeading(`<label class="field"><span class="sr-only">报表月份</span><input type="month" class="input" id="report-month" aria-label="报表月份" value="${esc(state.month)}"></label>${canManage()?`<a class="button" href="/api/export?month=${encodeURIComponent(state.month)}">${icon('download')}导出月度表</a>`:''}`)+`<div class="notice">${icon('shield')}<div>本页仅汇总正式业务记录。历史资料尚未核对、录入的部分不计入报表。收款与服务消耗分别计算。</div></div><div class="metrics-grid">${metric('本月收款',money(report.receiptsCents),'money','有效收款登记合计',true)}${metric('本月支出',money(report.expensesCents),'reports','有效支出登记合计',true)}${metric('本月退款',money(report.refundsCents),'refresh','有效退款登记合计',true)}${metric('资金净额',money(report.netCashCents),'money','收款 − 支出 − 退款',true)}</div><div class="source-summary">${[['服务消耗','¥ '+money(report.consumptionCents)],['项目登记笔数',num(report.visitCount)],['服务顾客数',num(report.customerCount)]].map(([label,value])=>`<div class="mini-stat"><div class="mini-stat-label">${label}</div><div class="mini-stat-value">${value}</div></div>`).join('')}</div><section class="panel"><div class="panel-header"><h2 class="panel-title">每日收款与服务汇总</h2><span class="period-chip">${esc(state.month)}</span></div>${table(['日期','收款金额','服务消耗','项目登记笔数'],daily.map(row=>`<tr><td>${esc(row.date)}</td><td class="cell-amount">¥ ${money(row.receiptsCents)}</td><td class="cell-amount">¥ ${money(row.consumptionCents)}</td><td>${num(row.visitCount)}</td></tr>`),'这个月没有收款或服务记录','切换月份查看其他期间，或先登记本月业务。')}</section><section class="panel"><div class="panel-header"><h2 class="panel-title">人员服务汇总</h2><span class="panel-subtitle">按登记的服务人员统计</span></div>${table(['服务人员','项目登记笔数','服务消耗'],employees.map(row=>`<tr><td>${memberName(row.name)}</td><td>${num(row.visitCount)}</td><td class="cell-amount">¥ ${money(row.consumptionCents)}</td></tr>`),'暂无人员服务数据','有效服务记录会归入对应人员。')}</section>`;
  }
  function renderLegacy() {
    if (state.legacyDetail) return renderLegacyDetail();
    const legacy=state.legacy||{};const files=filtered(legacy.files||[],['name','relativePath','category','year','month']); const issues=legacy.issues||[];const summary=legacy.summary||{};
    return pageHeading(button('重新读取','refresh','refresh'))+`<div class="notice">${icon('shield')}<div><strong>保留原始资料，核对后再登记。</strong> 本区按旧表原貌展示，不把名称相近、重复或不明确的记录自动合并为正式业务。</div></div><div class="source-summary">${[['已收录资料',num(summary.fileCount??legacy.files?.length??0)],['可查看工作表',num(summary.sheetCount??(legacy.files||[]).reduce((n,f)=>n+(f.sheetCount||0),0))],['核对事项与说明',num(summary.issueCount??issues.length)]].map(([label,value])=>`<div class="mini-stat"><div class="mini-stat-label">${label}</div><div class="mini-stat-value">${value}</div></div>`).join('')}</div><section class="panel"><div class="panel-header"><div><h2 class="panel-title">资料目录</h2><p class="panel-subtitle">按原始文件查找，点开查看工作表</p></div><span class="filter-count">共 ${files.length} 份</span></div><div class="toolbar">${search('搜索文件名称、路径、分类或年月')}</div>${table(['资料名称','分类','工作表','期间','整理状态','操作'],files.map(file=>`<tr><td><div class="cell-primary source-name">${esc(file.name)}</div><div class="source-path">${esc(file.relativePath)}</div></td><td>${esc(legacyCategory(file.category))}</td><td>${num(file.sheetCount)}</td><td>${esc(file.year||'—')}${file.month?` / ${esc(file.month)}`:''}</td><td>${statusBadge(file.status)}</td><td>${button('查看','view-source','eye',`data-id="${esc(file.id)}"`,'button-small')}</td></tr>`),state.query?'没有找到匹配资料':'尚未收录历史资料',state.query?'试试更短的文件名或年份。':'资料整理完成后，原始文件目录会显示在这里。')}</section>${renderIssues()}`;
  }
  function renderIssues() {
    const all=state.legacy?.issues||[]; const query=state.issueQuery.trim().toLowerCase();
    const matches=query?all.filter(item=>[item.message,item.fileName,item.relativePath,item.sheetName,item.cell].some(value=>String(value||'').toLowerCase().includes(query))):all;
    const pages=Math.max(1,Math.ceil(matches.length/25));state.issuePage=Math.min(state.issuePage,pages-1);
    const visible=matches.slice(state.issuePage*25,state.issuePage*25+25);
    const rows=visible.map(item=>{
      const severity={error:['需处理','badge-red'],warning:['待核对','badge-gold'],info:['说明','badge-gray']}[item.severity]||['待核对','badge-gold'];
      const details=item.details||{};const measures=item.code==='sales_channel_difference'?`<div class="cell-secondary">销售缓存：${esc(details.salesCachedValue??'未提供')} · 已填渠道：${esc(details.populatedChannelSum??'未提供')} · 差额：${esc(details.difference??'未提供')}</div>`:'';
      return `<tr><td><span class="badge ${severity[1]}">${severity[0]}</span></td><td class="source-name">${esc(item.message)}${measures}</td><td><div class="cell-primary source-name">${esc(item.fileName||'原始文件')}</div><div class="source-path">${esc(item.relativePath||'')}</div><div class="cell-secondary">${esc(item.sheetName||'')}${item.rowNumber?` · 第 ${esc(item.rowNumber)} 行`:''}${item.cell?` · ${esc(item.cell)}`:''}</div></td><td>${item.fileId?button('查看文件','view-source','eye',`data-id="${esc(item.fileId)}"`,'button-small'):'—'}</td></tr>`;
    });
    return `<section class="panel"><div class="panel-header"><div><h2 class="panel-title">核对事项与资料说明</h2><p class="panel-subtitle">包含口径提醒与待核实差异，不代表已经确认错误。</p></div><span class="period-chip">共 ${all.length} 项</span></div><div class="toolbar"><div class="search-box">${icon('search')}<input id="issue-search" class="input" type="search" aria-label="搜索核对事项" placeholder="搜索问题、文件或工作表" value="${esc(state.issueQuery)}"></div><span class="filter-count">匹配 ${matches.length} 项</span></div>${table(['程度','事项说明','来源位置','操作'],rows,'没有匹配的核对事项',query?'请调整搜索词后重试。':'当前资料清单没有列出核对事项。')}<div class="table-footer"><span>第 ${state.issuePage+1} / ${pages} 页 · 每页 25 项</span><div class="pagination"><button class="icon-button" type="button" data-action="issue-prev" aria-label="核对事项上一页" ${state.issuePage===0?'disabled':''}>${icon('back')}</button><button class="icon-button" type="button" data-action="issue-next" aria-label="核对事项下一页" ${state.issuePage+1>=pages?'disabled':''}>${icon('arrow')}</button></div></div></section>`;
  }
  function renderLegacyDetail() {
    const detail=state.legacyDetail; const sheets=detail.sheets||[]; const rows=state.sheetData?.rows||[];
    const total=state.sheetData?.total||0; const sheet=sheets.find(s=>s.id===state.sheetId);
    const columns=Array.from(new Set(rows.flatMap(row=>(row.cells||[]).map(cell=>cell.column)))).sort((a,b)=>Number(a)-Number(b));
    const rowHtml=rows.map(row=>`<tr><td class="cell-secondary">${esc(row.row)}</td><td>${row.converted?'<span class="badge">已转登记</span>':row.review?.decision==='confirmed'?'<span class="badge">已核对</span>':row.review?.decision==='rejected'?'<span class="badge badge-red">暂不采用</span>':'<span class="badge badge-gold">待核对</span>'}<div class="cell-secondary source-name">${esc(row.review?.note||'')}</div></td><td><div class="button-row">${button('核对','review-source',null,`data-id="${esc(row.sourceId)}"`,'button-small')}${row.candidateKind==='visit'&&row.review?.decision==='confirmed'&&!row.converted?button('转为登记','convert-source','plus',`data-id="${esc(row.sourceId)}"`,'button-small'):''}</div></td>${columns.map(column=>{const cell=(row.cells||[]).find(c=>c.column===column);return sourceCell(cell);}).join('')}</tr>`);
    return pageHeading(button('返回资料目录','source-back','back'))+`<div class="notice">${icon('shield')}<div>“核对”只保存对原始行的判断，不计入经营报表。已核对的到店明细可逐行映射顾客、人员和项目后转为正式登记。</div></div><section class="panel"><div class="panel-header"><div><h2 class="panel-title source-name">${esc(detail.file?.name||'原始资料')}</h2><p class="panel-subtitle source-path">${esc(detail.file?.relativePath||'')}</p></div><span class="badge badge-gray">原始内容保留</span></div><div class="toolbar"><div class="filter-row"><label class="field"><span>工作表</span><select class="input" id="source-sheet" aria-label="选择工作表">${sheets.map(s=>`<option value="${esc(s.id)}"${s.id===state.sheetId?' selected':''}>${esc(s.name)}（${num(s.rowCount)} 行）</option>`).join('')}</select></label><div class="search-box">${icon('search')}<input class="input" type="search" id="sheet-search" aria-label="搜索工作表内容" placeholder="搜索当前工作表内容" maxlength="100" value="${esc(state.sheetQuery)}"></div>${button('查找','sheet-search','search','','button-small')}</div></div>${!sheets.length?empty('该文件暂时没有可查看的工作表','原文件已留存，后续可按文件类型补充整理。'):table(['原行号','核对状态','操作',...columns.map(column=>`列 ${esc(column)}`)],rowHtml,'当前工作表没有匹配行','调整搜索词，或选择其他工作表。')}<div class="table-footer"><span>${sheet?`${esc(sheet.name)} · `:''}共 ${num(total)} 行${total?`，当前 ${state.sheetOffset+1}–${Math.min(state.sheetOffset+50,total)} 行`:''}</span><div class="pagination"><button class="icon-button" type="button" data-action="sheet-prev" aria-label="上一页" ${state.sheetOffset===0?'disabled':''}>${icon('back')}</button><button class="icon-button" type="button" data-action="sheet-next" aria-label="下一页" ${state.sheetOffset+50>=total?'disabled':''}>${icon('arrow')}</button></div></div></section>`;
  }
  function renderSettings() {
    const accounts=isAdmin()?`<section class="panel"><div class="panel-header"><h2 class="panel-title">成员账号</h2>${button('新增账号','new-user','plus','','button-small')}</div>${table(['姓名','登录账号','权限','状态','操作'],state.users.map(user=>`<tr><td>${memberName(user.name)}</td><td>${esc(user.username)}</td><td>${esc(roleLabels[user.role]||user.role)}</td><td>${activeBadge(user.active)}</td><td>${button('编辑','edit-user','edit',`data-id="${esc(user.id)}"`,'button-small')}</td></tr>`),'没有返回成员信息','请刷新后再试。')}</section>`:'';
    return pageHeading(isAdmin()?button('保存数据备份','backup','download','','button-primary'):'')+`<section class="panel"><div class="panel-header"><h2 class="panel-title">工作台状态</h2><span class="badge badge-gold">虚构数据演示</span></div><div class="panel-body"><div class="settings-list"><div class="setting-row"><div><div class="setting-title">本地业务工作台</div><p class="setting-description">虚构经营样例在首次创建管理员后载入，历史样表单独导入。</p></div><span class="setting-value">已连接</span></div>${isAdmin()?`<div class="setting-row"><div><div class="setting-title">数据备份</div><p class="setting-description">点击右上角保存当前业务数据。备份文件名将在完成后显示。</p></div>${icon('shield')}</div>`:''}<div class="setting-row"><div><div class="setting-title">账号权限</div><p class="setting-description">管理员可管理账号；店长可办理馆务并查看操作记录；员工可登记服务；只读成员只能查看。</p></div>${icon('lock')}</div></div></div></section>${accounts}<section class="panel"><div class="panel-header"><div><h2 class="panel-title">最近操作记录</h2><p class="panel-subtitle">系统记录的真实操作，便于追溯与核对</p></div><span class="period-chip">最近 ${state.audit.length} 条</span></div>${table(['操作时间','操作人','操作','对象'],state.audit.map(item=>`<tr><td>${esc(formatTime(item.createdAt||item.at||item.timestamp))}</td><td>${esc(item.userName||item.actorName||item.actor||item.username||'系统')}</td><td>${esc(auditAction(item.action))}</td><td class="source-name">${esc(item.description||item.entityName||auditEntity(item.entity||item.targetType))}</td></tr>`),'暂无操作记录','完成登记后，操作会留在这里。')}</section>`;
  }
  function auditAction(action) { return {create:'新增',update:'更新',void:'冲销',login:'登录',logout:'退出登录',setup:'创建管理员',backup:'创建备份',review:'核对资料',change_password:'修改密码',login_failed:'登录未成功',export:'导出报表'}[action] || action || '操作'; }
  function formatTime(value) { if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(date); }
  function legacyCategory(value) { return {daily_register:'每日登记',customer_projects:'顾客项目',customer_anniversaries:'顾客纪念日',business_document:'馆务文档',monthly_report:'月度报表',other_spreadsheet:'其他表格'}[value] || value || '未分类'; }
  function auditEntity(value) { return {customers:'顾客档案',employees:'服务人员',projects:'服务项目',visits:'服务登记',transactions:'收支登记',appointments:'预约安排',legacy:'历史资料',users:'成员账号',session:'登录会话',reports:'月度报表',backup:'数据备份'}[value] || value || '—'; }

  async function startWorkspace() {
    if(!state.session?.user){renderLogin();return;}
    state.month=localDate().slice(0,7);state.registrationTab='visits';state.peopleTab='employees';state.query='';const page=location.hash.slice(1);state.page=pageMeta[page]&&navAllowed(page)?page:'overview';state.loading=true;renderShell();await loadPage(true);
  }
  async function loadPage(reload = false) {
    const version=++state.loadVersion;state.loading=true;state.error='';renderShell();
    try {
      if(reload||!state.data) state.data=await api.bootstrap();
      if(state.page==='reports') state.report=await api.request(`/reports?month=${encodeURIComponent(state.month)}`);
      else if(state.page==='legacy'&&!state.legacyDetail) state.legacy=await api.request('/legacy');
      else if(state.page==='settings') {const values=await Promise.all([isAdmin()?api.request('/users'):Promise.resolve({items:[]}),api.request('/audit')]);state.users=values[0].items||[];state.audit=values[1].items||[];}
      if(version!==state.loadVersion)return;
    } catch(error){if(version!==state.loadVersion)return;state.error=error.message;}
    state.loading=false;renderShell();
  }
  async function navigate(page) { if(!pageMeta[page]||!navAllowed(page))return;state.page=page;state.query='';state.mobileOpen=false;state.legacyDetail=null;state.sheetData=null;history.replaceState(null,'',`#${page}`);await loadPage(); }

  function field(name,label,type='text',value='', options={}) {
    const attributes = `${options.required?' required':''}${options.min!==undefined?` min="${options.min}"`:''}${options.max!==undefined?` max="${options.max}"`:''}${options.step?` step="${options.step}"`:''}${options.minLength?` minlength="${options.minLength}"`:''}${options.maxLength?` maxlength="${options.maxLength}"`:''}${options.autocomplete?` autocomplete="${options.autocomplete}"`:''}${options.placeholder?` placeholder="${esc(options.placeholder)}"`:''}`;
    let input;
    if(type==='select')input=`<select name="${name}" id="field-${name}" class="input"${attributes}>${(options.options||[]).map(option=>{const val=typeof option==='object'?option.value:option;const text=typeof option==='object'?option.label:option;return `<option value="${esc(val)}"${String(value)===String(val)?' selected':''}>${esc(text)}</option>`;}).join('')}</select>`;
    else if(type==='textarea')input=`<textarea name="${name}" id="field-${name}" class="input"${attributes}>${esc(value)}</textarea>`;
    else input=`<input type="${type}" name="${name}" id="field-${name}" class="input" value="${esc(value)}"${attributes}>`;
    return `<div class="field${options.full?' field-full':''}"><label for="field-${name}">${label}${options.required?'<span class="required" aria-hidden="true">*</span>':''}</label>${input}${options.help?`<span class="field-help">${options.help}</span>`:''}</div>`;
  }
  const relationOptions = (entity, selected='', optional=false) => [{value:'',label:optional?'不关联顾客':'请选择'},...list(entity).filter(i=>i.active!==false||i.id===selected).map(i=>({value:i.id,label:i.name}))];
  function moneyCents(value) { const text=String(value).trim();if(!/^\d+(?:\.\d{1,2})?$/.test(text))throw new Error('金额请填写最多两位小数的非负数字。');const [whole,fraction='']=text.split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(!Number.isSafeInteger(cents))throw new Error('金额超出可登记范围。');return cents; }
  function openForm(title,description,fields,onSubmit,afterOpen,submitLabel='保存登记',note='') {
    dialog.innerHTML=`<form id="record-form"><div class="dialog-header"><div><h2 class="dialog-title" id="dialog-title">${title}</h2><p class="dialog-description">${description}</p></div><button type="button" class="icon-button" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-body"><div id="form-error" class="form-error" role="alert" hidden></div>${note?`<div class="form-note">${note}</div>`:''}<div class="form-grid">${fields}</div></div><div class="dialog-footer">${button('取消','close-dialog')}<button class="button button-primary" type="submit">${submitLabel}</button></div></form>`;
    let lastPayload=''; let mutationKey=newKey();
    dialog.showModal(); if(afterOpen)afterOpen(dialog);
    $('#record-form').addEventListener('submit',async event=>{
      event.preventDefault(); const form=event.currentTarget; const submit=form.querySelector('[type=submit]'); if(submit.disabled)return;
      const errorBox=$('#form-error'); errorBox.hidden=true; submit.disabled=true; const original=submit.textContent; submit.textContent='正在保存…';
      const values=Object.fromEntries(new FormData(form)); const payload=JSON.stringify(values);
      if(lastPayload && lastPayload!==payload)mutationKey=newKey(); lastPayload=payload; state.formMutationKey=mutationKey;
      try {
        await onSubmit(values); dialog.close(); toast('已保存');
        if(state.legacyDetail&&state.sheetId)await loadSheet(false);
        if(state.session?.user)await loadPage(true);
      } catch(error) { errorBox.textContent=error.message; errorBox.hidden=false; errorBox.scrollIntoView({block:'nearest'}); }
      finally { state.formMutationKey=null; submit.disabled=false; submit.textContent=original; }
    });
  }
  function customerForm(id) {
    if(!canWrite())return;const item=list('customers').find(x=>x.id===id)||{};
    const fields=field('name','顾客姓名','text',item.name,{required:true,maxLength:60})+field('phone','联系电话','tel',item.phone,{maxLength:30,autocomplete:'tel'})+field('level','顾客类型','select',item.level||'普通',{options:['普通','会员']})+(id?field('active','档案状态','select',item.active!==false?'true':'false',{options:[{value:'true',label:'使用中'},{value:'false',label:'停用'}]}):'')+field('notes','备注','textarea',item.notes,{full:true,maxLength:2000,help:'可记录服务偏好等必要信息，请避免无关的敏感资料。'});
    openForm(id?'编辑顾客档案':'新增顾客档案','带 * 的项目为必填项。',fields,async values=>{const body={...values,name:values.name.trim(),phone:values.phone.trim(),active:values.active!=='false'};if(id)await api.update('customers',id,{...body,version:item.version});else await api.create('customers',body);});
  }
  function employeeForm(id) { if(!canManage())return;const item=list('employees').find(x=>x.id===id)||{};openForm(id?'编辑服务人员':'新增服务人员','服务人员用于业务归属；登录账号在系统管理中单独创建。',field('name','姓名','text',item.name,{required:true,maxLength:60})+field('role','岗位','text',item.role||'美容师',{required:true,maxLength:60})+(id?field('active','使用状态','select',item.active!==false?'true':'false',{options:[{value:'true',label:'使用中'},{value:'false',label:'停用'}]}):''),async values=>{const body={...values,name:values.name.trim(),active:values.active!=='false'};if(id)await api.update('employees',id,{...body,version:item.version});else await api.create('employees',body);}); }
  function projectForm(id) {if(!canManage())return;const item=list('projects').find(x=>x.id===id)||{};openForm(id?'编辑服务项目':'新增服务项目','参考单价用于辅助登记，实际消耗金额以当次服务为准。',field('name','项目名称','text',item.name,{required:true,maxLength:100})+field('category','项目分类','select',item.category||'护理',{options:['护理','产品','其他']})+field('price','参考单价（元）','number',item.priceCents!==undefined?(item.priceCents/100).toFixed(2):'',{required:true,min:0,step:'0.01'})+field('durationMinutes','服务时长（分钟）','number',item.durationMinutes||60,{min:5,max:1440,step:1,required:true})+(id?field('active','使用状态','select',item.active!==false?'true':'false',{options:[{value:'true',label:'使用中'},{value:'false',label:'停用'}]}):''),async values=>{const body={name:values.name.trim(),category:values.category,priceCents:moneyCents(values.price),durationMinutes:Number(values.durationMinutes),active:values.active!=='false'};if(id)await api.update('projects',id,{...body,version:item.version});else await api.create('projects',body);});}
  function requireRelations() {const missing=[['customers','顾客档案'],['employees','服务人员'],['projects','服务项目']].filter(([key])=>!list(key).some(i=>i.active!==false)).map(([,label])=>label);if(missing.length){toast(`请先添加${missing.join('、')}，再登记业务。`,true);return false;}return true;}
  function visitForm() {if(!canWrite()||!requireRelations())return;openForm('登记到店服务','服务消耗与收款分别登记；同一次服务请勿重复提交。',field('date','服务日期','date',today(),{required:true,max:today()})+field('customerId','顾客','select','',{required:true,options:relationOptions('customers')})+field('employeeId','服务人员','select','',{required:true,options:relationOptions('employees')})+field('projectId','服务项目','select','',{required:true,options:relationOptions('projects')})+field('quantity','本项目数量','number',1,{required:true,min:1,max:10000,step:1})+field('consumption','本次消耗金额（元）','number','',{required:true,min:0,step:'0.01',help:'按实际业务填写，不代表本次实收。'})+field('notes','服务备注','textarea','',{full:true,maxLength:2000}),async values=>{const {consumption,...rest}=values;await api.create('visits',{...rest,quantity:Number(values.quantity),consumptionCents:moneyCents(consumption)});},root=>{const update=()=>{const project=list('projects').find(p=>p.id===$('[name=projectId]',root).value);const quantity=Number($('[name=quantity]',root).value);if(project&&Number.isFinite(quantity))$('[name=consumption]',root).value=(project.priceCents*quantity/100).toFixed(2);};$('[name=projectId]',root).addEventListener('change',update);$('[name=quantity]',root).addEventListener('change',update);});}
  function transactionForm() {if(!canManage())return;openForm('登记收支','请按实际收付填写，金额为正数，方向由业务类型决定。',field('date','收付日期','date',today(),{required:true,max:today()})+field('kind','业务类型','select','receipt',{options:[{value:'receipt',label:'收款'},{value:'expense',label:'支出'},{value:'refund',label:'退款'}]})+field('category','收支分类','text','',{required:true,maxLength:100,placeholder:'如：服务收款、采购支出'})+field('amount','金额（元）','number','',{required:true,min:0.01,step:'0.01'})+field('method','收付方式','select','微信',{options:['微信','支付宝','现金','银行卡','其他']})+field('customerId','关联顾客','select','',{options:relationOptions('customers','',true)})+field('notes','备注','textarea','',{full:true,maxLength:2000}),async values=>{const {amount,...rest}=values;await api.create('transactions',{...rest,customerId:values.customerId||null,amountCents:moneyCents(amount)});});}
  function appointmentForm(id) {if(!canWrite()||!id&&!requireRelations())return;const item=list('appointments').find(x=>x.id===id)||{};openForm(id?'编辑预约':'安排到店预约','预约状态用于安排服务；完成预约后仍需单独登记实际服务。',field('date','预约日期','date',item.date||today(),{required:true})+field('time','到店时间','time',item.time||'10:00',{required:true})+field('customerId','顾客','select',item.customerId||'',{required:true,options:relationOptions('customers',item.customerId)})+field('employeeId','服务人员','select',item.employeeId||'',{required:true,options:relationOptions('employees',item.employeeId)})+field('projectId','服务项目','select',item.projectId||'',{required:true,options:relationOptions('projects',item.projectId)})+(id?field('status','预约状态','select',item.status,{options:[{value:'scheduled',label:'待到店'},{value:'completed',label:'已完成'},{value:'cancelled',label:'已取消'}]}):'')+field('notes','预约备注','textarea',item.notes,{full:true,maxLength:2000}),async values=>{const body={...values,status:values.status||'scheduled'};if(id)await api.update('appointments',id,{...body,version:item.version});else await api.create('appointments',body);});}
  function voidForm(entity,id) {if(!canManage()||!['visits','transactions'].includes(entity))return;const item=list(entity).find(x=>x.id===id);if(!item)return;const title=entity==='visits'?'冲销服务登记':'冲销收支登记';openForm(title,'请填写原因，原记录和冲销操作都会保留。',field('reason','冲销原因','textarea','',{required:true,full:true,minLength:2,maxLength:500}),async values=>api.request(`/${entity}/${encodeURIComponent(id)}/void`,{method:'POST',body:{reason:values.reason.trim()}}),null,'确认冲销',`${esc(item.date)} · ${esc(item.customerName||names('customers',item.customerId))} · ¥ ${money(entity==='visits'?item.consumptionCents:item.amountCents)}<br>冲销后该记录不再计入有效业务汇总。`);}
  function userForm() {if(!isAdmin())return;openForm('新增成员账号','为每位使用者建立独立账号，操作记录将保留归属。',field('name','成员姓名','text','',{required:true,maxLength:60})+field('username','登录账号','text','',{required:true,minLength:3,maxLength:60,autocomplete:'off'})+field('password','初始密码','password','',{required:true,minLength:12,maxLength:128,autocomplete:'new-password',help:'至少 12 位，须包含字母与数字。'})+field('role','访问权限','select','staff',{options:[{value:'staff',label:'员工 · 服务与顾客登记'},{value:'manager',label:'店长 · 馆务与财务'},{value:'viewer',label:'只读成员 · 仅查看'},{value:'admin',label:'管理员 · 全部管理权限'}]}),async values=>api.create('users',values));}
  async function loadSource(id) {try{state.loading=true;renderShell();state.legacyDetail=await api.request(`/legacy/files/${encodeURIComponent(id)}`);state.sheetId=state.legacyDetail.sheets?.[0]?.id||null;state.sheetOffset=0;state.sheetQuery='';if(state.sheetId)await loadSheet(false);state.loading=false;renderShell();}catch(error){state.loading=false;state.legacyDetail=null;renderShell();toast(error.message,true);}}
  async function loadSheet(render=true) {if(!state.sheetId)return;try{state.sheetData=await api.request(`/legacy/sheets/${encodeURIComponent(state.sheetId)}?offset=${state.sheetOffset}&limit=50&q=${encodeURIComponent(state.sheetQuery)}`);if(render)renderShell();}catch(error){toast(error.message,true);if(!render)throw error;}}

  function sourcePreview(row) {
    return `<strong>${esc(state.legacyDetail?.file?.name)} · ${esc(state.sheetData?.sheet?.name)} · 原第 ${esc(row.row)} 行</strong><br>${(row.cells||[]).filter(cell=>cell.value!==null&&cell.value!==''||cell.formula||cell.formulaTokens||cell.cacheStatus).map(cell=>`${esc(cell.address)}：${esc(cell.value??'无缓存值')}${cell.formula||cell.formulaTokens||cell.cacheStatus?' <span class="badge badge-gold">公式缓存 · 未重算</span>':''}${cell.formula?` <span class="cell-secondary">${esc(cell.formula)}</span>`:''}`).join('　/　')}`;
  }
  function sourceCell(cell) {
    if(!cell)return '<td class="source-name"></td>';
    const formula=!!(cell.formula||cell.formulaTokens||cell.cacheStatus);
    const label=cell.formulaTokens?'旧格式公式缓存':'公式缓存';
    const title=[cell.address,cell.formula,formula?'未在 Excel 中重算':null].filter(Boolean).join(' · ');
    return `<td class="source-name" title="${esc(title)}">${esc(cell.value??(formula?'无缓存值':''))}${formula?`<div><span class="badge badge-gold">${label}</span><span class="cell-secondary"> 未重算</span></div>`:''}</td>`;
  }
  function sourceReviewForm(id) {
    if(!canManage())return; const row=state.sheetData?.rows?.find(item=>item.sourceId===id); if(!row)return;
    openForm('核对原始记录','核对结果仅附在原始记录上，不会自动入账。',
      field('decision','核对结论','select',row.review?.decision||'',{required:true,full:true,options:[{value:'',label:'请选择核对结论'},{value:'confirmed',label:'已核对 · 确认原记录内容'},{value:'rejected',label:'暂不采用 · 内容有误或证据不足'}]})+
      field('note','核对说明','textarea',row.review?.note||'',{required:true,full:true,maxLength:2000,help:'请注明依据、发现的差异或不采用的原因。'}),
      async values=>api.request('/legacy/reviews',{method:'POST',body:{sourceId:id,...values}}),null,'保存核对结论',sourcePreview(row));
  }
  function sourceConvertForm(id) {
    if(!canManage()||!requireRelations())return; const row=state.sheetData?.rows?.find(item=>item.sourceId===id);
    if(!row||row.candidateKind!=='visit'||row.review?.decision!=='confirmed'||row.converted)return;
    openForm('把历史服务转为正式登记','请逐项确认归属与金额，保存后将计入所选日期的经营报表。',
      field('date','实际服务日期','date','',{required:true,max:today(),help:'必须按原始记录确认日期，请勿使用整理日期。'})+
      field('customerId','对应顾客档案','select','',{required:true,options:relationOptions('customers')})+
      field('employeeId','对应服务人员','select','',{required:true,options:relationOptions('employees')})+
      field('projectId','对应服务项目','select','',{required:true,options:relationOptions('projects')})+
      field('quantity','本项目数量','number',1,{required:true,min:1,max:10000,step:1})+
      field('consumption','核实后的消耗金额（元）','number','',{required:true,min:0,step:'0.01'})+
      field('notes','登记说明','textarea','',{full:true,maxLength:2000,help:'系统会保留与原始行的关联，同一原始行只能转为登记一次。'}),
      async values=>{const {consumption,...body}=values;await api.request('/legacy/convert',{method:'POST',body:{...body,sourceId:id,quantity:Number(values.quantity),consumptionCents:moneyCents(consumption)}});},null,'确认转为正式登记',sourcePreview(row));
  }
  function editUserForm(id) {
    if(!isAdmin())return;const item=state.users.find(user=>user.id===id);if(!item)return;
    openForm('编辑成员账号','更改后，该账号需要重新登录。当前管理员不能停用或降低自己的权限。',
      field('name','成员姓名','text',item.name,{required:true,maxLength:60})+
      field('role','访问权限','select',item.role,{options:Object.entries(roleLabels).map(([value,label])=>({value,label}))})+
      field('active','账号状态','select',item.active!==false?'true':'false',{options:[{value:'true',label:'使用中'},{value:'false',label:'停用'}]})+
      field('password','重置密码（选填）','password','',{minLength:12,maxLength:128,autocomplete:'new-password',help:'留空保留原密码；新密码至少 12 位，须包含字母与数字。'}),
      async values=>{await api.update('users',id,{...values,active:values.active==='true'});if(id===state.session.user.id){state.session=await api.session();state.data=null;renderLogin();}},null,'保存账号设置');
  }
  function passwordForm() {
    openForm('修改我的密码','新密码至少 12 位，须包含字母与数字。',
      field('currentPassword','当前密码','password','',{required:true,full:true,autocomplete:'current-password'})+
      field('password','新密码','password','',{required:true,full:true,minLength:12,maxLength:128,autocomplete:'new-password'})+
      field('confirmation','确认新密码','password','',{required:true,full:true,minLength:12,maxLength:128,autocomplete:'new-password'}),
      async values=>{if(values.password!==values.confirmation)throw new Error('两次输入的新密码不一致。');state.session=await api.request('/password',{method:'POST',body:{currentPassword:values.currentPassword,password:values.password}});},null,'更新密码');
  }

  document.addEventListener('click',async event=>{
    const target=event.target.closest('[data-action],[data-page]');if(!target||target.disabled)return;
    if(target.dataset.page){await navigate(target.dataset.page);return;}
    const action=target.dataset.action;const id=target.dataset.id;
    try {
      if(action==='close-dialog')dialog.close();
      else if(action==='toggle-nav'){state.mobileOpen=!state.mobileOpen;renderShell();}
      else if(action==='close-nav'){state.mobileOpen=false;renderShell();}
      else if(action==='refresh')await loadPage(true);
      else if(action==='logout'){await api.request('/logout',{method:'POST',body:{}});state.session=await api.session();state.data=null;state.legacy=null;state.report=null;state.users=[];state.audit=[];if(dialog.open)dialog.close();renderLogin();}
      else if(action==='new-customer'||action==='edit-customer')customerForm(id);
      else if(action==='new-employee'||action==='edit-employee')employeeForm(id);
      else if(action==='new-project'||action==='edit-project')projectForm(id);
      else if(action==='new-visit')visitForm();
      else if(action==='new-transaction')transactionForm();
      else if(action==='new-appointment'||action==='edit-appointment')appointmentForm(id);
      else if(action==='new-user')userForm();
      else if(action==='edit-user')editUserForm(id);
      else if(action==='password')passwordForm();
      else if(action==='void-record')voidForm(target.dataset.entity,id);
      else if(action==='review-source')sourceReviewForm(id);
      else if(action==='convert-source')sourceConvertForm(id);
      else if(action==='registration-tab'){state.registrationTab=target.dataset.tab;state.query='';renderShell();}
      else if(action==='people-tab'){state.peopleTab=target.dataset.tab;state.query='';renderShell();}
      else if(action==='issue-prev'||action==='issue-next'){state.issuePage=Math.max(0,state.issuePage+(action==='issue-next'?1:-1));renderShell();$('#issue-search')?.focus();}
      else if(action==='view-source')await loadSource(id);
      else if(action==='source-back'){state.legacyDetail=null;state.sheetData=null;state.query='';renderShell();}
      else if(action==='sheet-search'){state.sheetQuery=$('#sheet-search')?.value||'';state.sheetOffset=0;await loadSheet();}
      else if(action==='sheet-prev'||action==='sheet-next'){state.sheetOffset=Math.max(0,state.sheetOffset+(action==='sheet-next'?50:-50));await loadSheet();}
      else if(action==='backup'){target.disabled=true;target.textContent='正在保存…';try{const result=await api.request('/backup',{method:'POST',body:{}});dialog.innerHTML=`<div class="dialog-header"><h2 class="dialog-title" id="dialog-title">备份已保存</h2>${button('关闭','close-dialog')}</div><div class="dialog-body"><p class="page-intro">当前业务数据已保存到以下文件：</p><p class="source-name backup-path">${esc(result.filename)}</p><p class="page-intro">${esc(formatTime(result.createdAt))}</p></div>`;dialog.showModal();await loadPage();}finally{target.disabled=false;target.innerHTML=icon('download')+'保存数据备份';}}
      else if(action==='retry-start')await initialize();
    }catch(error){toast(error.message,true);}
  });
  document.addEventListener('input',event=>{
    if(event.isComposing)return;
    if(event.target.id==='page-search'||event.target.id==='issue-search'){
      const input=event.target; const id=input.id; const start=input.selectionStart; const end=input.selectionEnd;
      if(id==='page-search')state.query=input.value;else{state.issueQuery=input.value;state.issuePage=0;}
      $('#main-content').innerHTML=renderPage(); const replacement=$('#'+id);replacement?.focus();replacement?.setSelectionRange(start,end);
    }
  });
  document.addEventListener('compositionend',event=>{if(event.target.id==='page-search'||event.target.id==='issue-search')event.target.dispatchEvent(new Event('input',{bubbles:true}));});
  document.addEventListener('keydown',event=>{
    if(!event.target.matches('.tab')||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault(); const tabs=Array.from(event.target.closest('.tabs').querySelectorAll('.tab'));
    let index=tabs.indexOf(event.target);index=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    tabs[index].click();document.querySelector('.tab.active')?.focus();
  });
  document.addEventListener('change',async event=>{if(event.target.id==='report-month'){state.month=event.target.value||localDate().slice(0,7);await loadPage();}else if(event.target.id==='source-sheet'){state.sheetId=event.target.value;state.sheetOffset=0;state.sheetQuery='';await loadSheet();}});
  document.addEventListener('keydown',async event=>{if(event.target.id==='sheet-search'&&event.key==='Enter'){event.preventDefault();state.sheetQuery=event.target.value;state.sheetOffset=0;await loadSheet();}if(event.key==='Escape'&&state.mobileOpen){state.mobileOpen=false;renderShell();}});
  window.addEventListener('hashchange',()=>{const page=location.hash.slice(1);if(pageMeta[page]&&state.session?.user)navigate(page);});
  async function initialize() {
    app.innerHTML=`<main class="loading-page" id="main-content"><div class="loading-page-content">${brand()}${loading()}</div></main>`;
    try{state.session=await api.session();if(state.session.user)await startWorkspace();else renderLogin();}
    catch(error){app.innerHTML=`<main class="loading-page" id="main-content"><div class="connection-error">${icon('alert')}<h2>暂时无法打开工作台</h2><p>${esc(error.message)}</p>${button('重新连接','retry-start','refresh','','button-primary')}</div></main>`;}
  }
  initialize();
})();
