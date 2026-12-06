import assert from 'node:assert/strict';
import fs from 'fs';
import vm from 'vm';

const observers = [];

function textNode(v) {
    return { nodeType: 3, nodeValue: String(v), parentNode: null, parentElement: null };
}

function el(tag, opts = {}) {
    return {
        nodeType: 1,
        tagName: opts.preserveCase ? tag : tag.toUpperCase(),
        id: '',
        className: '',
        _text: '',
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
        value: '',
        childNodes: [],
        children: [],
        parentNode: null,
        parentElement: null,
        style: { cssText: '' },
        attributes: {},
        appendChild(child) {
            if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
                child.parentNode.removeChild(child);
            }
            child.parentNode = this;
            child.parentElement = this;
            this.childNodes.push(child);
            this.children = this.childNodes.filter(c => c.nodeType === 1);
            if (child.nodeType === 1) notify(this, child);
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
            return child;
        },
        prepend(child) {
            if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
                child.parentNode.removeChild(child);
            }
            child.parentNode = this;
            child.parentElement = this;
            this.childNodes.unshift(child);
            this.children = this.childNodes.filter(c => c.nodeType === 1);
            if (child.nodeType === 1) notify(this, child);
            return child;
        },
        setAttribute(k, v) { this.attributes[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); },
        removeAttribute(k) { delete this.attributes[k]; },
        closest(sel) {
            let n = this;
            while (n) {
                if (sel.split(',').some(part => matches(n, part.trim()))) return n;
                n = n.parentElement;
            }
            return null;
        },
        querySelector(sel) { return queryAll(this, sel)[0] || null; },
        querySelectorAll(sel) { return queryAll(this, sel); },
        _listeners: {},
        addEventListener(ev, fn) { (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
        click() { for (const fn of this._listeners.click || []) fn({ preventDefault() {}, stopPropagation() {} }); },
        get firstChild() { return this.children[0] || null; }
    };
}

function walk(node, out = []) {
    for (const child of node.children || []) {
        out.push(child);
        walk(child, out);
    }
    return out;
}

function matches(node, sel) {
    if (sel === '.leading-relaxed > *' || sel === '.leading-relaxed > *:not(.md-table-host)') {
        return node.parentElement?.className === 'leading-relaxed' && !String(node.className || '').includes('md-table-host');
    }
    if (sel === '[data-testid="conversation-view"] p') {
        return node.tagName === 'P' && walkUp(node, n => n.attributes?.['data-testid'] === 'conversation-view');
    }
    if (sel === '[data-testid="conversation-view"] li') return node.tagName === 'LI' && walkUp(node, n => n.attributes?.['data-testid'] === 'conversation-view');
    if (sel === '[data-testid="user-input-step"]') return node.attributes?.['data-testid'] === 'user-input-step';
    if (sel === '[data-testid="user-input-step"] > *' || sel === '[data-testid="user-input-step"] > *:not(.md-table-host)') {
        return node.parentElement?.attributes?.['data-testid'] === 'user-input-step' && !String(node.className || '').includes('md-table-host');
    }
    if (sel === 'label[for^="ask-opt-"]') return node.tagName === 'LABEL' && String(node.attributes?.for || '').startsWith('ask-opt-');
    if (sel === '[contenteditable="true"]') return node.attributes?.contenteditable === 'true';
    if (sel === '[contenteditable=""]') return node.attributes?.contenteditable === '';
    if (sel === '[contenteditable="plaintext-only"]') return node.attributes?.contenteditable === 'plaintext-only';
    if (sel === '[contenteditable="true"] p') return node.tagName === 'P' && walkUp(node, n => n.attributes?.contenteditable === 'true');
    if (sel === 'textarea[data-testid="ask-question-writein"]') return node.tagName === 'TEXTAREA' && node.attributes?.['data-testid'] === 'ask-question-writein';
    if (sel === '[data-testid="titlebar-more-actions"]') return node.attributes?.['data-testid'] === 'titlebar-more-actions';
    if (sel === 'table' || sel.includes('table')) return node.tagName === 'TABLE';
    if (sel === 'strong' || sel === 'b' || sel === 'em' || sel === 'a' || sel === 'pre' || sel === 'code' || sel === 'math' || sel === 'mjx-container' || sel === 'br') {
        return (node.tagName || '').toUpperCase() === sel.toUpperCase();
    }
    if (sel === '.katex') return String(node.className || '').split(/\s+/).includes('katex');
    if (sel === '[dir]') return Object.prototype.hasOwnProperty.call(node.attributes || {}, 'dir');
    if (sel === '[data-rtl-dir]') return Object.prototype.hasOwnProperty.call(node.attributes || {}, 'data-rtl-dir');
    if (sel === '[data-rtl-isolate]') return Object.prototype.hasOwnProperty.call(node.attributes || {}, 'data-rtl-isolate');
    if (sel === '[data-rtl-wrap]') return Object.prototype.hasOwnProperty.call(node.attributes || {}, 'data-rtl-wrap');
    if (sel === 'bdi[data-rtl-wrap]') {
        return (node.tagName || '').toUpperCase() === 'BDI' && Object.prototype.hasOwnProperty.call(node.attributes || {}, 'data-rtl-wrap');
    }
    const tagWithDir = sel.match(/^([a-z0-9]+)\[dir\]$/i);
    if (tagWithDir) {
        return (node.tagName || '').toUpperCase() === tagWithDir[1].toUpperCase() && Object.prototype.hasOwnProperty.call(node.attributes || {}, 'dir');
    }
    return false;
}

