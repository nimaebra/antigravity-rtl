import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin');

function textNode(value) {
    const observersRef = textNode._observers;
    const node = {
        nodeType: 3,
        _val: String(value ?? ''),
        parentNode: null,
        parentElement: null,
        get nodeValue() { return this._val; },
        set nodeValue(v) {
            const s = String(v ?? '');
            this._val = s;
            if (observersRef) observersRef(this, { type: 'characterData', target: this });
        }
    };
    return node;
}

function createEl(tag, opts = {}) {
    const node = {
        nodeType: 1,
        tagName: opts.preserveCase ? tag : tag.toUpperCase(),
        id: opts.id || '',
        className: opts.className || '',
        value: opts.value || '',
        childNodes: [],
        children: [],
        parentNode: null,
        parentElement: null,
        attributes: { ...(opts.attributes || {}) },
        _text: opts.textContent || '',
        _style: opts.style || {},
        get textContent() {
            if (this.childNodes.length === 0) return this._text;
            return this.childNodes.map(c => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
        },
        set textContent(v) {
            const s = String(v);
            this._text = s;
            this.childNodes = [];
            this.children = [];
            if (s) {
                const tn = textNode(s);
                tn.parentNode = this;
                tn.parentElement = this;
                this.childNodes.push(tn);
            }
        },
        appendChild(child) {
            if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
                child.parentNode.removeChild(child);
            }
            child.parentNode = this;
            child.parentElement = this;
            this.childNodes.push(child);
            this.children = this.childNodes.filter(c => c.nodeType === 1);
            return child;
        },
        insertBefore(child, refNode) {
            if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
                child.parentNode.removeChild(child);
            }
            child.parentNode = this;
            child.parentElement = this;
            const idx = refNode ? this.childNodes.indexOf(refNode) : -1;
            if (idx >= 0) this.childNodes.splice(idx, 0, child);
            else this.childNodes.push(child);
            this.children = this.childNodes.filter(c => c.nodeType === 1);
            return child;
        },
        removeChild(child) {
            const idx = this.childNodes.indexOf(child);
            if (idx >= 0) {
                this.childNodes.splice(idx, 1);
                child.parentNode = null;
                child.parentElement = null;
            }
            this.children = this.childNodes.filter(c => c.nodeType === 1);
            if (createEl._onRemove) createEl._onRemove(this, child);
            return child;
        },
        setAttribute(k, v) { this.attributes[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); },
        removeAttribute(k) { delete this.attributes[k]; },
        closest(sel) {
            let cur = this;
            while (cur) {
                if (sel.split(',').some(part => matchSingle(cur, part.trim()))) return cur;
                cur = cur.parentElement;
            }
            return null;
        },
        querySelector(sel) {
            return queryAll(this, sel)[0] || null;
        },
        querySelectorAll(sel) {
            return queryAll(this, sel);
        },
        addEventListener() {}
    };
    if (opts.textContent) {
        const tn = textNode(opts.textContent);
        tn.parentNode = node;
        tn.parentElement = node;
        node.childNodes.push(tn);
    }
    return node;
}

function hasClass(node, cls) {
    return typeof node.className === 'string' && node.className.split(/\s+/).includes(cls);
}

function matchSimple(node, sel) {
    if (!node || node.nodeType !== 1) return false;
    if (sel.startsWith('.')) return hasClass(node, sel.slice(1));
    if (sel === '[data-testid="conversation-view"]') return node.attributes['data-testid'] === 'conversation-view';
    if (sel === '[data-testid="user-input-step"]') return node.attributes['data-testid'] === 'user-input-step';
    if (sel === '[data-testid="markdown-code-block-preview"]') return node.attributes['data-testid'] === 'markdown-code-block-preview';
    if (sel === '[contenteditable="true"]') return node.attributes.contenteditable === 'true';
    if (sel === '[contenteditable=""]') return node.attributes.contenteditable === '';
    if (sel === '[contenteditable="plaintext-only"]') return node.attributes.contenteditable === 'plaintext-only';
    if (sel === 'textarea[data-testid="ask-question-writein"]') {
        return (node.tagName || '').toUpperCase() === 'TEXTAREA' && node.attributes['data-testid'] === 'ask-question-writein';
    }
    if (sel === 'label[for^="ask-opt-"]') {
        return (node.tagName || '').toUpperCase() === 'LABEL' && String(node.attributes.for || '').startsWith('ask-opt-');
    }
    if (sel === '[dir]') return Object.prototype.hasOwnProperty.call(node.attributes, 'dir');
    if (sel === '[data-rtl-dir]') return Object.prototype.hasOwnProperty.call(node.attributes, 'data-rtl-dir');
    if (sel === '[data-rtl-isolate]') return Object.prototype.hasOwnProperty.call(node.attributes, 'data-rtl-isolate');
    if (sel === '[data-rtl-wrap]') return Object.prototype.hasOwnProperty.call(node.attributes, 'data-rtl-wrap');
    if (sel === 'bdi[data-rtl-wrap]') {
        return (node.tagName || '').toUpperCase() === 'BDI' && Object.prototype.hasOwnProperty.call(node.attributes, 'data-rtl-wrap');
    }
    const tagWithDir = sel.match(/^([a-z0-9]+)\[dir\]$/i);
    if (tagWithDir) {
        return (node.tagName || '').toUpperCase() === tagWithDir[1].toUpperCase() && Object.prototype.hasOwnProperty.call(node.attributes, 'dir');
    }
    return (node.tagName || '').toUpperCase() === sel.toUpperCase();
}

