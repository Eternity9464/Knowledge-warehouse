const $ = (id) => document.getElementById(id);
const state = { entries: [], bookmarks: [], files: [], page: 'config', deviceType: '', brand: '', model: '', search: '', bookmarkSearch: '', bookmarkCategory: '', fileSearch: '', fileType: '', fileCategory: '', selected: null, editing: null, editingBookmark: null, editingFile: null, csrf: null };
const text = (value) => String(value ?? '');
const unique = (items) => [...new Set(items)].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
const date = (value) => value ? new Date(value).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }) : '';
const tags = (value) => text(value).split(/[,，]/).map((s) => s.trim()).filter(Boolean);

function showToast(message) {
  const toast = $('toast'); toast.textContent = message; toast.classList.add('show');
  clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove('show'), 3000);
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return; } catch (_) {}
  }
  const field = document.createElement('textarea');
  field.value = value; field.style.position = 'fixed'; field.style.opacity = '0';
  document.body.append(field); field.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } finally { field.remove(); }
  if (!copied) throw new Error('浏览器未允许复制，请手动选择内容');
}

async function api(path, options = {}) {
  const isForm = options.body instanceof FormData;
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { ...(!isForm ? { 'Content-Type': 'application/json' } : {}), ...(state.csrf ? { 'X-CSRF-Token': state.csrf } : {}) },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/api/login') showLogin();
  if (!response.ok) throw new Error(data.error || `请求失败 (${response.status})`);
  return data;
}

function showLogin() {
  $('app-shell').classList.add('hidden'); $('login-screen').classList.remove('hidden');
  $('password').value = ''; $('password').focus();
}

function showApp() {
  $('login-screen').classList.add('hidden'); $('app-shell').classList.remove('hidden');
}

function option(value, label = value) {
  const el = document.createElement('option'); el.value = value; el.textContent = label; return el;
}

function fillSelect(el, values, allLabel, selected) {
  el.replaceChildren(option('', allLabel), ...values.map((v) => option(v)));
  el.value = selected;
}

function renderNavigation(types, brands) {
  $('type-count').textContent = types.length;
  $('type-list').replaceChildren(...types.map((type) => {
    const button = document.createElement('button'); button.className = `brand-item${state.deviceType === type ? ' active' : ''}`;
    const glyph = document.createElement('span'); glyph.className = 'brand-glyph'; glyph.textContent = type.slice(0, 1);
    const name = document.createElement('span'); name.textContent = type;
    const count = document.createElement('span'); count.className = 'item-count'; count.textContent = state.entries.filter((e) => e.device_type === type).length;
    button.append(glyph, name, count);
    button.onclick = () => { state.deviceType = type; state.brand = ''; state.model = ''; showPage('config'); render(); };
    return button;
  }));
  $('brand-count').textContent = brands.length;
  $('brand-list').replaceChildren(...brands.map((brand) => {
    const button = document.createElement('button'); button.className = `brand-item${state.brand === brand ? ' active' : ''}`;
    const glyph = document.createElement('span'); glyph.className = 'brand-glyph'; glyph.textContent = brand.slice(0, 1).toUpperCase();
    const name = document.createElement('span'); name.textContent = brand;
    const count = document.createElement('span'); count.className = 'item-count'; count.textContent = state.entries.filter((e) => e.brand === brand && (!state.deviceType || e.device_type === state.deviceType)).length;
    button.append(glyph, name, count);
    button.onclick = () => { state.brand = brand; state.model = ''; showPage('config'); render(); };
    return button;
  }));
  $('home-nav').classList.toggle('active', state.page === 'config' && !state.deviceType && !state.brand);
}

function makeCard(entry) {
  const card = document.createElement('button'); card.type = 'button'; card.className = 'entry-card';
  const top = document.createElement('div'); top.className = 'card-top';
  const brand = document.createElement('span'); brand.className = 'card-brand'; brand.textContent = `◇  ${entry.device_type} · ${entry.brand}`;
  const arrow = document.createElement('span'); arrow.className = 'card-arrow'; arrow.textContent = '↗'; top.append(brand, arrow);
  const title = document.createElement('h3'); title.textContent = entry.title;
  const model = document.createElement('div'); model.className = 'card-model'; model.textContent = entry.model;
  const tagWrap = document.createElement('div'); tagWrap.className = 'card-tags';
  (tags(entry.tags).length ? tags(entry.tags).slice(0, 3) : [entry.category || '配置']).forEach((tag) => {
    const item = document.createElement('span'); item.className = 'card-tag'; item.textContent = tag; tagWrap.append(item);
  });
  const footer = document.createElement('div'); footer.className = 'card-footer';
  const version = document.createElement('span'); version.textContent = entry.version || '通用配置';
  const updated = document.createElement('span'); updated.textContent = `更新于 ${date(entry.updated_at)}`;
  footer.append(version, updated); card.append(top, title, model, tagWrap, footer);
  card.onclick = () => openDetail(entry.id);
  return card;
}