function walkUp(node, pred) {
    let n = node;
    while (n) {
        if (pred(n)) return true;
        n = n.parentElement;
    }
    return false;
}

function queryAll(root, selector) {
    return walk(root).filter(node => selector.split(',').some(part => matches(node, part.trim())));
}

function notify(parent, child) {
    for (const obs of observers) {
        let n = parent;
        while (n) {
            if (n === obs.root) obs.cb([{ type: 'childList', addedNodes: [child] }]);
            n = n.parentElement;
        }
    }
}

const head = el('head');
const body = el('body');
const document = {
    head,
    body,
    createElement: el,
    createTextNode: textNode,
    getElementById(id) { return walk({ children: [head, body] }).find(node => node.id === id) || null; },
    querySelector(sel) { return queryAll({ children: [head, body] }, sel)[0] || null; },
    querySelectorAll(sel) { return queryAll({ children: [head, body] }, sel); },
    addEventListener() {}
};
body.appendChild(Object.assign(el('div'), { id: 'root' }));

globalThis.MutationObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(root) { this.root = root; observers.push(this); }
    disconnect() {}
};

const context = {
    window: {},
    document,
    console,
    setTimeout,
    clearTimeout,
    MutationObserver: globalThis.MutationObserver,
    chrome: {
        runtime: { id: 'ext-test', getURL: (p) => 'chrome-extension://ext-test/' + p },
        storage: { local: { get(_key, cb) { cb({}); }, set() {} } }
    }
};
context.window = context;
vm.runInNewContext(fs.readFileSync(new URL('./remote-client.js', import.meta.url), 'utf8'), context, { filename: 'remote-client.js' });