function matchSingle(node, sel) {
    const parts = sel.split(/\s+/);
    if (parts.length === 1) return matchSimple(node, parts[0]);
    if (parts.length === 2) {
        if (!matchSimple(node, parts[1])) return false;
        let p = node.parentElement;
        while (p) {
            if (matchSimple(p, parts[0])) return true;
            p = p.parentElement;
        }
        return false;
    }
    return false;
}

function walk(root, out = []) {
    for (const child of root.children || []) {
        out.push(child);
        walk(child, out);
    }
    return out;
}

function queryAll(root, selector) {
    const parts = selector.split(',').map(s => s.trim()).filter(Boolean);
    return walk(root).filter(node => parts.some(part => matchSingle(node, part)));
}

function loadCore() {
    const observers = [];
    const recordsQueue = [];
    let flushScheduled = false;
    function enqueueRecord(rootMatchNode, rec) {
        for (const obs of observers) {
            let n = rootMatchNode;
            while (n) {
                if (n === obs.root) {
                    recordsQueue.push({ obs, rec });
                    if (!flushScheduled) {
                        flushScheduled = true;
                        queueMicrotask(() => {
                            flushScheduled = false;
                            const batch = recordsQueue.splice(0, recordsQueue.length);
                            const byObs = new Map();
                            for (const item of batch) {
                                if (!byObs.has(item.obs)) byObs.set(item.obs, []);
                                byObs.get(item.obs).push(item.rec);
                            }
                            for (const [o, recs] of byObs.entries()) o.cb(recs);
                        });
                    }
                    break;
                }
                n = n.parentElement;
            }
        }
    }
    textNode._observers = (tn, rec) => {
        if (tn.parentElement) enqueueRecord(tn.parentElement, rec);
    };
    createEl._onRemove = (parent, child) => {
        enqueueRecord(parent, { type: 'childList', addedNodes: [], removedNodes: [child] });
    };

    const body = createEl('body');
    const document = {
        body,
        createElement(tag) { return createEl(tag); },
        createTextNode(val) { return textNode(val); },
        querySelector(sel) { return queryAll(body, sel)[0] || null; },
        querySelectorAll(sel) { return queryAll(body, sel); },
        addEventListener() {}
    };
    const context = {
        window: {},
        document,
        Set,
        WeakMap,
        WeakSet,
        RegExp,
        getComputedStyle(el) { return el._style || {}; },
        MutationObserver: class {
            constructor(cb) { this.cb = cb; }
            observe(root) { this.root = root; observers.push(this); }
            disconnect() {}
        },
        setTimeout,
        clearTimeout
    };
    context.window = context;
    vm.runInNewContext(fs.readFileSync(path.join(BIN, 'rtl-core.js'), 'utf8'), context, { filename: 'rtl-core.js' });
    return { core: context.window.__antigravityRtlCore, body, document };
}

test('detectDir & isRtl: handles Persian items starting with English acronyms/terms', () => {
    const { core } = loadCore();

    assert.equal(
        core.detectDir('Wi-Fi تک‌بانده در برابر دوبانده (Single-band vs. Dual-band Wi-Fi):'),
        'rtl'
    );
    assert.equal(
        core.detectDir('API کلید دسترسی (Access Key): در حالت استاندارد، این کلید در فایل تنظیمات (Config file) ذخیره می‌شود و هنگام ارسال درخواست به سرور همراه پیام فرستاده می‌شود.'),
        'rtl'
    );
    assert.equal(core.detectDir('۱. راهنمای خرید لپ‌تاپ (Laptop Buying Guide)'), 'rtl');
    assert.equal(core.detectDir('Fast Charging Adapter (شارژر سریع):'), 'rtl');
    assert.equal(core.detectDir('Plug-and-Play: نصب خودکار'), 'rtl');
    assert.equal(core.isRtl('Wi-Fi تک‌بانده در برابر دوبانده (Single-band vs. Dual-band Wi-Fi):'), true);
});

test('detectDir & isRtl: keeps English prose quoting Persian words LTR and digits-only auto', () => {
    const { core } = loadCore();

    assert.equal(core.detectDir('Hello world, this is English.'), 'ltr');
    assert.equal(core.detectDir('The Persian word "سلام" means hello.'), 'ltr');
    assert.equal(core.detectDir('Change "تنظیمات" to "Settings" in the UI.'), 'ltr');
    assert.equal(core.detectDir('Replace "تنظیمات پیشرفته" with "Advanced Settings" in .'), 'ltr');
    assert.equal(core.detectDir('Translate "راهنمای خرید" to English.'), 'ltr');
    assert.equal(core.detectDir("Don't change 'تنظیمات پیشرفته' in the UI."), 'ltr');
    assert.equal(core.detectDir('Error: "خطا در اتصال به سرور"'), 'rtl');
    assert.equal(core.detectDir('API جدید: "توضیح فارسی" در اینجا آمده است.'), 'rtl');
    assert.equal(core.detectDir('12345'), 'auto');
    assert.equal(core.isRtl('The Persian word "سلام" means hello.'), false);
});