function render() {
  const types = unique(state.entries.map((e) => e.device_type));
  if (state.deviceType && !types.includes(state.deviceType)) state.deviceType = '';
  const typedEntries = state.entries.filter((e) => !state.deviceType || e.device_type === state.deviceType);
  const brands = unique(typedEntries.map((e) => e.brand));
  if (state.brand && !brands.includes(state.brand)) state.brand = '';
  const allModels = unique(typedEntries.filter((e) => !state.brand || e.brand === state.brand).map((e) => e.model));
  if (state.model && !allModels.includes(state.model)) state.model = '';
  $('entry-stat').textContent = state.entries.length;
  $('type-stat').textContent = types.length;
  $('brand-stat').textContent = unique(state.entries.map((e) => e.brand)).length;
  $('model-stat').textContent = new Set(state.entries.map((e) => `${e.device_type}\0${e.brand}\0${e.model}`)).size;
  $('page-title').textContent = state.brand ? `${state.brand} ${state.deviceType ? `${state.deviceType}` : '设备'}配置` : state.deviceType ? `${state.deviceType}配置知识库` : '网络设备配置知识库';
  if (state.page === 'config') $('breadcrumb-current').textContent = state.brand || state.deviceType || '配置总览';
  renderNavigation(types, brands);
  fillSelect($('type-filter'), types, '全部类型', state.deviceType);
  fillSelect($('brand-filter'), brands, '全部品牌', state.brand);
  fillSelect($('model-filter'), allModels, '全部型号', state.model);
  $('model-chips').replaceChildren(...(['', ...allModels].map((model) => {
    const chip = document.createElement('button'); chip.type = 'button'; chip.className = `chip${state.model === model ? ' active' : ''}`;
    chip.textContent = model || '全部型号'; chip.onclick = () => { state.model = model; render(); }; return chip;
  })));
  const term = state.search.trim().toLocaleLowerCase();
  const filtered = state.entries.filter((e) => (!state.deviceType || e.device_type === state.deviceType) && (!state.brand || e.brand === state.brand) && (!state.model || e.model === state.model) && (!term || [e.title, e.device_type, e.brand, e.model, e.category, e.version, e.tags, e.content, e.notes].some((v) => text(v).toLocaleLowerCase().includes(term))));
  $('result-count').textContent = `${filtered.length} 条配置`;
  $('entry-grid').replaceChildren(...filtered.map(makeCard));
  $('empty-state').classList.toggle('hidden', filtered.length > 0);
  if (!filtered.length) {
    $('empty-title').textContent = state.entries.length ? '没有找到匹配的配置' : '还没有设备配置';
    $('empty-copy').textContent = state.entries.length ? '试试更换关键词、设备类型、品牌或型号。' : '创建第一条配置，将设备经验保存到知识库。';
    $('empty-new').classList.toggle('hidden', state.entries.length > 0);
  }
  updateEditorSuggestions();
}

const pickerConfig = {
  brand: { input: 'field-brand', toggle: 'brand-toggle', menu: 'brand-options', label: '品牌' },
  model: { input: 'field-model', toggle: 'model-toggle', menu: 'model-options', label: '型号' },
  bookmarkCategory: { input: 'bookmark-category-field', toggle: 'bookmark-category-toggle', menu: 'bookmark-category-options', label: '网址分类' },
  fileUploadCategory: { input: 'file-upload-category', toggle: 'file-upload-category-toggle', menu: 'file-upload-category-options', label: '文件分类' },
  fileCategory: { input: 'file-category-field', toggle: 'file-category-toggle', menu: 'file-category-options', label: '文件分类' },
};
const pickerChoices = Object.fromEntries(Object.keys(pickerConfig).map((name) => [name, []]));