const view = el('div');
view.setAttribute('data-testid', 'conversation-view');
const md = el('div');
md.className = 'leading-relaxed';
const fa = el('p');
fa.textContent = 'سلام دنیا';
const mixedLi = el('li');
mixedLi.textContent = 'Wi-Fi تک‌بانده در برابر دوبانده (Single-band vs. Dual-band Wi-Fi):';
const ramLi = el('li');
const ramStrong = el('strong');
ramStrong.textContent = 'RAM:';
const ramRest = el('span');
ramRest.textContent = ' ۱۶ گیگابایت حافظه سریع (Fast, reliable, quiet).';
ramLi.appendChild(ramStrong);
ramLi.appendChild(ramRest);
const winLi = el('li');
winLi.appendChild(textNode('نسخه '));
const winStrong = el('strong');
winStrong.textContent = 'Windows';
winLi.appendChild(winStrong);
winLi.appendChild(textNode(' 11 منتشر شد.'));
const linkP = el('p');
linkP.appendChild(textNode('اطلاعات بیشتر در '));
const rendererA = el('a');
rendererA.setAttribute('dir', 'ltr');
rendererA.textContent = 'Release notes:';
linkP.appendChild(rendererA);
linkP.appendChild(textNode(' است.'));
const singleVerbP = el('p');
singleVerbP.textContent = 'Translate “سلام”.';
const nativeMathP = el('p');
nativeMathP.appendChild(textNode('Area is '));
const nativeMathEl = el('math', { preserveCase: true });
nativeMathEl.appendChild(textNode('مساحت دایره در فارسی'));
nativeMathP.appendChild(nativeMathEl);
const userStep = el('div');
userStep.setAttribute('data-testid', 'user-input-step');
const multiStep = el('div');
multiStep.className = 'whitespace-pre-wrap';
multiStep.textContent = 'سلام این فایل رو بررسی کن\nThen run npm test.';
const multiAllRtlStep = el('div');
multiAllRtlStep.className = 'whitespace-pre-wrap';
multiAllRtlStep.textContent = 'API جدید چیست؟\nRAM چیست و چه کاربردی دارد؟';
userStep.appendChild(multiStep);
userStep.appendChild(multiAllRtlStep);
const urlQuotedP = el('p');
urlQuotedP.textContent = 'Open "https://example.test" and select "تنظیمات پیشرفته".';
const jpQuotedP = el('p');
jpQuotedP.textContent = '日本語で「تنظیمات پیشرفته」を選択してください。';
const appleTvP = el('p');
appleTvP.appendChild(textNode('در سرویس Apple '));
const appleTvStrong = el('strong');
appleTvStrong.textContent = 'TV+';
appleTvP.appendChild(appleTvStrong);
appleTvP.appendChild(textNode(' فیلم ببینید.'));
const pBrMixed = el('p');
pBrMixed.appendChild(textNode('سلام این فایل رو بررسی کن'));
pBrMixed.appendChild(el('br'));
pBrMixed.appendChild(textNode('Then run npm test.'));
const pCommaWin = el('p');
pCommaWin.appendChild(textNode('در نسخه جدید، '));
const winCommaStrong = el('strong');
winCommaStrong.textContent = 'Windows';
pCommaWin.appendChild(winCommaStrong);
pCommaWin.appendChild(textNode(' 11 منتشر شد.'));
const pNestedFmt = el('p');
pNestedFmt.appendChild(textNode('در سرویس Apple '));
const nestedStrong = el('strong');
const nestedEm = el('em');
nestedEm.textContent = 'TV+';
nestedStrong.appendChild(nestedEm);
pNestedFmt.appendChild(nestedStrong);
pNestedFmt.appendChild(textNode(' فیلم ببینید.'));
const pMcpHeading = el('p');
pMcpHeading.textContent = 'Model Context Protocol چیست؟';
const pTranslateColon = el('p');
pTranslateColon.textContent = 'Translate: “سلام دنیا”';
const urlStatusTable = el('table');
const urlStatusRow = el('tr');
const urlCell = el('td');
urlCell.textContent = 'https://example.com';
const statusCell = el('td');
statusCell.textContent = 'فعال';
urlStatusRow.appendChild(urlCell);
urlStatusRow.appendChild(statusCell);
urlStatusTable.appendChild(urlStatusRow);
const rendererCellTable = el('table');
const rendererCellRow = el('tr');
const rendererRtlTd = el('td');
rendererRtlTd.setAttribute('dir', 'rtl');
const rendererTdCpp = el('strong');
rendererTdCpp.textContent = 'C++';
rendererRtlTd.appendChild(rendererTdCpp);
rendererCellRow.appendChild(rendererRtlTd);
rendererCellTable.appendChild(rendererCellRow);
const compBrP = el('p');
compBrP.appendChild(textNode('سلام این فایل رو بررسی کن'));
compBrP.appendChild(el('br'));
compBrP.appendChild(textNode('Then run npm test.'));
const tvLi = el('li');
const tvPrefix = el('span');
tvPrefix.textContent = 'اشتراک (Plan): ';
const tvStrong = el('strong');
tvStrong.textContent = 'Apple TV+';
const tvRest = el('span');
tvRest.textContent = ' (۹.۹۹ دلار در ماه).';
tvLi.appendChild(tvPrefix);
tvLi.appendChild(tvStrong);
tvLi.appendChild(tvRest);
const plainRamLi = el('li');
const plainRamText = textNode('مشخصات فنی (حالت متن ساده): RAM: ۱۶ گیگابایت حافظه سریع.');
plainRamLi.appendChild(plainRamText);
const screenshotPlainLi = el('li');
const screenshotPlainStr = 'بدون بولد با عدد فارسی و انگلیسی: RAM: ۱۶ گیگابایت و SSD: 512 گیگابایت — همچنین مدل پایه (Base): 8 گیگابایت رم دارد.';
screenshotPlainLi.appendChild(textNode(screenshotPlainStr));
const plainPortsLi = el('li');
plainPortsLi.appendChild(textNode('پورت‌های پشتیبانی‌شده: HDMI، USB-C، DisplayPort.'));
const composer = el('div');
composer.setAttribute('contenteditable', 'true');
const composerP = el('p');
const composerTn = textNode('تنظیمات Host: 443 ');
const composerStrong = el('strong');
composerStrong.textContent = 'C++';
composerP.appendChild(composerTn);
composerP.appendChild(composerStrong);
composer.appendChild(composerP);
composer.appendChild(compBrP);
const quotedFaInEn = el('p');
quotedFaInEn.textContent = 'The Persian word "سلام" means hello.';
const replaceQuotedP = el('p');
replaceQuotedP.appendChild(textNode('Replace "تنظیمات پیشرفته" with "Advanced Settings" in '));
const configCode = el('code');
configCode.textContent = 'config.json';
replaceQuotedP.appendChild(configCode);
replaceQuotedP.appendChild(textNode('.'));
const en = el('p');
en.textContent = 'Hello world';
const pre = el('pre');
pre.textContent = 'const x = 1';
const tableHost = el('div');
tableHost.className = 'group/md-table relative my-4 md-table-host';
const table = el('table');
table.textContent = 'جدول فارسی';
tableHost.appendChild(table);
md.appendChild(fa);
md.appendChild(mixedLi);
md.appendChild(ramLi);
md.appendChild(winLi);
md.appendChild(linkP);
md.appendChild(singleVerbP);
md.appendChild(nativeMathP);
md.appendChild(urlQuotedP);
md.appendChild(jpQuotedP);
md.appendChild(appleTvP);
md.appendChild(pBrMixed);
md.appendChild(pCommaWin);
md.appendChild(pNestedFmt);
md.appendChild(pMcpHeading);
md.appendChild(pTranslateColon);
md.appendChild(urlStatusTable);
md.appendChild(rendererCellTable);
md.appendChild(tvLi);
md.appendChild(plainRamLi);
md.appendChild(screenshotPlainLi);
md.appendChild(plainPortsLi);
md.appendChild(quotedFaInEn);
md.appendChild(replaceQuotedP);
md.appendChild(en);
md.appendChild(pre);
md.appendChild(tableHost);
view.appendChild(md);
view.appendChild(userStep);
view.appendChild(composer);
body.appendChild(view);