test('updateDir: sets dir="rtl" on mixed-script list items, skips code/math/nested lists, keeps code <pre> LTR', () => {
    const { core, body } = loadCore();
    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });
    const ul = createEl('ul');

    // Mixed-script <li> with nested <ul> containing English bullets
    const li1 = createEl('li');
    const strong1 = createEl('strong');
    strong1.appendChild(textNode('Wi-Fi تک‌بانده در برابر دوبانده (Single-band vs. Dual-band Wi-Fi):'));
    li1.appendChild(strong1);
    const nestedUl = createEl('ul');
    const nestedLi = createEl('li', { textContent: 'Single-band and dual-band Wi-Fi details in English only for nesting test' });
    nestedUl.appendChild(nestedLi);
    li1.appendChild(nestedUl);

    // <p> with long inline <code> + .katex and short Persian prose
    const pMath = createEl('p');
    const katex = createEl('span', { className: 'katex', textContent: 'a^2 + b^2 = c^2 + x + y + z' });
    const inlineCode = createEl('code', { textContent: 'very_long_english_identifier_name_here' });
    pMath.appendChild(textNode('اگر مجموعاً '));
    pMath.appendChild(katex);
    pMath.appendChild(textNode(' و '));
    pMath.appendChild(inlineCode);
    pMath.appendChild(textNode(' داشته باشیم'));

    // Untagged <pre> with Persian string literal inside English code -> must stay without dir="rtl"
    const preCode = createEl('pre');
    preCode.appendChild(createEl('code', { textContent: 'const msg = "سلام";' }));

    // Untagged <pre> starting with Persian text -> gets dir="rtl"
    const preText = createEl('pre', { textContent: 'سلام دنیا' });

    // <table> with English first header and Persian cells -> gets dir="rtl"
    const table = createEl('table');
    const tr1 = createEl('tr');
    tr1.appendChild(createEl('th', { textContent: 'Product' }));
    tr1.appendChild(createEl('th', { textContent: 'توضیحات' }));
    const tr2 = createEl('tr');
    tr2.appendChild(createEl('td', { textContent: 'USB-C' }));
    tr2.appendChild(createEl('td', { textContent: 'پورت پرسرعت برای انتقال داده و شارژ' }));
    table.appendChild(tr1);
    table.appendChild(tr2);

    ul.appendChild(li1);
    view.appendChild(ul);
    view.appendChild(pMath);
    view.appendChild(preCode);
    view.appendChild(preText);
    view.appendChild(table);
    body.appendChild(view);

    core.updateDir(false);

    assert.equal(li1.getAttribute('dir'), 'rtl');
    assert.equal(nestedLi.getAttribute('dir'), 'ltr');
    assert.equal(pMath.getAttribute('dir'), 'rtl');
    assert.equal(preCode.getAttribute('dir'), null);
    assert.equal(preText.getAttribute('dir'), 'rtl');
    assert.equal(table.getAttribute('dir'), 'rtl');
});

test('isInlineLtrToken: targets standalone symbol tokens without splitting English runs', () => {
    const { core } = loadCore();

    for (const tok of ['Apple TV+', 'C++', 'C#', '.env', '--force']) {
        assert.equal(core.isInlineLtrToken(tok), true, `expected ${tok} to be inline LTR token`);
    }
    for (const nonTok of ['Windows', 'Native', 'RAM', 'RAM:', 'SSD:', 'iPhone 16:', 'API جدید:', 'HDMI، USB-C', '(Laptop Guide)', '۱,۲۳۴']) {
        assert.equal(core.isInlineLtrToken(nonTok), false, `expected ${nonTok} NOT to be inline LTR token`);
    }
    assert.equal(core.isInlineLtrToken('C++', '', ' 20'), false);
    assert.equal(core.isInlineLtrToken('.env', 'file ', ''), false);
    assert.equal(core.isInlineLtrToken('TV+', 'Apple ', ' فیلم'), false);
    assert.equal(core.isInlineLtrToken('TV+', 'Apple ', ''), false);
});