function closePickers() {
  for (const picker of Object.values(pickerConfig)) {
    $(picker.menu).classList.add('hidden');
    $(picker.input).setAttribute('aria-expanded', 'false');
    $(picker.toggle).setAttribute('aria-expanded', 'false');
  }
}

function renderPicker(name, showAll = false) {
  const picker = pickerConfig[name];
  const input = $(picker.input);
  const menu = $(picker.menu);
  const query = showAll ? '' : input.value.trim().toLocaleLowerCase();
  const matches = pickerChoices[name].filter((value) => value.toLocaleLowerCase().includes(query));
  menu.replaceChildren(...matches.map((value) => {
    const item = document.createElement('button');
    item.type = 'button'; item.className = 'suggest-option'; item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(value === input.value)); item.textContent = value;
    item.onclick = () => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); closePickers(); input.focus(); };
    return item;
  }));
  if (!matches.length) {
    const empty = document.createElement('span'); empty.className = 'suggest-empty';
    empty.textContent = query ? '没有匹配项，可直接输入新名称' : `暂无已添加的${picker.label}`;
    menu.append(empty);
  }
}

function openPicker(name, showAll = false) {
  const picker = pickerConfig[name];
  closePickers(); renderPicker(name, showAll);
  $(picker.menu).classList.remove('hidden');
  $(picker.input).setAttribute('aria-expanded', 'true');
  $(picker.toggle).setAttribute('aria-expanded', 'true');
}

function updatePickerChoices(name, values) {
  pickerChoices[name] = unique(values.filter(Boolean));
  if (!$(pickerConfig[name].menu).classList.contains('hidden')) renderPicker(name);
}

function updateEditorSuggestions() {
  const type = $('field-device-type').value.trim();
  const brand = $('field-brand').value.trim();
  const choices = unique(['交换机', '路由器', '防火墙', '无线AP', '负载均衡', ...state.entries.map((e) => e.device_type)]);
  $('device-type-options').replaceChildren(...choices.map((v) => option(v)));
  const typed = state.entries.filter((e) => !type || e.device_type === type);
  updatePickerChoices('brand', typed.map((e) => e.brand));
  updatePickerChoices('model', typed.filter((e) => !brand || e.brand === brand).map((e) => e.model));
}

async function loadEntries() {
  $('loading-state').classList.remove('hidden'); $('entry-grid').replaceChildren(); $('empty-state').classList.add('hidden');
  try { state.entries = (await api('/api/entries')).entries; render(); }
  catch (error) { if (!$('app-shell').classList.contains('hidden')) showToast(error.message); }
  finally { $('loading-state').classList.add('hidden'); }
}

function addMeta(parent, value) {
  if (!value) return;
  const pill = document.createElement('span'); pill.className = 'meta-pill'; pill.textContent = value; parent.append(pill);
}

function openDetail(id) {
  const entry = state.entries.find((e) => e.id === id); if (!entry) return;
  state.selected = id;
  $('detail-path').textContent = `${entry.device_type} / ${entry.brand} / ${entry.model}`;
  $('detail-title').textContent = entry.title;
  const meta = $('detail-meta'); meta.replaceChildren();
  addMeta(meta, entry.category); addMeta(meta, entry.version); tags(entry.tags).forEach((tag) => addMeta(meta, tag));
  $('detail-content').textContent = entry.content;
  $('notes-section').classList.toggle('hidden', !entry.notes);
  $('detail-notes').textContent = entry.notes;
  $('detail-dates').textContent = `创建于 ${date(entry.created_at)} · 更新于 ${date(entry.updated_at)}`;
  $('detail-dialog').showModal();
}

function openEditor(id = null) {
  state.editing = id;
  const entry = state.entries.find((e) => e.id === id);
  $('editor-form').reset(); $('editor-error').textContent = '';
  $('editor-title').textContent = entry ? '编辑设备配置' : '新建设备配置';
  $('save-btn').textContent = entry ? '保存更改' : '保存配置';
  for (const field of ['device_type', 'brand', 'model', 'title', 'category', 'version', 'tags', 'content', 'notes']) {
    $('editor-form').elements[field].value = entry?.[field] || (field === 'device_type' ? (state.deviceType || '交换机') : field === 'brand' ? state.brand : field === 'model' ? state.model : '');
  }
  closePickers(); updateEditorSuggestions(); $('editor-dialog').showModal(); $('field-device-type').focus();
}