await new Promise(r => setTimeout(r, 500));

assert.equal(fa.getAttribute('dir'), 'rtl');
assert.equal(mixedLi.getAttribute('dir'), 'rtl');
assert.equal(ramLi.getAttribute('dir'), 'rtl');
assert.equal(ramStrong.getAttribute('dir'), null);
assert.equal(ramStrong.getAttribute('data-rtl-isolate'), 'true');
assert.equal(winLi.getAttribute('dir'), 'rtl');
assert.equal(winStrong.getAttribute('dir'), null);
assert.equal(winStrong.getAttribute('data-rtl-isolate'), null);
assert.equal(linkP.getAttribute('dir'), 'rtl');
assert.equal(rendererA.getAttribute('dir'), 'ltr');
assert.equal(rendererA.getAttribute('data-rtl-dir'), null);
assert.equal(singleVerbP.getAttribute('dir'), 'ltr');
assert.equal(nativeMathP.getAttribute('dir'), 'ltr');
assert.equal(multiStep.getAttribute('dir'), 'auto');
assert.equal(multiAllRtlStep.getAttribute('dir'), 'rtl');
assert.equal(urlQuotedP.getAttribute('dir'), 'ltr');
assert.equal(jpQuotedP.getAttribute('dir'), 'ltr');
assert.equal(appleTvP.getAttribute('dir'), 'rtl');
assert.equal(appleTvStrong.getAttribute('dir'), null);
assert.equal(pBrMixed.getAttribute('dir'), 'auto');
assert.equal(winCommaStrong.getAttribute('dir'), null);
assert.equal(winCommaStrong.getAttribute('data-rtl-isolate'), null);
assert.equal(nestedStrong.getAttribute('dir'), null);
assert.equal(nestedEm.getAttribute('dir'), null);
assert.equal(pMcpHeading.getAttribute('dir'), 'rtl');
assert.equal(pTranslateColon.getAttribute('dir'), 'ltr');
assert.equal(urlStatusTable.getAttribute('dir'), 'rtl');
assert.equal(rendererTdCpp.getAttribute('dir'), 'ltr');
assert.equal(compBrP.getAttribute('dir'), 'auto');
assert.equal(tvLi.getAttribute('dir'), 'rtl');
assert.equal(tvStrong.getAttribute('dir'), 'ltr');
assert.equal(tvStrong.getAttribute('data-rtl-dir'), 'ltr');
assert.equal(plainRamLi.getAttribute('dir'), 'rtl');
assert.equal(plainRamLi.textContent, 'مشخصات فنی (حالت متن ساده): RAM: ۱۶ گیگابایت حافظه سریع.');
assert.equal(/[\u200E\u200F]/.test(plainRamLi.textContent), false);
assert.deepEqual(plainRamLi.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['RAM']);
assert.equal(screenshotPlainLi.getAttribute('dir'), 'rtl');
assert.equal(screenshotPlainLi.textContent, screenshotPlainStr);
assert.deepEqual(screenshotPlainLi.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['RAM', 'SSD']);
assert.deepEqual(plainPortsLi.querySelectorAll('bdi[data-rtl-wrap]').map(b => b.textContent), ['HDMI', 'USB-C', 'DisplayPort']);
assert.equal(composerP.getAttribute('dir'), 'rtl');
assert.equal(composerTn.nodeValue, 'تنظیمات Host: 443 ');
assert.equal(composerStrong.getAttribute('dir'), null);
assert.equal(quotedFaInEn.getAttribute('dir'), 'ltr');
assert.equal(replaceQuotedP.getAttribute('dir'), 'ltr');
assert.equal(en.getAttribute('dir'), 'ltr');
assert.equal(pre.getAttribute('dir'), null);
assert.equal(tableHost.getAttribute('dir'), null);
assert.equal(table.getAttribute('dir'), 'rtl');
assert.equal(document.getElementById('antigravity-rtl-float-btn').textContent, 'RTL');
assert.match(document.getElementById('antigravity-rtl-style').textContent, /unicode-bidi:\s*plaintext/);
assert.match(document.getElementById('antigravity-rtl-style').textContent, /li\[dir="rtl"\][\s\S]*unicode-bidi:\s*isolate/);
assert.match(document.getElementById('antigravity-rtl-style').textContent, /\[dir="rtl"\]\s*\[data-rtl-isolate="true"\][\s\S]*unicode-bidi:\s*isolate/);
assert.match(document.getElementById('antigravity-rtl-style').textContent, /\.md-table-host/);
assert.match(document.getElementById('antigravity-rtl-style').textContent, /chrome-extension:\/\/ext-test\/Vazirmatn-Variable\.woff2/);
assert.match(document.getElementById('antigravity-rtl-style').textContent, /\.katex/);
assert.match(document.getElementById('antigravity-rtl-style').textContent, /direction:\s*ltr\s*!important/);

// F10: Disabling RTL must clear generated inline tokens and NOT re-tag inside a renderer-provided td[dir="rtl"]
const toggleBtn = document.getElementById('antigravity-rtl-float-btn');
toggleBtn.click();
assert.equal(toggleBtn.textContent, 'LTR');
assert.equal(tvStrong.getAttribute('dir'), null);
assert.equal(rendererTdCpp.getAttribute('dir'), null);
assert.equal(rendererTdCpp.getAttribute('data-rtl-dir'), null);
assert.equal(plainRamLi.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
assert.equal(plainRamText.nodeValue, 'مشخصات فنی (حالت متن ساده): RAM: ۱۶ گیگابایت حافظه سریع.');
assert.equal(screenshotPlainLi.querySelectorAll('bdi[data-rtl-wrap]').length, 0);
assert.equal(plainPortsLi.querySelectorAll('bdi[data-rtl-wrap]').length, 0);

console.log('remote-client checks passed');