test('updateDir: isolates labels before numbers, keeps English runs intact, and preserves renderer dir', () => {
    const { core, body } = loadCore();
    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });
    const ul = createEl('ul');

    // <li><strong>iPhone 16:</strong> ۹۹۹ دلار ...</li>
    const liIphone = createEl('li');
    const strongIphone = createEl('strong');
    strongIphone.appendChild(textNode('iPhone 16:'));
    liIphone.appendChild(strongIphone);
    liIphone.appendChild(textNode(' ۹۹۹ دلار در ۴ رنگ (Black, white, blue, green).'));

    // <li><strong>MacBook Air</strong>: ۱۸ ساعت ...</li>
    const liMac = createEl('li');
    const strongMac = createEl('strong');
    strongMac.appendChild(textNode('MacBook Air'));
    liMac.appendChild(strongMac);
    liMac.appendChild(textNode(': ۱۸ ساعت شارژدهی در ۴ حالت (Work, video, web, idle).'));

    // <li>اشتراک (Plan): <strong>Apple TV+</strong> (۹.۹۹ دلار در ماه).</li>
    const liTv = createEl('li');
    liTv.appendChild(textNode('اشتراک (Plan): '));
    const strongTv = createEl('strong');
    strongTv.appendChild(textNode('Apple TV+'));
    liTv.appendChild(strongTv);
    liTv.appendChild(textNode(' (۹.۹۹ دلار در ماه).'));

    // F2: Windows 11 and React Native must NOT be split across formatting boundaries
    const liWin = createEl('li');
    liWin.appendChild(textNode('نسخه '));
    const strongWin = createEl('strong', { textContent: 'Windows' });
    liWin.appendChild(strongWin);
    liWin.appendChild(textNode(' 11 منتشر شد.'));

    const liReact = createEl('li');
    liReact.appendChild(textNode('فریم‌ورک React '));
    const emNative = createEl('em', { textContent: 'Native' });
    liReact.appendChild(emNative);
    liReact.appendChild(textNode(' عالی است.'));

    // F2: <strong>HDMI</strong>، <strong>USB-C</strong> gets data-rtl-isolate
    const liPorts = createEl('li');
    liPorts.appendChild(textNode('پورت‌ها: '));
    const strongHdmi = createEl('strong', { textContent: 'HDMI' });
    const strongUsbc = createEl('strong', { textContent: 'USB-C' });
    liPorts.appendChild(strongHdmi);
    liPorts.appendChild(textNode('، '));
    liPorts.appendChild(strongUsbc);

    // F6: Renderer-supplied <a dir="ltr">Release notes:</a> must keep its dir="ltr"
    const pRendererLink = createEl('p');
    pRendererLink.appendChild(textNode('اطلاعات بیشتر در '));
    const rendererLink = createEl('a', { attributes: { dir: 'ltr' }, textContent: 'Release notes:' });
    pRendererLink.appendChild(rendererLink);
    pRendererLink.appendChild(textNode(' است.'));

    // <strong> inside <code> and [contenteditable="true"] must stay untouched
    const pProtected = createEl('p');
    pProtected.appendChild(textNode('نمونه '));
    const codeWrap = createEl('code');
    const strongInCode = createEl('strong', { textContent: 'C++' });
    codeWrap.appendChild(strongInCode);
    pProtected.appendChild(codeWrap);

    const editable = createEl('div', { attributes: { contenteditable: 'true' } });
    const editableP = createEl('p');
    editableP.appendChild(textNode('متن فارسی '));
    const strongInEditable = createEl('strong', { textContent: 'C++' });
    editableP.appendChild(strongInEditable);
    editable.appendChild(editableP);

    ul.appendChild(liIphone);
    ul.appendChild(liMac);
    ul.appendChild(liTv);
    ul.appendChild(liWin);
    ul.appendChild(liReact);
    ul.appendChild(liPorts);
    view.appendChild(ul);
    view.appendChild(pRendererLink);
    view.appendChild(pProtected);
    body.appendChild(view);
    body.appendChild(editable);

    core.updateDir(false);

    assert.equal(liIphone.getAttribute('dir'), 'rtl');
    assert.equal(strongIphone.getAttribute('dir'), null);
    assert.equal(strongIphone.getAttribute('data-rtl-isolate'), 'true');

    assert.equal(liMac.getAttribute('dir'), 'rtl');
    assert.equal(strongMac.getAttribute('dir'), null);
    assert.equal(strongMac.getAttribute('data-rtl-isolate'), 'true');

    assert.equal(liTv.getAttribute('dir'), 'rtl');
    assert.equal(strongTv.getAttribute('dir'), 'ltr');
    assert.equal(strongTv.getAttribute('data-rtl-dir'), 'ltr');

    assert.equal(liWin.getAttribute('dir'), 'rtl');
    assert.equal(strongWin.getAttribute('dir'), null);
    assert.equal(strongWin.getAttribute('data-rtl-isolate'), null);

    assert.equal(liReact.getAttribute('dir'), 'rtl');
    assert.equal(emNative.getAttribute('dir'), null);
    assert.equal(emNative.getAttribute('data-rtl-isolate'), null);

    assert.equal(strongHdmi.getAttribute('data-rtl-isolate'), 'true');
    assert.equal(strongUsbc.getAttribute('data-rtl-isolate'), 'true');

    assert.equal(pRendererLink.getAttribute('dir'), 'rtl');
    assert.equal(rendererLink.getAttribute('dir'), 'ltr');
    assert.equal(rendererLink.getAttribute('data-rtl-dir'), null);

    assert.equal(strongInCode.getAttribute('dir'), null);
    assert.equal(strongInEditable.getAttribute('dir'), null);
});

test('updateDir & detectDir: handles multiline user messages (F3), single-verb instructions (F4), and lowercase <math> (F5)', () => {
    const { core, body } = loadCore();

    // F4: Single-verb English instruction with quoted Persian stays LTR while colon-prefixed Error stays RTL
    assert.equal(core.detectDir('Translate “سلام”.'), 'ltr');
    assert.equal(core.detectDir('Define "تنظیمات".'), 'ltr');
    assert.equal(core.detectDir('Error: "خطا در اتصال به سرور"'), 'rtl');

    // F3: Multiline prewrapped user message gets dir="auto", single-line gets dir="rtl"
    const step = createEl('div', { attributes: { 'data-testid': 'user-input-step' } });
    const multiMsg = createEl('div', { className: 'whitespace-pre-wrap', textContent: 'سلام این فایل رو بررسی کن\nThen run npm test.' });
    const singleMsg = createEl('div', { className: 'whitespace-pre-wrap', textContent: 'API جدید چیست؟' });
    step.appendChild(multiMsg);
    step.appendChild(singleMsg);

    // F5: Native lowercase <math> element inside English paragraph must be excluded from prose scoring
    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });
    const pMath = createEl('p');
    pMath.appendChild(textNode('Area is '));
    const nativeMath = createEl('math', { preserveCase: true });
    nativeMath.appendChild(textNode('مساحت دایره در فارسی'));
    pMath.appendChild(nativeMath);
    view.appendChild(pMath);

    body.appendChild(step);
    body.appendChild(view);

    core.updateDir(false);

    assert.equal(multiMsg.getAttribute('dir'), 'auto');
    assert.equal(singleMsg.getAttribute('dir'), 'rtl');
    assert.equal(pMath.getAttribute('dir'), 'ltr');
});