async function saveEntry(event) {
  event.preventDefault();
  const button = $('save-btn'); button.disabled = true; $('editor-error').textContent = '';
  const payload = Object.fromEntries(new FormData($('editor-form')).entries());
  try {
    const saved = await api(state.editing ? `/api/entries/${state.editing}` : '/api/entries', { method: state.editing ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    const index = state.entries.findIndex((e) => e.id === saved.entry.id);
    if (index >= 0) state.entries[index] = saved.entry; else state.entries.push(saved.entry);
    state.deviceType = saved.entry.device_type; state.brand = saved.entry.brand; state.model = saved.entry.model; state.search = ''; $('search').value = '';
    $('editor-dialog').close(); render(); showToast(state.editing ? '配置已更新' : '配置已创建');
    if (state.editing) { $('detail-dialog').close(); openDetail(saved.entry.id); }
  } catch (error) { $('editor-error').textContent = error.message; }
  finally { button.disabled = false; }
}

async function deleteEntry() {
  const entry = state.entries.find((e) => e.id === state.selected); if (!entry) return;
  if (!confirm(`确定删除“${entry.title}”吗？此操作无法撤销。`)) return;
  try {
    await api(`/api/entries/${entry.id}`, { method: 'DELETE' });
    state.entries = state.entries.filter((e) => e.id !== entry.id);
    $('detail-dialog').close(); render(); showToast('配置已删除');
  } catch (error) { showToast(error.message); }
}

function showPage(page) {
  state.page = ['config', 'bookmarks', 'files'].includes(page) ? page : 'config';
  for (const name of ['config', 'bookmarks', 'files']) {
    $(`${name}-page`).classList.toggle('hidden', name !== state.page);
    $(`${name === 'config' ? 'home' : name}-nav`).classList.toggle('active', name === state.page && (name !== 'config' || (!state.deviceType && !state.brand)));
  }
  $('breadcrumb-current').textContent = state.page === 'config' ? (state.brand || state.deviceType || '配置总览') : (state.page === 'bookmarks' ? '网址收藏' : '文件存储');
  $('sidebar').classList.remove('open');
  const hash = state.page === 'config' ? '#config' : `#${state.page}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function element(tag, className, value) {
  const node = document.createElement(tag); if (className) node.className = className;
  if (value !== undefined) node.textContent = value; return node;
}

const actionIconPaths = {
  copy: ['<rect x="8" y="8" width="13" height="13" rx="2"/>', '<path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'],
  edit: ['<path d="M12 20h9"/>', '<path d="m16 4 4 4-11 11-5 1 1-5L16 4z"/>'],
  delete: ['<path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6M10 10v7m4-7v7"/>'],
  download: ['<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>'],
  category: ['<path d="M3 3h9l9 9-9 9-9-9V3zM8 8h.01"/>'],
};

function iconAction(tag, label, icon, extraClass = '') {
  const action = element(tag, `action-icon ${extraClass}`.trim());
  if (tag === 'button') action.type = 'button';
  action.setAttribute('aria-label', label); action.title = label;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = actionIconPaths[icon].join('');
  action.append(svg);
  return action;
}

function renderBookmarks() {
  const categories = unique(state.bookmarks.map((b) => b.category).filter(Boolean));
  fillSelect($('bookmark-category'), categories, '全部分类', state.bookmarkCategory);
  updatePickerChoices('bookmarkCategory', categories);
  const term = state.bookmarkSearch.trim().toLocaleLowerCase();
  const rows = state.bookmarks.filter((b) => (!state.bookmarkCategory || b.category === state.bookmarkCategory) && (!term || [b.title, b.url, b.category, b.description].some((v) => text(v).toLocaleLowerCase().includes(term))));
  $('bookmark-summary').textContent = `${rows.length} 个网址 · ${categories.length} 个分类`;
  $('bookmarks-empty').classList.toggle('hidden', rows.length > 0);
  $('bookmarks-empty-title').textContent = state.bookmarks.length ? '没有找到匹配的网址' : '还没有收藏的网址';
  $('bookmarks-empty-copy').textContent = state.bookmarks.length ? '试试更换关键词或分类。' : '添加第一个常用网址，建立你的资源入口。';
  $('bookmarks-empty-new').classList.toggle('hidden', state.bookmarks.length > 0);
  $('bookmarks-grid').replaceChildren(...rows.map((b) => {
    const card = element('article', 'bookmark-card');
    const head = element('div', 'bookmark-head');
    const icon = element('div', 'bookmark-icon', (b.title || '网').slice(0, 1).toUpperCase());
    const category = element('span', 'bookmark-category-label', b.category || '未分类');
    head.append(icon, category);
    const title = element('h3', '', b.title);
    const url = element('div', 'bookmark-url', b.url);
    const description = element('p', 'bookmark-description', b.description || '暂无说明');
    const footer = element('div', 'bookmark-footer');
    const open = element('a', 'bookmark-open', '打开网址 ↗'); open.href = b.url; open.target = '_blank'; open.rel = 'noopener noreferrer';
    const actions = element('div', 'row-actions');
    const copy = iconAction('button', '复制网址', 'copy');
    copy.onclick = async () => { try { await copyText(b.url); showToast('网址已复制'); } catch (error) { showToast(error.message); } };
    const edit = iconAction('button', '编辑网址', 'edit'); edit.onclick = () => openBookmarkEditor(b.id);
    const remove = iconAction('button', '删除网址', 'delete', 'danger'); remove.onclick = () => deleteBookmark(b.id);
    actions.append(copy, edit, remove); footer.append(open, actions); card.append(head, title, url, description, footer);
    return card;
  }));
}

async function loadBookmarks() {
  $('bookmarks-loading').classList.remove('hidden'); $('bookmarks-empty').classList.add('hidden');
  try { state.bookmarks = (await api('/api/bookmarks')).bookmarks; renderBookmarks(); }
  catch (error) { showToast(error.message); }
  finally { $('bookmarks-loading').classList.add('hidden'); }
}

function openBookmarkEditor(id = null) {
  state.editingBookmark = id;
  const row = state.bookmarks.find((b) => b.id === id);
  $('bookmark-form').reset(); $('bookmark-error').textContent = '';
  $('bookmark-dialog-title').textContent = row ? '编辑网址' : '添加网址';
  $('bookmark-save-btn').textContent = row ? '保存更改' : '保存网址';
  for (const field of ['title', 'url', 'category', 'description']) $('bookmark-form').elements[field].value = row?.[field] || '';
  closePickers(); $('bookmark-dialog').showModal(); $('bookmark-title').focus();
}

async function saveBookmark(event) {
  event.preventDefault(); const button = $('bookmark-save-btn'); button.disabled = true; $('bookmark-error').textContent = '';
  const payload = Object.fromEntries(new FormData($('bookmark-form')).entries());
  try {
    const id = state.editingBookmark;
    const data = await api(id ? `/api/bookmarks/${id}` : '/api/bookmarks', { method: id ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    const index = state.bookmarks.findIndex((b) => b.id === data.bookmark.id);
    if (index >= 0) state.bookmarks[index] = data.bookmark; else state.bookmarks.unshift(data.bookmark);
    $('bookmark-dialog').close(); renderBookmarks(); showToast(id ? '网址已更新' : '网址已收藏');
  } catch (error) { $('bookmark-error').textContent = error.message; }
  finally { button.disabled = false; }
}

async function deleteBookmark(id) {
  const row = state.bookmarks.find((b) => b.id === id); if (!row || !confirm(`确定删除“${row.title}”吗？`)) return;
  try { await api(`/api/bookmarks/${id}`, { method: 'DELETE' }); state.bookmarks = state.bookmarks.filter((b) => b.id !== id); renderBookmarks(); showToast('网址已删除'); }
  catch (error) { showToast(error.message); }
}

function fileKind(file) {
  const extension = (file.filename.split('.').pop() || '').toLowerCase();
  if (/^(png|jpe?g|gif|webp|svg|bmp|tiff?|heic|ico)$/.test(extension)) return 'image';
  if (/^(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|pages|numbers|key)$/.test(extension)) return 'document';
  if (/^(zip|7z|rar|tar|gz|tgz|bz2|xz|iso)$/.test(extension)) return 'archive';
  if (/^(txt|md|csv|log|cfg|conf|config|json|ya?ml|xml|ini|sql|sh|py|js|ts|html|css|bat|ps1)$/.test(extension)) return 'config';
  return 'other';
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function fetchStoredFile(file) {
  const response = await fetch(`/api/files/${encodeURIComponent(file.id)}/download`, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(response.status === 401 ? '请重新登录后再复制' : '读取文件失败，请稍后重试');
  return response.blob();
}

async function pngBlob(blob) {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0); bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((png) => png ? resolve(png) : reject(new Error('图片转换失败')), 'image/png'));
}

async function copyStoredFile(file, button) {
  const isText = fileKind(file) === 'config' || /^(text\/|application\/(json|xml|javascript|x-yaml))/.test(file.mime || '') || /\.(svg|toml|env|properties)$/i.test(file.filename);
  const isImage = fileKind(file) === 'image' && !/\.svg$/i.test(file.filename);
  if (!isText && !isImage) { showToast('此类型无法直接复制内容，请下载文件'); return; }
  if (isImage && (!window.isSecureContext || !navigator.clipboard?.write || !window.ClipboardItem)) {
    showToast('当前浏览器无法复制图片，请下载文件'); return;
  }
  if (isText && file.size > 10 * 1024 * 1024) { showToast('文件超过 10 MB，请下载后复制'); return; }
  button.disabled = true; button.setAttribute('aria-busy', 'true'); button.title = '复制中…';
  try {
    if (isText) {
      const blob = await fetchStoredFile(file);
      await copyText(await blob.text());
      showToast('文件内容已复制');
    } else {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': fetchStoredFile(file).then(pngBlob) })]);
      showToast('图片已复制');
    }
  } catch (error) { showToast(error.message || '复制失败，请下载文件'); }
  finally { button.disabled = false; button.removeAttribute('aria-busy'); button.title = '复制文件内容'; }
}

function renderFiles() {
  const term = state.fileSearch.trim().toLocaleLowerCase();
  const categories = unique(state.files.map((f) => f.category).filter(Boolean));
  if (state.fileCategory && !categories.includes(state.fileCategory)) state.fileCategory = '';
  fillSelect($('file-category-filter'), categories, '全部分类', state.fileCategory);
  updatePickerChoices('fileUploadCategory', categories);
  updatePickerChoices('fileCategory', categories);
  const rows = state.files.filter((f) => (!state.fileType || fileKind(f) === state.fileType) && (!state.fileCategory || f.category === state.fileCategory) && (!term || [f.filename, f.category].some((v) => text(v).toLocaleLowerCase().includes(term))));
  const size = state.files.reduce((sum, file) => sum + file.size, 0);
  $('file-summary').textContent = `${rows.length} 个文件 · 已使用 ${formatSize(size)}`;
  $('files-empty').classList.toggle('hidden', rows.length > 0);
  $('files-empty-title').textContent = state.files.length ? '没有找到匹配的文件' : '还没有上传文件';
  $('files-empty-copy').textContent = state.files.length ? '试试更换关键词或文件类型。' : '把常用资料上传到服务器，方便随时下载。';
  $('files-empty-upload').classList.toggle('hidden', state.files.length > 0);
  const names = { document: '文档', image: '图片', archive: '压缩包', config: '配置与代码', other: '其他' };
  const icons = { document: '▧', image: '▧', archive: '▣', config: '⌘', other: '▤' };
  $('files-list').replaceChildren(...rows.map((f) => {
    const kind = fileKind(f); const row = element('div', 'file-row');
    const icon = element('div', `file-icon ${kind}`, icons[kind]);
    const body = element('div', 'file-info'); body.append(element('strong', '', f.filename), element('small', '', `${f.category || '未分类'} · ${names[kind]} · ${formatSize(f.size)} · ${date(f.uploaded_at)}`));
    const actions = element('div', 'row-actions');
    const download = iconAction('a', '下载文件', 'download', 'action-download'); download.href = `/api/files/${encodeURIComponent(f.id)}/download`; download.setAttribute('download', f.filename);
    const copy = iconAction('button', '复制文件内容', 'copy'); copy.onclick = () => copyStoredFile(f, copy);
    const category = iconAction('button', '修改文件分类', 'category'); category.onclick = () => openFileCategoryEditor(f.id);
    const remove = iconAction('button', '删除文件', 'delete', 'danger'); remove.onclick = () => deleteStoredFile(f.id);
    actions.append(download, copy, category, remove); row.append(icon, body, actions); return row;
  }));
}

async function loadFiles() {
  $('files-loading').classList.remove('hidden'); $('files-empty').classList.add('hidden');
  try { state.files = (await api('/api/files')).files; renderFiles(); }
  catch (error) { showToast(error.message); }
  finally { $('files-loading').classList.add('hidden'); }
}

async function uploadFiles(files) {
  if (!files.length) return;
  const progress = $('upload-progress'); progress.classList.remove('hidden');
  const failures = []; let completed = 0;
  $('upload-btn').disabled = true;
  for (const file of files) {
    if (file.size > 200 * 1024 * 1024) { failures.push(`${file.name}：超过 200 MB`); continue; }
    progress.textContent = `正在上传 ${completed + 1} / ${files.length}：${file.name}`;
    const body = new FormData(); body.append('file', file); body.append('category', $('file-upload-category').value.trim());
    try { const data = await api('/api/files', { method: 'POST', body }); state.files.unshift(data.file); completed += 1; renderFiles(); }
    catch (error) { failures.push(`${file.name}：${error.message}`); }
  }
  progress.textContent = failures.length ? `已上传 ${completed} 个文件，${failures.length} 个失败：${failures.slice(0, 2).join('；')}` : `已上传 ${completed} 个文件`;
  $('upload-btn').disabled = false; $('file-input').value = '';
  if (!failures.length) setTimeout(() => progress.classList.add('hidden'), 4000);
}

function openFileCategoryEditor(id) {
  const file = state.files.find((item) => item.id === id); if (!file) return;
  state.editingFile = id;
  $('file-category-error').textContent = '';
  $('file-category-name').textContent = file.filename;
  $('file-category-field').value = file.category || '';
  closePickers(); $('file-category-dialog').showModal(); $('file-category-field').focus();
}

async function saveFileCategory(event) {
  event.preventDefault();
  const button = $('file-category-save'); button.disabled = true; $('file-category-error').textContent = '';
  try {
    const result = await api(`/api/files/${encodeURIComponent(state.editingFile)}`, { method: 'PUT', body: JSON.stringify({ category: $('file-category-field').value.trim() }) });
    const index = state.files.findIndex((file) => file.id === result.file.id);
    if (index >= 0) state.files[index] = result.file;
    $('file-category-dialog').close(); renderFiles(); showToast('文件分类已更新');
  } catch (error) { $('file-category-error').textContent = error.message; }
  finally { button.disabled = false; }
}

async function deleteStoredFile(id) {
  const file = state.files.find((f) => f.id === id); if (!file || !confirm(`确定永久删除“${file.filename}”吗？`)) return;
  try { await api(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE' }); state.files = state.files.filter((f) => f.id !== id); renderFiles(); showToast('文件已删除'); }
  catch (error) { showToast(error.message); }
}

async function savePassword(event) {
  event.preventDefault();
  const form = $('password-form');
  const data = Object.fromEntries(new FormData(form).entries());
  const error = $('password-error'); error.textContent = '';
  if (data.new_password !== data.confirm_password) { error.textContent = '两次输入的新密码不一致'; return; }
  const button = $('password-save'); button.disabled = true;
  try {
    const result = await api('/api/password', { method: 'POST', body: JSON.stringify(data) });
    state.csrf = result.csrf;
    $('password-dialog').close(); form.reset(); showToast('密码已更新，其他设备需重新登录');
  } catch (failure) { error.textContent = failure.message; }
  finally { button.disabled = false; }
}

document.addEventListener('DOMContentLoaded', async () => {
  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const button = event.submitter; button.disabled = true; $('login-error').textContent = '';
    try {
      const data = await api('/api/login', { method: 'POST', body: JSON.stringify({ username: $('username').value, password: $('password').value }) });
      state.csrf = data.csrf; showApp(); await Promise.all([loadEntries(), loadBookmarks(), loadFiles()]); showPage(location.hash.slice(1));
    } catch (error) { $('login-error').textContent = error.message; }
    finally { button.disabled = false; }
  });
  $('logout-btn').onclick = async () => { try { await api('/api/logout', { method: 'POST' }); } catch (_) {} state.csrf = null; state.entries = []; state.bookmarks = []; state.files = []; showLogin(); };
  $('change-password-btn').onclick = () => { $('password-form').reset(); $('password-error').textContent = ''; $('sidebar').classList.remove('open'); $('password-dialog').showModal(); $('current-password').focus(); };
  $('password-form').onsubmit = savePassword;
  $('home-nav').onclick = () => { state.deviceType = ''; state.brand = ''; state.model = ''; showPage('config'); render(); };
  $('bookmarks-nav').onclick = () => showPage('bookmarks');
  $('files-nav').onclick = () => showPage('files');
  $('type-filter').onchange = (event) => { state.deviceType = event.target.value; state.brand = ''; state.model = ''; render(); };
  $('brand-filter').onchange = (event) => { state.brand = event.target.value; state.model = ''; render(); };
  $('model-filter').onchange = (event) => { state.model = event.target.value; render(); };
  $('search').oninput = (event) => { state.search = event.target.value; render(); };
  $('new-btn').onclick = () => openEditor(); $('empty-new').onclick = () => openEditor();
  $('edit-btn').onclick = () => { $('detail-dialog').close(); openEditor(state.selected); };
  $('delete-btn').onclick = deleteEntry;
  $('copy-btn').onclick = async () => {
    try { await copyText($('detail-content').textContent); showToast('配置已复制'); }
    catch (error) { showToast(error.message); }
  };
  $('editor-form').onsubmit = saveEntry;
  $('field-device-type').oninput = () => { $('field-brand').value = ''; $('field-model').value = ''; closePickers(); updateEditorSuggestions(); };
  $('field-brand').oninput = () => { $('field-model').value = ''; updateEditorSuggestions(); openPicker('brand'); };
  $('field-model').oninput = () => openPicker('model');
  for (const [name, picker] of Object.entries(pickerConfig)) {
    if (!['brand', 'model'].includes(name)) $(picker.input).oninput = () => openPicker(name);
    $(picker.toggle).onclick = () => $(picker.menu).classList.contains('hidden') ? openPicker(name, true) : closePickers();
    $(picker.input).onkeydown = (event) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); openPicker(name, true); $(picker.menu).querySelector('button')?.focus(); }
      if (event.key === 'Escape') closePickers();
    };
    $(picker.menu).onkeydown = (event) => {
      if (event.key === 'Escape') { closePickers(); $(picker.input).focus(); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); const options = [...$(picker.menu).querySelectorAll('button')];
        const next = options.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
        options[(next + options.length) % options.length]?.focus();
      }
    };
  }
  document.addEventListener('click', (event) => { if (!event.target.closest('.suggest-picker')) closePickers(); });
  $('new-bookmark-btn').onclick = () => openBookmarkEditor();
  $('bookmarks-empty-new').onclick = () => openBookmarkEditor();
  $('bookmark-form').onsubmit = saveBookmark;
  $('bookmark-search').oninput = (event) => { state.bookmarkSearch = event.target.value; renderBookmarks(); };
  $('bookmark-category').onchange = (event) => { state.bookmarkCategory = event.target.value; renderBookmarks(); };
  $('file-category-form').onsubmit = saveFileCategory;
  $('upload-btn').onclick = () => $('file-input').click();
  $('files-empty-upload').onclick = () => $('file-input').click();
  $('file-input').onchange = (event) => uploadFiles([...event.target.files]);
  $('file-search').oninput = (event) => { state.fileSearch = event.target.value; renderFiles(); };
  $('file-category-filter').onchange = (event) => { state.fileCategory = event.target.value; renderFiles(); };
  $('file-type').onchange = (event) => { state.fileType = event.target.value; renderFiles(); };
  $('drop-zone').onclick = () => $('file-input').click();
  $('drop-zone').onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('file-input').click(); } };
  for (const eventName of ['dragenter', 'dragover']) $('drop-zone').addEventListener(eventName, (event) => { event.preventDefault(); $('drop-zone').classList.add('drag-over'); });
  for (const eventName of ['dragleave', 'drop']) $('drop-zone').addEventListener(eventName, (event) => { event.preventDefault(); $('drop-zone').classList.remove('drag-over'); });
  $('drop-zone').addEventListener('drop', (event) => uploadFiles([...event.dataTransfer.files]));
  document.querySelectorAll('.close-dialog').forEach((button) => button.onclick = () => button.closest('dialog').close());
  $('menu-btn').onclick = () => $('sidebar').classList.toggle('open');
  document.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $(state.page === 'config' ? 'search' : state.page === 'bookmarks' ? 'bookmark-search' : 'file-search').focus(); } });
  window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));
  try { const session = await api('/api/session'); if (session.authenticated) { state.csrf = session.csrf; showApp(); await Promise.all([loadEntries(), loadBookmarks(), loadFiles()]); showPage(location.hash.slice(1)); } else showLogin(); }
  catch (_) { showLogin(); $('login-error').textContent = '无法连接服务器，请稍后重试'; }
});