test('updateDir: leaves text nodes untouched (no U+200F) and guards editable composer descendants', () => {
    const { core, body } = loadCore();
    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });
    const ul = createEl('ul');

    const liPlain = createEl('li');
    const plainTn = textNode('مشخصات فنی (حالت متن ساده): RAM: ۱۶ گیگابایت حافظه سریع.');
    liPlain.appendChild(plainTn);

    const hostP = createEl('p');
    const hostTn = textNode('تنظیمات Host: 443 سرور');
    hostP.appendChild(hostTn);

    // Composer inside [data-testid="conversation-view"] must get dir via INPUTS without mutating text or inline children
    const composer = createEl('div', { attributes: { contenteditable: 'true' } });
    const composerP = createEl('p');
    const composerTn = textNode('تنظیمات Host: 443 ');
    const composerStrong = createEl('strong', { textContent: 'C++' });
    composerP.appendChild(composerTn);
    composerP.appendChild(composerStrong);
    composer.appendChild(composerP);

    const table = createEl('table');
    const tr = createEl('tr');
    const tdTv = createEl('td');
    const tdTvStrong = createEl('strong');
    tdTvStrong.appendChild(textNode('Apple TV+'));
    tdTv.appendChild(tdTvStrong);
    const tdPlain = createEl('td');
    const tdPlainTn = textNode('RAM: ۱۶ گیگابایت');
    tdPlain.appendChild(tdPlainTn);
    tr.appendChild(tdTv);
    tr.appendChild(tdPlain);
    table.appendChild(tr);

    ul.appendChild(liPlain);
    view.appendChild(ul);
    view.appendChild(hostP);
    view.appendChild(composer);
    view.appendChild(table);
    body.appendChild(view);

    core.updateDir(false);

    assert.equal(liPlain.getAttribute('dir'), 'rtl');
    assert.equal(liPlain.textContent, 'مشخصات فنی (حالت متن ساده): RAM: ۱۶ گیگابایت حافظه سریع.');
    assert.deepEqual(liPlain.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['RAM']);
    assert.equal(hostP.getAttribute('dir'), 'rtl');
    assert.equal(hostP.textContent, 'تنظیمات Host: 443 سرور');
    assert.deepEqual(hostP.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['Host']);

    assert.equal(composerP.getAttribute('dir'), 'rtl');
    assert.equal(composerTn.nodeValue, 'تنظیمات Host: 443 ');
    assert.equal(composerP.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(composerStrong.getAttribute('dir'), null);

    assert.equal(table.getAttribute('dir'), 'rtl');
    assert.equal(tdTvStrong.getAttribute('dir'), 'ltr');
    assert.equal(tdPlain.textContent, 'RAM: ۱۶ گیگابایت');
    assert.deepEqual(tdPlain.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['RAM']);

    core.clearInlineTokens();
    assert.equal(liPlain.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(plainTn.nodeValue, 'مشخصات فنی (حالت متن ساده): RAM: ۱۶ گیگابایت حافظه سریع.');
    assert.equal(hostTn.nodeValue, 'تنظیمات Host: 443 سرور');
    assert.equal(tdPlainTn.nodeValue, 'RAM: ۱۶ گیگابایت');
});

test('updateDir: keeps English sentence quoting long Persian phrase with inline code LTR', () => {
    const { core, body } = loadCore();
    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });
    const li = createEl('li');
    li.appendChild(textNode('Replace "تنظیمات پیشرفته" with "Advanced Settings" in '));
    li.appendChild(createEl('code', { textContent: 'config.json' }));
    li.appendChild(textNode('.'));
    view.appendChild(li);
    body.appendChild(view);

    core.updateDir(false);

    assert.equal(li.getAttribute('dir'), 'ltr');
});

test('updateDir & detectDir: handles F2-F9 edge cases (hard breaks, partial product names, cell <p> in LTR table, clearInlineTokens, URL+quotes, multiline acronyms, CJK)', () => {
    const { core, body } = loadCore();

    // F6: URL stripping preserves surrounding quote delimiters
    assert.equal(core.detectDir('Open “https://example.test” and select “تنظیمات پیشرفته”.'), 'ltr');
    assert.equal(core.detectDir('Open "https://example.test" and select "تنظیمات پیشرفته".'), 'ltr');

    // F9: Non-ASCII LTR scripts (Japanese) with quoted Persian label stays LTR
    assert.equal(core.detectDir('日本語で「تنظیمات پیشرفته」を選択してください。'), 'ltr');

    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });

    // F3: Partially formatted product name "Apple <strong>TV+</strong>" must NOT split TV+
    const pProduct = createEl('p');
    pProduct.appendChild(textNode('در سرویس Apple '));
    const strongTvPlus = createEl('strong', { textContent: 'TV+' });
    pProduct.appendChild(strongTvPlus);
    pProduct.appendChild(textNode(' فیلم ببینید.'));

    // F4: LTR table containing a cell with an RTL <p> keeps inline C++ isolated
    const ltrTable = createEl('table');
    const tr = createEl('tr');
    const tdEn = createEl('td', { textContent: 'Language details and English benchmark description' });
    const tdFa = createEl('td');
    const cellP = createEl('p');
    cellP.appendChild(textNode('زبان '));
    const cellCpp = createEl('strong', { textContent: 'C++' });
    cellP.appendChild(cellCpp);
    cellP.appendChild(textNode(' عالی است.'));
    tdFa.appendChild(cellP);
    tr.appendChild(tdEn);
    tr.appendChild(tdFa);
    ltrTable.appendChild(tr);

    // F5: Renderer-supplied <a dir="ltr"> vs generated token cleared by clearInlineTokens()
    const pMixed = createEl('p');
    pMixed.appendChild(textNode('اطلاعات در '));
    const rendererA = createEl('a', { attributes: { dir: 'ltr' }, textContent: 'Release notes:' });
    const genStrong = createEl('strong', { textContent: 'C++' });
    const genNumLabel = createEl('strong', { textContent: 'RAM:' });
    pMixed.appendChild(rendererA);
    pMixed.appendChild(textNode(' و '));
    pMixed.appendChild(genStrong);
    pMixed.appendChild(textNode(' و '));
    pMixed.appendChild(genNumLabel);
    pMixed.appendChild(textNode(' ۱۶ گیگابایت'));

    // F8: Multiline prewrapped message where every line is Persian with English acronyms -> dir="rtl"
    const step = createEl('div', { attributes: { 'data-testid': 'user-input-step' } });
    const multiAllRtl = createEl('div', { className: 'whitespace-pre-wrap', textContent: 'API جدید چیست؟\nRAM چیست و چه کاربردی دارد؟' });
    step.appendChild(multiAllRtl);

    // F2: Composer paragraphs with <br> hard breaks
    const composer = createEl('div', { attributes: { contenteditable: 'true' } });
    const compMixedBr = createEl('p');
    compMixedBr.appendChild(textNode('سلام این فایل رو بررسی کن'));
    compMixedBr.appendChild(createEl('br'));
    compMixedBr.appendChild(textNode('Then run npm test.'));
    const compAllRtlBr = createEl('p');
    compAllRtlBr.appendChild(textNode('API جدید چیست؟'));
    compAllRtlBr.appendChild(createEl('br'));
    compAllRtlBr.appendChild(textNode('RAM چیست و چه کاربردی دارد؟'));
    composer.appendChild(compMixedBr);
    composer.appendChild(compAllRtlBr);

    view.appendChild(pProduct);
    view.appendChild(ltrTable);
    view.appendChild(pMixed);
    body.appendChild(view);
    body.appendChild(step);
    body.appendChild(composer);

    core.updateDir(false);

    // F3 check
    assert.equal(pProduct.getAttribute('dir'), 'rtl');
    assert.equal(strongTvPlus.getAttribute('dir'), null);

    // F4 check
    assert.equal(ltrTable.getAttribute('dir'), 'ltr');
    assert.equal(cellP.getAttribute('dir'), 'rtl');
    assert.equal(cellCpp.getAttribute('dir'), 'ltr');
    assert.equal(cellCpp.getAttribute('data-rtl-dir'), 'ltr');

    // F8 check
    assert.equal(multiAllRtl.getAttribute('dir'), 'rtl');

    // F2 check
    assert.equal(compMixedBr.getAttribute('dir'), 'auto');
    assert.equal(compAllRtlBr.getAttribute('dir'), 'rtl');

    // F5 check: clearInlineTokens strips generated inline attrs while preserving renderer-supplied dir="ltr"
    assert.equal(genStrong.getAttribute('dir'), 'ltr');
    assert.equal(genNumLabel.getAttribute('data-rtl-isolate'), 'true');
    core.clearInlineTokens();
    assert.equal(genStrong.getAttribute('dir'), null);
    assert.equal(genStrong.getAttribute('data-rtl-dir'), null);
    assert.equal(genNumLabel.getAttribute('data-rtl-isolate'), null);
    assert.equal(cellCpp.getAttribute('dir'), null);
    assert.equal(rendererA.getAttribute('dir'), 'ltr');
});

test('updateDir & detectDir: handles rendered <br> hard breaks (F3), comma+version (F5), nested formatting (F6), short Persian headings (F7), colon instructions & parens (F8), and URL+status tables (F9)', () => {
    const { core, body } = loadCore();

    // F7: Short Persian questions/headings after English names stay RTL; embedded Persian in English stays LTR
    assert.equal(core.detectDir('Model Context Protocol چیست؟'), 'rtl');
    assert.equal(core.detectDir('Wi-Fi و Bluetooth'), 'rtl');
    assert.equal(core.detectDir('Leave-One-Domain-Out Cross-Validation: ارزیابی'), 'rtl');
    assert.equal(core.detectDir('In Iran, نوروز is celebrated every spring.'), 'ltr');

    // F8: Single-verb English instruction with colon stays LTR; English acronym + parenthetical gloss + quoted Persian stays RTL
    assert.equal(core.detectDir('Translate: “سلام دنیا”'), 'ltr');
    assert.equal(core.detectDir('API (Access Key): "کلید دسترسی"'), 'rtl');

    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });

    // F3: Rendered <p> with <br> hard break between Persian and English -> dir="auto"; all-RTL with <br> -> dir="rtl"
    const pBrMixed = createEl('p');
    pBrMixed.appendChild(textNode('سلام این فایل رو بررسی کن'));
    pBrMixed.appendChild(createEl('br'));
    pBrMixed.appendChild(textNode('Then run npm test.'));
    const pBrAllRtl = createEl('p');
    pBrAllRtl.appendChild(textNode('API جدید چیست؟'));
    pBrAllRtl.appendChild(createEl('br'));
    pBrAllRtl.appendChild(textNode('RAM چیست؟'));

    // F5: Bold "Windows" followed by plain " 11" after an Arabic comma must NOT isolate Windows
    const pCommaWin = createEl('p');
    pCommaWin.appendChild(textNode('در نسخه جدید، '));
    const strongWinAfterComma = createEl('strong', { textContent: 'Windows' });
    pCommaWin.appendChild(strongWinAfterComma);
    pCommaWin.appendChild(textNode(' 11 منتشر شد.'));

    // F6: Nested formatting "Apple <strong><em>TV+</em></strong>" must detect "Apple " across wrapper boundaries
    const pNestedFmt = createEl('p');
    pNestedFmt.appendChild(textNode('در سرویس Apple '));
    const outerStrong = createEl('strong');
    const innerEm = createEl('em', { textContent: 'TV+' });
    outerStrong.appendChild(innerEm);
    pNestedFmt.appendChild(outerStrong);
    pNestedFmt.appendChild(textNode(' فیلم ببینید.'));

    // F9: Table with URL cell immediately followed by Persian status cell "فعال" (without whitespace) -> dir="rtl"
    const urlTable = createEl('table');
    const tr = createEl('tr');
    const tdUrl = createEl('td', { textContent: 'https://example.com' });
    const tdStatus = createEl('td', { textContent: 'فعال' });
    tr.appendChild(tdUrl);
    tr.appendChild(tdStatus);
    urlTable.appendChild(tr);

    view.appendChild(pBrMixed);
    view.appendChild(pBrAllRtl);
    view.appendChild(pCommaWin);
    view.appendChild(pNestedFmt);
    view.appendChild(urlTable);
    body.appendChild(view);

    core.updateDir(false);

    assert.equal(pBrMixed.getAttribute('dir'), 'auto');
    assert.equal(pBrAllRtl.getAttribute('dir'), 'rtl');

    assert.equal(pCommaWin.getAttribute('dir'), 'rtl');
    assert.equal(strongWinAfterComma.getAttribute('dir'), null);
    assert.equal(strongWinAfterComma.getAttribute('data-rtl-isolate'), null);

    assert.equal(pNestedFmt.getAttribute('dir'), 'rtl');
    assert.equal(outerStrong.getAttribute('dir'), null);
    assert.equal(innerEm.getAttribute('dir'), null);

    assert.equal(urlTable.getAttribute('dir'), 'rtl');
});

test('updateDir & findPlainBidiRanges: wraps plain Label:digit, comma lists, and technical symbols in <bdi> without mutating textContent', async () => {
    const { core, body } = loadCore();
    const watchCalls = [];
    core.watch(() => watchCalls.push(1));

    const view = createEl('div', { attributes: { 'data-testid': 'conversation-view' } });

    // 1. Exact user screenshot case: RAM: ۱۶ and SSD: 512 wrapped, (Base): 8 untouched
    const liScreenshot = createEl('li');
    const screenshotText = 'بدون بولد با عدد فارسی و انگلیسی: RAM: ۱۶ گیگابایت و SSD: 512 گیگابایت — همچنین مدل پایه (Base): 8 گیگابایت رم دارد.';
    const screenshotTn = textNode(screenshotText);
    liScreenshot.appendChild(screenshotTn);

    // 2. Technical tokens & MacBook Air (M3): ۱۸ ساعت
    const pTech = createEl('p');
    const techText = 'استفاده از C++ و --force و فایل .env. سرویس Apple TV+ و MacBook Air (M3): ۱۸ ساعت.';
    pTech.appendChild(textNode(techText));

    // 3. Plain Arabic-comma lists + mixed strong + plain comma list
    const liPorts = createEl('li');
    liPorts.appendChild(textNode('پورت‌های پشتیبانی‌شده: HDMI، USB-C، DisplayPort.'));
    const liMixedPorts = createEl('li');
    const strongHdmi = createEl('strong', { textContent: 'HDMI' });
    liMixedPorts.appendChild(textNode('پورت‌ها: '));
    liMixedPorts.appendChild(strongHdmi);
    liMixedPorts.appendChild(textNode('، USB-C.'));

    // 4. False-positive exclusions
    const pExcl = createEl('p');
    pExcl.appendChild(textNode('آدرس https://example.com:8080 و localhost:3000 و نسخه C++ 20 جدید است. در نسخه جدید، Windows 11 سریع‌تر شده است. '));
    const pMixedFmt = createEl('p');
    const strongApple = createEl('strong', { textContent: 'Apple' });
    pMixedFmt.appendChild(textNode('در سرویس '));
    pMixedFmt.appendChild(strongApple);
    pMixedFmt.appendChild(textNode(' TV+ فیلم ببینید.'));
    const pMixedWin = createEl('p');
    const strongWin = createEl('strong', { textContent: 'Windows' });
    pMixedWin.appendChild(textNode('نسخه '));
    pMixedWin.appendChild(strongWin);
    pMixedWin.appendChild(textNode(' 11 عالی است.'));

    const pFlex = createEl('p', { style: { display: 'flex' } });
    pFlex.appendChild(textNode('مشخصات RAM: ۱۶ گیگابایت'));

    const pCodeMath = createEl('p');
    pCodeMath.appendChild(textNode('متن فارسی با '));
    const inlineCode = createEl('code', { textContent: 'RAM: 16' });
    const inlineMath = createEl('math', { preserveCase: true });
    inlineMath.appendChild(textNode('C++'));
    pCodeMath.appendChild(inlineCode);
    pCodeMath.appendChild(inlineMath);

    // 5. LTR table containing RTL <p> keeps <bdi> inside the RTL <p>
    const ltrTable = createEl('table');
    const tr = createEl('tr');
    const tdEn = createEl('td', { textContent: 'This is a long English column description without Persian.' });
    const tdFa = createEl('td');
    const cellP = createEl('p', { textContent: 'حافظه RAM: ۱۶ گیگابایت' });
    tdFa.appendChild(cellP);
    const tdEn2 = createEl('td', { textContent: 'Standard English summary notes' });
    tr.appendChild(tdEn);
    tr.appendChild(tdFa);
    tr.appendChild(tdEn2);
    ltrTable.appendChild(tr);

    // 6. RTL block switching to LTR unwraps cleanly, plus React streaming & unmount safety
    const pSwitch = createEl('p');
    const switchTn = textNode('حافظه RAM: ۱۶ گیگابایت');
    pSwitch.appendChild(switchTn);

    const pStream = createEl('p');
    const streamTn = textNode('حافظه RAM: ۱۶ گیگابایت');
    pStream.appendChild(streamTn);

    const pUnmount = createEl('p');
    const unmountTn = textNode('حافظه SSD: 512 گیگابایت');
    pUnmount.appendChild(unmountTn);

    view.appendChild(liScreenshot);
    view.appendChild(pTech);
    view.appendChild(liPorts);
    view.appendChild(liMixedPorts);
    view.appendChild(pExcl);
    view.appendChild(pMixedFmt);
    view.appendChild(pMixedWin);
    view.appendChild(pFlex);
    view.appendChild(pCodeMath);
    view.appendChild(ltrTable);
    view.appendChild(pSwitch);
    view.appendChild(pStream);
    view.appendChild(pUnmount);
    body.appendChild(view);

    core.updateDir(false);

    // Screenshot assertion: exact textContent, no invisible marks, only RAM & SSD wrapped
    assert.equal(liScreenshot.getAttribute('dir'), 'rtl');
    assert.equal(liScreenshot.textContent, screenshotText);
    assert.equal(/[\u200E\u200F]/.test(liScreenshot.textContent), false);
    const bdis = liScreenshot.querySelectorAll('bdi[data-rtl-wrap]');
    assert.deepEqual(bdis.map(b => b.textContent), ['RAM', 'SSD']);
    assert.ok(bdis.every(b => b.getAttribute('dir') === 'ltr'));

    // Technical symbols + period outside .env + MacBook Air (M3)
    assert.equal(pTech.getAttribute('dir'), 'rtl');
    assert.equal(pTech.textContent, techText);
    assert.deepEqual(pTech.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['C++', '--force', '.env', 'Apple TV+', 'MacBook Air (M3)']);

    // Arabic-comma lists
    assert.deepEqual(liPorts.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['HDMI', 'USB-C', 'DisplayPort']);
    assert.equal(strongHdmi.getAttribute('data-rtl-isolate'), 'true');
    assert.deepEqual(liMixedPorts.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['USB-C']);

    // Exclusions
    assert.equal(pExcl.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(pMixedFmt.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(pMixedWin.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(pFlex.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(inlineCode.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(inlineMath.querySelectorAll('bdi[data-rtl-wrap]').length, 0);

    // LTR table with RTL cell <p>
    assert.equal(ltrTable.getAttribute('dir'), 'ltr');
    assert.equal(cellP.getAttribute('dir'), 'rtl');
    assert.deepEqual(cellP.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['RAM']);

    // Idempotency: running updateDir twice keeps identical DOM
    const snapshotBefore = liScreenshot.querySelectorAll('bdi[data-rtl-wrap]').length;
    core.updateDir(false);
    assert.equal(liScreenshot.querySelectorAll('bdi[data-rtl-wrap]').length, snapshotBefore);
    assert.equal(liScreenshot.textContent, screenshotText);

    // Block switching RTL -> LTR unwraps cleanly
    switchTn.nodeValue = 'Memory RAM: 16 GB in English now.';
    await Promise.resolve();
    core.updateDir(false);
    assert.equal(pSwitch.getAttribute('dir'), 'ltr');
    assert.equal(pSwitch.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(switchTn.nodeValue, 'Memory RAM: 16 GB in English now.');

    // React streaming & unmount safety via MutationObserver
    streamTn.nodeValue = 'حافظه RAM: 32 گیگابایت است.';
    await Promise.resolve();
    assert.equal(pStream.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(pStream.textContent, 'حافظه RAM: 32 گیگابایت است.');

    pUnmount.removeChild(unmountTn);
    await Promise.resolve();
    assert.equal(pUnmount.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
    assert.equal(pUnmount.childNodes.length, 0);
});
